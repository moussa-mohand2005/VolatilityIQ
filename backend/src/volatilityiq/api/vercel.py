"""Stateless Vercel entry points for HTTP requests and scheduled ingestion."""

import logging
import os
from datetime import UTC, datetime, timedelta
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import BadZipFile

from requests.exceptions import HTTPError
from starlette.concurrency import run_in_threadpool
from starlette.datastructures import Headers
from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from volatilityiq.api.app import create_app
from volatilityiq.ingestion.scheduler import dispatch_due_refresh
from volatilityiq.ingestion.worker import process_next_job
from volatilityiq.providers.synthetic import SyntheticProvider
from volatilityiq.providers.yahoo import YahooProvider
from volatilityiq.storage.vercel_state import BlobConflict, CloudState, VercelBlob

_SCHEDULE_INTERVAL = timedelta(minutes=50)
_LOGGER = logging.getLogger(__name__)


def _store(request_token: str | None = None) -> CloudState:
    return CloudState(VercelBlob.from_environment(request_token))


def _log_storage_error(operation: str, error: Exception) -> None:
    status = error.response.status_code if isinstance(error, HTTPError) and error.response is not None else None
    _LOGGER.warning("Cloud state %s failed (%s, HTTP status %s)", operation, type(error).__name__, status)


def cloud_app(state: CloudState | None = None) -> ASGIApp:
    live = create_app()

    async def handle(scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http" or scope["path"] in {"/health/live", "/api/v1/openapi.json"}:
            await live(scope, receive, send)
            return
        path, method = scope["path"], scope["method"]
        writes = method in {"POST", "PUT"} and (
            path.rstrip("/") == "/api/v1/reports" or path.startswith("/api/v1/admin/")
        )
        with TemporaryDirectory() as directory:
            root = Path(directory)
            try:
                active = state if state is not None else _store(Headers(scope=scope).get("x-vercel-oidc-token"))
                version = await run_in_threadpool(active.restore, root)
            except (OSError, ValueError, KeyError, BadZipFile) as error:
                _log_storage_error("restore", error)
                await JSONResponse({"detail": {"code": "CLOUD_STATE_UNAVAILABLE"}}, 503)(
                    scope, receive, send,
                )
                return
            api = create_app(
                root, archived_directory=active.archived_directory, scheduler_timeout=_SCHEDULE_INTERVAL,
            )
            if not writes:
                await api(scope, receive, send)
                return

            messages: list[Message] = []

            async def buffer(message: Message) -> None:
                messages.append(message)

            await api(scope, receive, buffer)
            if messages and 200 <= messages[0].get("status", 0) < 300:
                try:
                    await run_in_threadpool(active.save, root, version)
                except BlobConflict:
                    await JSONResponse({"detail": {"code": "CLOUD_STATE_CHANGED"}}, 409)(
                        scope, receive, send,
                    )
                    return
                except (OSError, ValueError, KeyError, BadZipFile) as error:
                    _log_storage_error("publish", error)
                    await JSONResponse({"detail": {"code": "CLOUD_STATE_UNAVAILABLE"}}, 503)(
                        scope, receive, send,
                    )
                    return
            for message in messages:
                await send(message)

    return handle


def run_scheduled(state: CloudState | None = None, *, now: datetime | None = None) -> None:
    store = state if state is not None else _store()
    mode = os.getenv("VOLATILITYIQ_MODE", "real")
    if mode not in {"synthetic", "real"}:
        raise ValueError("VOLATILITYIQ_MODE must be real or synthetic")
    provider = SyntheticProvider() if mode == "synthetic" else YahooProvider()
    start = os.getenv("VOLATILITYIQ_START", "2021-11-01")
    with TemporaryDirectory() as directory:
        root = Path(directory)
        version = store.restore(root)
        current_time = now if now is not None else datetime.now(UTC)
        if not process_next_job(root, provider, start, current_time):
            dispatch_due_refresh(root, provider, start, current_time)
        store.save(root, version)


app = cloud_app()

if __name__ == "__main__":
    run_scheduled()
