import pandas as pd
import pytest

from volatilityiq.analytics.regimes import regime_monitor


def test_regime_uses_only_earlier_observations_and_preserves_gaps():
    dates = pd.bdate_range("2025-01-06", periods=8)
    values = pd.Series([0.1, 0.2, 0.3, 0.2, 0.8, None, 0.9, 100.0], index=dates)
    result = regime_monitor(values, dates[3].date(), 3, 90, 3.5, min_count=3)
    prefix = regime_monitor(values.iloc[:5], dates[3].date(), 3, 90, 3.5, min_count=3)
    assert result["timeline"][:2] == prefix["timeline"]
    first, peak, missing, subsequent, _ = result["timeline"]
    assert first["percentile"] == 50
    assert first["reference_count"] == 3
    assert peak["percentile"] == 100 and peak["reference_end"] == first["date"]
    assert peak["robust_z"] == pytest.approx(0.6 / (0.05 * 1.4826))
    assert missing["regime"] is None
    assert not any(event["date"] == subsequent["date"] for event in result["alerts"])
    assert [alert["kind"] for alert in result["alerts"] if alert["date"] == peak["date"]] == [
        "regime_change", "high_percentile", "robust_anomaly",
    ]
    assert result["stress_periods"][0]["sessions"] == 1
