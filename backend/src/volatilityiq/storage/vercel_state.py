"""Persist immutable snapshots and publish a checked workspace in Vercel Blob."""

import os
import re
from collections.abc import Iterable, Iterator
from contextlib import contextmanager
from dataclasses import dataclass
from io import BytesIO
from pathlib import Path
from struct import pack, unpack
from tempfile import TemporaryDirectory
from typing import Protocol
from zipfile import ZIP_DEFLATED, ZipFile

import requests

from volatilityiq.storage.snapshots import current_snapshot

_STATE = "volatilityiq/v1/state.zip"
_LIMIT = 64 * 1024 * 1024
_SNAPSHOT_ID = re.compile(r"[a-zA-Z0-9]+\Z")
_RUNTIME_FILES = {"current.json", "data-policy.json", "scheduler.json", "operator.sqlite3"}
_RUNTIME_DIRECTORIES = {"runs", "reports", "quarantine"}


class BlobConflict(Exception):
    """Another invocation published a newer state."""


class BlobStore(Protocol):
    def get(self, key: str, *, fresh: bool = False) -> tuple[bytes, str] | None: ...

    def put(self, key: str, payload: bytes, *, previous: str | None = None) -> None: ...


class VercelBlob:
    def __init__(self, store_id: str, token: str):
        self._store_id = store_id.removeprefix("store_")
        if not re.fullmatch(r"[a-zA-Z0-9-]+", self._store_id) or not token:
            raise ValueError("Missing or invalid Vercel Blob credentials")
        self._origin = f"https://{self._store_id}.private.blob.vercel-storage.com"
        self._auth = {"Authorization": f"Bearer {token}"}

    @classmethod
    def from_environment(cls, request_token: str | None = None) -> "VercelBlob":
        oidc = request_token or os.getenv("VERCEL_OIDC_TOKEN")
        store_id = os.getenv("BLOB_STORE_ID")
        if oidc and store_id:
            return cls(store_id, oidc)
        token = os.getenv("BLOB_READ_WRITE_TOKEN", "")
        match = re.fullmatch(r"vercel_blob_rw_([a-zA-Z0-9-]+)_(.+)", token)
        if not match:
            raise ValueError("Missing or invalid Vercel Blob credentials")
        return cls(match[1], token)

    def get(self, key: str, *, fresh: bool = False) -> tuple[bytes, str] | None:
        with requests.get(
            f"{self._origin}/{key}", headers=self._auth,
            params={"cache": "0"} if fresh else None,
            timeout=(5, 30), allow_redirects=False, stream=True,
        ) as response:
            if response.status_code == 404:
                return None
            response.raise_for_status()
            if response.status_code != 200 or not response.headers.get("etag"):
                raise OSError("Invalid Blob download response")
            data = BytesIO()
            for part in response.iter_content(128 * 1024):
                data.write(part)
                if data.tell() > _LIMIT:
                    raise OSError("Cloud archive exceeds the download limit")
            return data.getvalue(), response.headers["etag"]

    def put(self, key: str, payload: bytes, *, previous: str | None = None) -> None:
        headers = {
            **self._auth, "x-api-version": "13", "x-vercel-blob-access": "private",
            "x-vercel-blob-store-id": self._store_id,
            "x-content-type": "application/zip", "x-add-random-suffix": "0",
            "x-allow-overwrite": "1" if previous else "0", "x-cache-control-max-age": "60",
        }
        if previous:
            headers["x-if-match"] = previous
        response = requests.put(
            "https://vercel.com/api/blob", params={"pathname": key}, headers=headers,
            data=payload, timeout=(5, 60), allow_redirects=False,
        )
        if response.status_code in (409, 412):
            raise BlobConflict
        if response.status_code == 400:
            error = response.json().get("error", {}).get("code")
            if error in {"blob_already_exists", "precondition_failed"}:
                raise BlobConflict
        response.raise_for_status()
        if not 200 <= response.status_code < 300:
            raise OSError("Invalid Blob upload response")


def _pack(root: Path, paths: Iterable[Path]) -> bytes:
    data = BytesIO()
    total = 0
    with ZipFile(data, mode="w", compression=ZIP_DEFLATED) as archive:
        for path in sorted(paths):
            meta = path.stat()
            total += meta.st_size
            if total > _LIMIT:
                raise OSError("Cloud archive exceeds the workspace limit")
            archive.write(path, path.relative_to(root).as_posix())
            archive.filelist[-1].extra = pack("<HHQ", 0xF1A0, 8, meta.st_mtime_ns)
    return data.getvalue()


def _unpack(payload: bytes, root: Path, *, database_only: bool = False) -> None:
    with ZipFile(BytesIO(payload)) as archive:
        entries = archive.infolist()
        if sum(entry.file_size for entry in entries) > _LIMIT:
            raise OSError("Cloud archive exceeds the workspace limit")
        for entry in entries:
            if database_only and entry.filename != "analytics.duckdb":
                continue
            path = (root / entry.filename).resolve()
            if not path.is_relative_to(root.resolve()):
                raise ValueError("Invalid path in cloud archive")
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(archive.read(entry))
            if len(entry.extra) == 12:
                kind, length, mtime = unpack("<HHQ", entry.extra)
                if kind == 0xF1A0 and length == 8:
                    os.utime(path, ns=(mtime, mtime))


def _snapshot_key(name: str) -> str:
    if not _SNAPSHOT_ID.fullmatch(name):
        raise ValueError("Invalid cloud snapshot ID")
    return f"volatilityiq/v1/snapshots/{name}.zip"


@dataclass(frozen=True)
class WorkspaceVersion:
    etag: str | None
    snapshots: frozenset[str]


class CloudState:
    def __init__(self, blob: BlobStore):
        self._blob = blob

    def _load_snapshot(self, name: str, directory: Path, *, database_only: bool = False) -> None:
        stored = self._blob.get(_snapshot_key(name))
        if stored is None:
            raise FileNotFoundError("Published cloud snapshot is missing")
        _unpack(stored[0], directory, database_only=database_only)
        if not (directory / "analytics.duckdb").stat().st_size:
            raise OSError("Published cloud snapshot has no usable database")

    def restore(self, root: Path) -> WorkspaceVersion:
        mutable = self._blob.get(_STATE, fresh=True)
        if mutable is None:
            return WorkspaceVersion(None, frozenset())
        payload, etag = mutable
        _unpack(payload, root)
        manifests = list((root / "snapshots").glob("*/manifest.json"))
        # These placeholders let the existing vintage index and retention identify archived sessions.
        for manifest in manifests:
            (manifest.parent / "analytics.duckdb").touch(exist_ok=True)
        if (root / "current.json").is_file():
            current = current_snapshot(root)
            self._load_snapshot(current.name, current)
        return WorkspaceVersion(etag, frozenset(manifest.parent.name for manifest in manifests))

    def save(self, root: Path, version: WorkspaceVersion) -> None:
        manifests = sorted((root / "snapshots").glob("*/manifest.json"))
        for manifest in manifests:
            directory = manifest.parent
            if directory.name not in version.snapshots:
                self._blob.put(
                    _snapshot_key(directory.name),
                    _pack(directory, (path for path in directory.rglob("*") if path.is_file())),
                )
        runtime = [root / name for name in _RUNTIME_FILES if (root / name).is_file()]
        for name in _RUNTIME_DIRECTORIES:
            runtime.extend(path for path in (root / name).rglob("*") if path.is_file())
        self._blob.put(_STATE, _pack(root, [*runtime, *manifests]), previous=version.etag)

    @contextmanager
    def archived_directory(self, directory: Path) -> Iterator[Path]:
        if (directory / "analytics.duckdb").stat().st_size:
            yield directory
        else:
            with TemporaryDirectory() as location:
                archive = Path(location)
                self._load_snapshot(directory.name, archive, database_only=True)
                yield archive
