"""Atomic refresh journals that can be read while a refresh is running."""

import json
import logging
import re
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import UTC, date, datetime
from pathlib import Path
from time import monotonic
from typing import Literal
from uuid import uuid4

from pydantic import BaseModel, Field, ValidationError

from volatilityiq.storage.atomic import replace_file
from volatilityiq.storage.snapshots import current_snapshot

_LOGGER = logging.getLogger(__name__)
_RUN_ID = re.compile(r"[0-9a-f]{32}")


class RunEvent(BaseModel):
    at: datetime
    level: Literal["INFO", "WARNING", "ERROR"]
    code: str
    stage: str | None = None
    symbol: str | None = None
    error_type: str | None = None
    attempt: int | None = None


class SourceAttempt(BaseModel):
    attempt: int
    duration_ms: int
    error_type: str | None = None


class StageRecord(BaseModel):
    stage: str
    symbol: str | None = None
    status: Literal["running", "retrying", "success", "failed", "interrupted"] = "running"
    started_at: datetime
    ended_at: datetime | None = None
    duration_ms: int | None = None
    records: int | None = None
    missing_sessions: int | None = None
    rejected_records: int | None = None
    source_attempts: list[SourceAttempt] = Field(default_factory=list)


class RunSummary(BaseModel):
    run_id: str
    provider: str
    trigger: Literal["manual", "scheduled", "retry", "backfill", "instrument", "rebuild"]
    job_id: str | None = None
    start_date: str
    status: Literal["running", "success", "failed", "interrupted"] = "running"
    started_at: datetime
    ended_at: datetime | None = None
    duration_ms: int | None = None
    records: int | None = None
    snapshot_id: str | None = None
    error_code: str | None = None


class QualityCheckRecord(BaseModel):
    code: str
    status: Literal["passed", "warning", "failed"]
    column: str | None = None
    affected_rows: int | None = None
    sample_positions: list[int] = Field(default_factory=list)


class QualityObservation(BaseModel):
    symbol: str
    rows_checked: int
    rows_rejected: int | None = None
    expected_sessions: int | None = None
    observed_sessions: int | None = None
    missing_sessions: list[date] = Field(default_factory=list)
    quarantined: bool = False
    checks: list[QualityCheckRecord] = Field(default_factory=list)


class ModelResult(BaseModel):
    node: str
    status: str
    duration_ms: int
    failures: int | None = None


class RunRecord(RunSummary):
    stages: list[StageRecord] = Field(default_factory=list)
    events: list[RunEvent] = Field(default_factory=list)
    quality: list[QualityObservation] = Field(default_factory=list)
    models: list[ModelResult] = Field(default_factory=list)


class QualityHistoryEntry(BaseModel):
    run_id: str
    started_at: datetime
    provider: str
    observation: QualityObservation


def _write(root: Path, run: RunRecord) -> None:
    directory = root / "runs"
    directory.mkdir(exist_ok=True)
    destination = directory / f"{run.run_id}.json"
    temporary = destination.with_suffix(".tmp")
    temporary.write_text(run.model_dump_json(), encoding="utf-8")
    replace_file(temporary, destination)


def read_run(root: Path, run_id: str) -> RunRecord:
    if not _RUN_ID.fullmatch(run_id):
        raise FileNotFoundError("unknown run")
    result = RunRecord.model_validate_json((root / "runs" / f"{run_id}.json").read_bytes())
    if result.run_id != run_id:
        raise ValueError("run ID mismatch")
    return result


def list_runs(root: Path) -> list[RunRecord]:
    runs = []
    for path in (root / "runs").glob("*.json"):
        try:
            runs.append(read_run(root, path.stem))
        except (OSError, ValidationError, ValueError):
            _LOGGER.warning("Unreadable pipeline journal %s", path.name)
    return sorted(runs, key=lambda run: (run.started_at, run.run_id), reverse=True)


def recover_interrupted_runs(root: Path) -> None:
    """Called only while holding the exclusive refresh lock."""
    pending = [run for run in list_runs(root) if run.status == "running"]
    if not pending:
        return
    try:
        published = current_snapshot(root)
    except (OSError, ValueError, KeyError):
        published = None
    now = datetime.now(UTC)
    for run in pending:
        committed = published is not None and published.name == run.run_id
        if committed:
            manifest = json.loads((published / "manifest.json").read_text(encoding="utf-8"))
            run.snapshot_id = published.name
            run.records = manifest["row_count"]
        run.status = "success" if committed else "interrupted"
        run.error_code = None if committed else "WRITER_INTERRUPTED"
        for stage in run.stages:
            if stage.status in ("running", "retrying"):
                stage.status = "success" if committed and stage.stage == "publication" else "interrupted"
        run.events.append(RunEvent(
            at=now, level="INFO" if committed else "WARNING",
            code="PUBLICATION_RECOVERED" if committed else "WRITER_INTERRUPTED",
        ))
        _write(root, run)


class RunJournal:
    def __init__(self, root: Path, provider: str, start: str, trigger: str, job_id: str | None = None):
        self.root = root
        self.record = RunRecord(
            run_id=uuid4().hex, provider=provider, start_date=start, trigger=trigger, job_id=job_id,
            started_at=datetime.now(UTC),
        )
        self._started = monotonic()
        self.event("INFO", "RUN_STARTED")

    def event(self, level: str, code: str, stage: StageRecord | None = None, **fields: object) -> None:
        self.record.events.append(RunEvent(
            at=datetime.now(UTC), level=level, code=code,
            stage=stage.stage if stage else None, symbol=stage.symbol if stage else None,
            **fields,
        ))
        _write(self.root, self.record)

    @contextmanager
    def source_attempt(self, stage: StageRecord, number: int) -> Iterator[None]:
        started = monotonic()

        def record(error_type: str | None) -> None:
            stage.source_attempts.append(SourceAttempt(
                attempt=number, duration_ms=round((monotonic() - started) * 1000), error_type=error_type,
            ))

        try:
            yield
        except Exception as exc:
            record(type(exc).__name__)
            raise
        else:
            record(None)

    @contextmanager
    def stage(self, name: str, symbol: str | None = None) -> Iterator[StageRecord]:
        row = StageRecord(stage=name, symbol=symbol, started_at=datetime.now(UTC))
        started = monotonic()
        self.record.stages.append(row)
        self.event("INFO", "STAGE_STARTED", row)
        error_type = None
        try:
            yield row
            row.status = "success"
        except BaseException as exc:
            row.status = "failed" if isinstance(exc, Exception) else "interrupted"
            error_type = type(exc).__name__
            raise
        finally:
            row.ended_at = datetime.now(UTC)
            row.duration_ms = round((monotonic() - started) * 1000)
            if row.status == "interrupted":
                self.event("WARNING", "STAGE_INTERRUPTED", row, error_type=error_type)
            elif error_type:
                self.event("ERROR", "STAGE_FAILED", row, error_type=error_type)
            else:
                self.event("INFO", "STAGE_FINISHED", row)

    def finish(self, records: int | None = None, *, interrupted: bool = False) -> None:
        self.record.records = records
        self.record.ended_at = datetime.now(UTC)
        self.record.duration_ms = round((monotonic() - self._started) * 1000)
        if interrupted:
            self.record.status = "interrupted"
            self.record.error_code = "WRITER_INTERRUPTED"
            self.event("WARNING", "WRITER_INTERRUPTED")
        elif records is None:
            self.record.status = "failed"
            self.record.error_code = "REFRESH_FAILED"
            self.event("ERROR", "RUN_FAILED")
        else:
            self.record.status = "success"
            self.record.snapshot_id = self.record.run_id
            self.event("INFO", "RUN_SUCCEEDED")
