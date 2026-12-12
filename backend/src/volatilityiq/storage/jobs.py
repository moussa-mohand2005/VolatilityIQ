"""Durable, single-claim operator queue shared by the API and worker."""

import json
import sqlite3
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import UTC, date, datetime
from pathlib import Path
from typing import Literal
from uuid import uuid4

from pydantic import BaseModel, ConfigDict, model_validator

from volatilityiq.instruments import BENCHMARKS, EQUITIES

Action = Literal["refresh", "refresh_instrument", "backfill", "validate", "rebuild"]


class JobRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    action: Action
    start_date: date | None = None
    symbol: str | None = None

    @model_validator(mode="after")
    def validate_arguments(self):
        if (self.action == "backfill") != (self.start_date is not None):
            raise ValueError("only backfill requires a start date")
        if (self.action == "refresh_instrument") != (self.symbol is not None):
            raise ValueError("only refresh_instrument requires a symbol")
        if self.symbol is not None and self.symbol not in EQUITIES and self.symbol not in BENCHMARKS:
            raise ValueError("unknown instrument")
        return self


class Job(BaseModel):
    id: str
    request: JobRequest
    status: Literal["queued", "running", "success", "failed", "interrupted"]
    queued_at: datetime
    started_at: datetime | None = None
    finished_at: datetime | None = None
    retry_of: str | None = None
    result: dict | None = None
    error_code: str | None = None


class QueueFull(ValueError):
    pass


class JobNotRetryable(ValueError):
    pass


def _now() -> str:
    return datetime.now(UTC).isoformat()


@contextmanager
def _connection(root: Path) -> Iterator[sqlite3.Connection]:
    root.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(root / "operator.sqlite3", timeout=5)
    conn.row_factory = sqlite3.Row
    try:
        with conn:
            conn.executescript("""
                CREATE TABLE IF NOT EXISTS jobs (
                    id TEXT PRIMARY KEY, request TEXT NOT NULL, status TEXT NOT NULL,
                    queued_at TEXT NOT NULL, started_at TEXT, finished_at TEXT,
                    retry_of TEXT, result TEXT, error_code TEXT
                );
                CREATE UNIQUE INDEX IF NOT EXISTS only_one_active_request
                    ON jobs(request) WHERE status IN ('queued', 'running');
            """)
            yield conn
    finally:
        conn.close()


def _job(row: sqlite3.Row) -> Job:
    fields = dict(row)
    fields["request"] = json.loads(fields["request"])
    if fields["result"]:
        fields["result"] = json.loads(fields["result"])
    return Job.model_validate(fields)


def _get(conn: sqlite3.Connection, job_id: str) -> Job:
    row = conn.execute("SELECT * FROM jobs WHERE id = ?", [job_id]).fetchone()
    if row is None:
        raise KeyError("unknown job")
    return _job(row)


def _enqueue(conn: sqlite3.Connection, request: JobRequest, retry_of: str | None) -> Job:
    payload = request.model_dump_json()
    active = conn.execute(
        "SELECT * FROM jobs WHERE request = ? AND status IN ('queued', 'running')", [payload],
    ).fetchone()
    if active is not None:
        return _job(active)
    waiting = conn.execute("SELECT count(*) FROM jobs WHERE status = 'queued'").fetchone()[0]
    if waiting >= 100:
        raise QueueFull("operator queue is full")
    job_id = uuid4().hex
    conn.execute(
        "INSERT INTO jobs (id, request, status, queued_at, retry_of) VALUES (?, ?, 'queued', ?, ?)",
        [job_id, payload, _now(), retry_of],
    )
    return _get(conn, job_id)


def enqueue(root: Path, request: JobRequest) -> Job:
    with _connection(root) as conn:
        conn.execute("BEGIN IMMEDIATE")
        return _enqueue(conn, request, None)


def retry_job(root: Path, original_id: str) -> Job:
    with _connection(root) as conn:
        conn.execute("BEGIN IMMEDIATE")
        original = _get(conn, original_id)
        if original.status not in ("failed", "interrupted"):
            raise JobNotRetryable("job did not fail")
        return _enqueue(conn, original.request, original.id)


def list_jobs(root: Path, limit: int) -> list[Job]:
    with _connection(root) as conn:
        return [_job(row) for row in conn.execute(
            "SELECT * FROM jobs ORDER BY queued_at DESC, rowid DESC LIMIT ?", [limit],
        ).fetchall()]


def claim(root: Path) -> Job | None:
    with _connection(root) as conn:
        conn.execute("BEGIN IMMEDIATE")
        row = conn.execute(
            "SELECT id FROM jobs WHERE status = 'queued' ORDER BY queued_at, rowid LIMIT 1",
        ).fetchone()
        if row is None:
            return None
        conn.execute("UPDATE jobs SET status = 'running', started_at = ? WHERE id = ?", [_now(), row["id"]])
        return _get(conn, row["id"])


def defer(root: Path, job_id: str) -> None:
    with _connection(root) as conn:
        conn.execute("UPDATE jobs SET status = 'queued', started_at = NULL WHERE id = ? AND status = 'running'",
                     [job_id])


def finish(root: Path, job_id: str, *, result: dict | None = None, error_code: str | None = None) -> None:
    status = "success" if error_code is None else "failed"
    with _connection(root) as conn:
        conn.execute(
            "UPDATE jobs SET status = ?, finished_at = ?, result = ?, error_code = ? "
            "WHERE id = ? AND status = 'running'",
            [status, _now(), json.dumps(result) if result is not None else None, error_code, job_id],
        )


def recover_unfinished(root: Path) -> None:
    """A killed worker cannot be presumed safe to replay; keep that attempt in the audit trail."""
    with _connection(root) as conn:
        conn.execute("UPDATE jobs SET status = 'interrupted', error_code = 'WORKER_INTERRUPTED' "
                     "WHERE status = 'running'")
