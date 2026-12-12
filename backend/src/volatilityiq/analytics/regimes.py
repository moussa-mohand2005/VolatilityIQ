"""Causal regime classification of each observation in a published price vintage."""

from collections import Counter
from collections.abc import Callable
from datetime import date, datetime

import numpy as np
import pandas as pd

from volatilityiq.analytics.financial import (
    DEFAULT_REGIME_BOUNDARIES,
    RegimeBoundaries,
    classify_percentile,
)

REGIMES = ("very_low", "low", "typical", "elevated", "exceptional")
MIN_REFERENCE_OBSERVATIONS = 252


def _scale(value: float, location: float, scale: float) -> float | None:
    return (value - location) / scale if scale > 0 else None


def _timeline(
    volatility: pd.Series, start: date, years: int, min_count: int, boundaries: RegimeBoundaries,
) -> list[dict]:
    volatility = volatility.sort_index()
    known = volatility.dropna()
    timestamps = known.index
    values = known.to_numpy(dtype=float)
    timeline = []
    for day, current in volatility.loc[pd.Timestamp(start):].items():
        cutoff = day - pd.DateOffset(years=years)
        left, right = timestamps.searchsorted([cutoff, day], side="left")
        sample = values[left:right]
        n = len(sample)
        point = {
            "date": day.date(), "volatility": None if pd.isna(current) else float(current),
            "reference_count": n, "reference_start": timestamps[left].date() if n else None,
            "reference_end": timestamps[right - 1].date() if n else None,
            "percentile": None, "z_score": None, "robust_z": None, "regime": None,
        }
        if pd.notna(current) and n >= min_count:
            below = np.count_nonzero(sample < current)
            equal = np.count_nonzero(sample == current)
            median = np.median(sample)
            percentile = float(100 * (below + 0.5 * equal) / n)
            point.update(
                percentile=percentile, regime=classify_percentile(percentile, boundaries),
                z_score=_scale(current, np.mean(sample), np.std(sample, ddof=1)) if n > 1 else None,
                robust_z=_scale(current, median, 1.4826 * np.median(np.abs(sample - median))),
            )
        timeline.append(point)
    return timeline


def _crossed(previous: float | None, current: float | None, threshold: float) -> bool:
    return previous is not None and current is not None and previous < threshold <= current


def _events(timeline: list[dict], percentile_alert: float, robust_z_alert: float) -> tuple[list, list, list]:
    alerts, transitions, stress = [], [], []
    previous = None
    regime_length = 0
    episode = None
    for point in timeline:
        regime = point["regime"]
        day = point["date"]
        if previous is not None and regime and previous["regime"]:
            if previous["regime"] != regime:
                transitions.append({"date": day, "previous": previous["regime"], "current": regime,
                                    "previous_sessions": regime_length, "volatility": point["volatility"]})
                alerts.append({"date": day, "kind": "regime_change", "regime": regime,
                               "value": point["percentile"], "threshold": None})
            for key, kind, threshold in (("percentile", "high_percentile", percentile_alert),
                                         ("robust_z", "robust_anomaly", robust_z_alert)):
                if _crossed(previous[key], point[key], threshold):
                    alerts.append({"date": day, "kind": kind, "regime": regime,
                                   "value": point[key], "threshold": threshold})
        if regime == "exceptional":
            if episode is None:
                episode = {"start": day, "end": day, "sessions": 0, "peak_volatility": point["volatility"]}
                stress.append(episode)
            episode["end"] = day
            episode["sessions"] += 1
            episode["peak_volatility"] = max(episode["peak_volatility"], point["volatility"])
        else:
            episode = None
        regime_length = regime_length + 1 if regime and previous and regime == previous["regime"] else int(bool(regime))
        previous = point
    return alerts, transitions, stress


def regime_monitor(
    volatility: pd.Series, start: date, years: int, percentile_alert: float, robust_z_alert: float,
    *, min_count: int = MIN_REFERENCE_OBSERVATIONS, boundaries: RegimeBoundaries = DEFAULT_REGIME_BOUNDARIES,
) -> dict:
    complete = (
        _timeline(volatility, volatility.index.min().date(), years, min_count, boundaries)
        if not volatility.empty else []
    )
    return _monitor_result(complete, start, percentile_alert, robust_z_alert)


def archived_regime_monitor(
    sessions: pd.DatetimeIndex,
    load_vintage: Callable[[date], tuple[pd.Series, str | None, datetime | None]],
    start: date, years: int, percentile_alert: float, robust_z_alert: float,
    *, boundaries: RegimeBoundaries = DEFAULT_REGIME_BOUNDARIES,
) -> dict:
    timeline = []
    for session in sessions:
        day = session.date()
        values, snapshot_id, collected = load_vintage(day)
        values = values.loc[:session].reindex(values.index.union(pd.DatetimeIndex([session])))
        point = _timeline(values, day, years, MIN_REFERENCE_OBSERVATIONS, boundaries)[0]
        point.update(source_snapshot_id=snapshot_id, source_retrieved_at=collected)
        timeline.append(point)
    return _monitor_result(timeline, start, percentile_alert, robust_z_alert)


def _monitor_result(complete: list[dict], start: date, percentile_alert: float, robust_z_alert: float) -> dict:
    timeline = [point for point in complete if point["date"] >= start]
    classified = Counter(point["regime"] for point in timeline if point["regime"])
    alerts, transitions, stress = _events(complete, percentile_alert, robust_z_alert)
    return {
        "timeline": timeline, "classified_sessions": sum(classified.values()),
        "distribution": {regime: classified[regime] for regime in REGIMES},
        "alerts": [alert for alert in alerts if alert["date"] >= start],
        "transitions": [transition for transition in transitions if transition["date"] >= start],
        "stress_periods": [episode for episode in stress if episode["end"] >= start],
    }
