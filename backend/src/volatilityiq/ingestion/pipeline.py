"""Fetch, validate and publish one coherent market snapshot."""

import json
import logging
import os
import shutil
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from pathlib import Path
from time import monotonic, sleep

import pandas as pd
from filelock import FileLock

from volatilityiq.analytics.financial import WINDOWS, log_returns, rolling_volatility
from volatilityiq.ingestion.policy import read_policy
from volatilityiq.instruments import BENCHMARKS, EQUITIES
from volatilityiq.providers.yahoo import normalize_bars
from volatilityiq.quality.daily import (
    DataQualityError,
    QualityCheck,
    expected_sessions,
    latest_completed_session,
    validate_bars,
)
from volatilityiq.storage.quarantine import archive_rejection
from volatilityiq.storage.runs import (
    QualityCheckRecord,
    QualityObservation,
    RunJournal,
    StageRecord,
    recover_interrupted_runs,
)
from volatilityiq.storage.snapshots import (
    current_snapshot,
    expire_redundant_snapshots,
    publish_pointer,
)
from volatilityiq.storage.warehouse import WarehouseBuildError, build_warehouse

SYMBOLS = tuple(EQUITIES)
_LOGGER = logging.getLogger(__name__)


@dataclass(frozen=True)
class SnapshotResult:
    snapshot_id: str
    as_of: date
    row_count: int
    missing_sessions: dict[str, tuple[date, ...]]


@dataclass(frozen=True)
class ReusePlan:
    snapshot: Path
    manifest: dict
    target_symbol: str | None

    @property
    def rebuild(self) -> bool:
        return self.target_symbol is None

    def start(self) -> str:
        if "start_date" in self.manifest:
            return self.manifest["start_date"]
        prices = pd.read_parquet(self.snapshot / "silver.parquet", columns=["trading_date"])
        first = pd.Timestamp(prices["trading_date"].min()).date().isoformat()
        missing = [day for symbol in SYMBOLS for day in self.manifest["missing_sessions"].get(symbol, [])]
        return min([first, *missing])


def _gold_for_symbol(bars: pd.DataFrame, sessions: pd.DatetimeIndex) -> pd.DataFrame:
    ordered = bars.sort_values("trading_date")
    prices = pd.Series(
        ordered["adjusted_close"].to_numpy(),
        index=pd.DatetimeIndex(ordered["trading_date"]),
    )
    result = ordered[["symbol", "trading_date"]].reset_index(drop=True).copy()
    observed = pd.DatetimeIndex(result["trading_date"])
    result["log_return"] = log_returns(prices, sessions).reindex(observed).to_numpy()
    for window in WINDOWS:
        result[f"volatility_{window}"] = (
            rolling_volatility(prices, sessions, window).reindex(observed).to_numpy()
        )
    return result


def _extract(provider, symbol, start, end, journal):
    with journal.stage("extraction", symbol) as stage:
        for attempt in (1, 2, 3):
            try:
                with journal.source_attempt(stage, attempt):
                    frame = provider.fetch_raw(symbol, start, end)
                stage.records = len(frame)
                return frame
            except (TimeoutError, ConnectionError) as exc:
                if attempt == 3:
                    raise
                stage.status = "retrying"
                journal.event(
                    "WARNING", "EXTRACTION_RETRY", stage,
                    error_type=type(exc).__name__, attempt=attempt,
                )
                sleep(0.25 * 2 ** (attempt - 1))
                stage.status = "running"
                journal.event("INFO", "EXTRACTION_RESUMED", stage, attempt=attempt + 1)


def _record_checks(
    journal: RunJournal, observation: QualityObservation, checks: tuple[QualityCheck, ...],
) -> None:
    observation.checks = [QualityCheckRecord(
        code=check.code, status=check.status, column=check.column,
        affected_rows=len(check.positions) if check.positions is not None else None,
        sample_positions=list(check.positions[:50]) if check.positions else [],
    ) for check in checks]
    journal.record.quality.append(observation)


def _record_rejection(
    journal: RunJournal, stage: StageRecord, raw: pd.DataFrame,
    candidate: pd.DataFrame | None, error: DataQualityError,
) -> None:
    positions = error.rejected_positions
    rejected = None if candidate is None or positions is None else candidate.iloc[list(positions)]
    stage.rejected_records = None if positions is None else len(positions)
    archived = False
    try:
        archive_rejection(journal.root, journal.record.run_id, stage.symbol, raw, rejected)
        archived = True
    except (OSError, TypeError, ValueError) as exc:
        journal.event("WARNING", "QUARANTINE_WRITE_FAILED", stage, error_type=type(exc).__name__)
    _record_checks(journal, QualityObservation(
        symbol=stage.symbol, rows_checked=len(candidate) if candidate is not None else len(raw),
        rows_rejected=stage.rejected_records, quarantined=archived,
    ), error.checks)
    journal.event("ERROR", "DATA_QUALITY_REJECTED", stage)


def _validated_candidate(raw, symbol, sessions, journal, required):
    with journal.stage("normalization", symbol) as stage:
        try:
            canonical = normalize_bars(raw, symbol)
        except (ValueError, TypeError, KeyError) as exc:
            quality_error = DataQualityError(
                "provider payload layout is incompatible", (QualityCheck("SOURCE_LAYOUT", "failed"),),
            )
            _record_rejection(journal, stage, raw, None, quality_error)
            raise quality_error from exc
        if not required:
            canonical = canonical.loc[canonical["trading_date"].isin(sessions.date)].copy()
        stage.records = len(canonical)
    with journal.stage("validation", symbol) as stage:
        stage.records = len(canonical)
        try:
            report = validate_bars(canonical, sessions)
        except DataQualityError as exc:
            _record_rejection(journal, stage, raw, canonical, exc)
            raise
        stage.missing_sessions = len(report.missing_sessions)
        stage.rejected_records = 0
        _record_checks(journal, QualityObservation(
            symbol=symbol, rows_checked=stage.records, rows_rejected=0,
            expected_sessions=report.expected_sessions, observed_sessions=report.observed_sessions,
            missing_sessions=list(report.missing_sessions),
        ), report.checks)
        if report.missing_sessions:
            journal.event("WARNING", "MISSING_TRADING_SESSIONS", stage)
    return canonical, report


def _refresh_locked(
    data_root: Path, provider: object, start: str, now_utc: datetime, journal: RunJournal,
    reuse: ReusePlan | None,
) -> SnapshotResult:
    """Publish only after both instruments and every artifact validate."""
    started = monotonic()

    def timestamp() -> str:
        return (now_utc + timedelta(seconds=monotonic() - started)).isoformat()

    with journal.stage("session_calendar") as stage:
        start_date = date.fromisoformat(reuse.start() if reuse else start)
        journal.record.start_date = start_date.isoformat()
        as_of = latest_completed_session(now_utc)
        if reuse and reuse.rebuild:
            as_of = date.fromisoformat(reuse.manifest["as_of"])
        if start_date > as_of:
            raise ValueError("start follows latest completed session")
        end = as_of + timedelta(days=1)
        sessions = expected_sessions(start_date, as_of)
        stage.records = len(sessions)
    raw_frames = {}
    silver_frames = []
    gold_frames = []
    missing_sessions = {}
    benchmarks = []
    source_times = {}
    benchmark_symbols = getattr(provider, "benchmark_symbols", ())
    if reuse:
        benchmark_symbols = tuple(reuse.manifest.get("benchmarks", ()))
        if reuse.target_symbol in BENCHMARKS:
            benchmark_symbols = tuple(dict.fromkeys((*benchmark_symbols, reuse.target_symbol)))
    for symbol in (*SYMBOLS, *benchmark_symbols):
        required = symbol in SYMBOLS
        try:
            if reuse and symbol != reuse.target_symbol:
                with journal.stage("bronze_reuse", symbol) as stage:
                    raw = pd.read_parquet(reuse.snapshot / "bronze" / f"{symbol}.parquet")
                    stage.records = len(raw)
                source_times[symbol] = reuse.manifest.get("instrument_retrieved_at", {}).get(
                    symbol, reuse.manifest["retrieved_at"],
                )
            else:
                raw = _extract(provider, symbol, start_date, end, journal)
                source_times[symbol] = timestamp()
            canonical, report = _validated_candidate(raw, symbol, sessions, journal, required)
            with journal.stage("metrics", symbol) as stage:
                gold_rows = _gold_for_symbol(canonical, sessions)
                stage.records = len(gold_rows)
        except (OSError, ValueError, TypeError, KeyError) as exc:
            if required or (reuse and (reuse.rebuild or symbol == reuse.target_symbol)):
                raise
            _LOGGER.warning("Benchmark %s unavailable (%s)", symbol, type(exc).__name__)
            journal.event("WARNING", "BENCHMARK_SKIPPED", journal.record.stages[-1])
            continue
        raw_frames[symbol] = raw
        silver_frames.append(canonical)
        gold_frames.append(gold_rows)
        missing_sessions[symbol] = report.missing_sessions
        if not required:
            benchmarks.append(symbol)
    silver = pd.concat(silver_frames, ignore_index=True)
    gold = pd.concat(gold_frames, ignore_index=True)
    engine = os.getenv("VOLATILITYIQ_TRANSFORM_ENGINE", "embedded")
    if engine not in ("embedded", "dbt"):
        raise ValueError("unknown warehouse transformation engine")
    snapshot_id = journal.record.run_id
    staging = data_root / ".staging" / snapshot_id
    published = data_root / "snapshots" / snapshot_id
    try:
        with journal.stage("bronze") as stage:
            (staging / "bronze").mkdir(parents=True)
            for symbol, raw in raw_frames.items():
                raw.to_parquet(staging / "bronze" / f"{symbol}.parquet")
            stage.records = sum(map(len, raw_frames.values()))
        with journal.stage("silver") as stage:
            silver.to_parquet(staging / "silver.parquet", index=False)
            stage.records = len(silver)
        with journal.stage("gold") as stage:
            gold.to_parquet(staging / "gold.parquet", index=False)
            stage.records = len(gold)
        with journal.stage("dbt" if engine == "dbt" else "serving") as stage:
            try:
                journal.record.models = build_warehouse(staging, silver, gold, engine)
            except WarehouseBuildError as exc:
                journal.record.models = exc.models
                if (staging / "dbt").is_dir():
                    rejected_dbt = data_root / "quarantine" / snapshot_id / "dbt"
                    rejected_dbt.parent.mkdir(parents=True, exist_ok=True)
                    os.replace(staging / "dbt", rejected_dbt)
                raise
            stage.records = len(silver)
        manifest = {
            "snapshot_id": snapshot_id, "as_of": as_of.isoformat(),
            "start_date": start_date.isoformat(), "built_at": timestamp(),
            "retrieved_at": reuse.manifest["retrieved_at"] if reuse and reuse.rebuild else now_utc.isoformat(),
            "instrument_retrieved_at": {symbol: source_times[symbol] for symbol in raw_frames},
            "provider": journal.record.provider,
            "adjustment_method": (reuse.manifest.get("adjustment_method", "unspecified") if reuse else
                                  getattr(provider, "adjustment_method", "unspecified")),
            "parent_snapshot_id": reuse.snapshot.name if reuse else None,
            "job_id": journal.record.job_id,
            "row_count": len(silver),
            "transform_engine": engine,
            "latest_observations": {
                str(symbol): day.isoformat()
                for symbol, day in silver.groupby("symbol")["trading_date"].max().items()
            },
            "benchmarks": benchmarks,
            "missing_sessions": {
                symbol: [day.isoformat() for day in dates]
                for symbol, dates in missing_sessions.items()
            },
        }
        with journal.stage("publication") as stage:
            (staging / "manifest.json").write_text(
                json.dumps(manifest, indent=2), encoding="utf-8"
            )
            published.parent.mkdir(parents=True, exist_ok=True)
            os.replace(staging, published)
            publish_pointer(data_root, snapshot_id)
            stage.records = len(silver)
    finally:
        if staging.exists():
            shutil.rmtree(staging)
    return SnapshotResult(snapshot_id, as_of, len(silver), missing_sessions)


def refresh_snapshot(
    data_root: Path, provider: object, start: str, now_utc: datetime, *, trigger: str = "manual",
    target_symbol: str | None = None, rebuild: bool = False, job_id: str | None = None,
) -> SnapshotResult:
    """Allow one refresh writer at a time, across processes."""
    data_root = Path(data_root)
    data_root.mkdir(parents=True, exist_ok=True)
    with FileLock(str(data_root / ".refresh.lock"), timeout=0):
        recover_interrupted_runs(data_root)
        policy = read_policy(data_root)
        previous = None
        if policy and policy.retention_days:
            try:
                previous = current_snapshot(data_root)
            except FileNotFoundError:
                pass
        name = getattr(provider, "name", "unknown_provider")
        reuse = None
        if rebuild or target_symbol is not None:
            snapshot = current_snapshot(data_root)
            manifest = json.loads((snapshot / "manifest.json").read_text(encoding="utf-8"))
            if not rebuild and manifest["provider"] != name:
                raise ValueError("targeted refresh requires the published provider")
            reuse = ReusePlan(snapshot, manifest, target_symbol)
            name = manifest["provider"]
        journal = RunJournal(data_root, name, start, trigger, job_id)
        try:
            result = _refresh_locked(data_root, provider, start, now_utc, journal, reuse)
        except KeyboardInterrupt:
            journal.finish(interrupted=True)
            raise
        except Exception:
            journal.finish()
            raise
        journal.finish(result.row_count)
        if policy and policy.retention_days:
            try:
                removed = expire_redundant_snapshots(data_root, previous, now_utc, policy.retention_days)
                _LOGGER.info("Snapshot retention removed %s expired artifacts", removed)
            except (OSError, ValueError, KeyError) as exc:
                _LOGGER.warning("Snapshot retention unavailable (%s)", type(exc).__name__)
        return result
