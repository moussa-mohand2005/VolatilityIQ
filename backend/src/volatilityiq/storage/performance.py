"""Summaries of actual measurements recorded in local pipeline journals."""

from collections import Counter, defaultdict
from statistics import median

from volatilityiq.storage.runs import RunRecord, SourceAttempt


def pipeline_performance(runs: list[RunRecord]) -> dict:
    outcomes = Counter(run.status for run in runs)
    completed = len(runs) - outcomes["running"]
    successes = [run for run in runs if run.status == "success"]
    source_attempts: dict[str, list[SourceAttempt]] = defaultdict(list)
    stage_durations: dict[str, list[int]] = defaultdict(list)
    timeline = []
    for run in reversed(runs):
        processed = []
        for stage in run.stages:
            if stage.stage == "validation" and stage.records is not None:
                processed.append(stage.records)
            if stage.duration_ms is not None:
                stage_durations[stage.stage].append(stage.duration_ms)
            if stage.source_attempts:
                source_attempts[run.provider].extend(stage.source_attempts)
        timeline.append({
            "run_id": run.run_id, "started_at": run.started_at, "status": run.status,
            "duration_ms": run.duration_ms, "processed_records": sum(processed) if processed else None,
        })
    return {
        "runs": timeline, "completed": completed, "successful": len(successes),
        "failed": outcomes["failed"], "interrupted": outcomes["interrupted"],
        "success_rate": len(successes) / completed if completed else None,
        "last_success_at": successes[0].ended_at if successes else None,
        "stages": [
            {"stage": stage, "samples": len(durations), "median_ms": median(durations)}
            for stage, durations in sorted(stage_durations.items(), key=lambda item: -median(item[1]))
        ],
        "sources": [
            {"provider": provider, "attempts": len(entries), "timing_samples": len(entries),
             "failed": sum(entry.error_type is not None for entry in entries),
             "median_ms": median(entry.duration_ms for entry in entries)}
            for provider, entries in sorted(source_attempts.items())
        ],
    }
