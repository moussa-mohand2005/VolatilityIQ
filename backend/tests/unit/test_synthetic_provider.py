from datetime import date

from volatilityiq.providers.synthetic import SyntheticProvider


def test_synthetic_history_is_deterministic_and_explicitly_labeled():
    provider = SyntheticProvider()

    first = provider.fetch_raw("ENR.DE", date(2026, 1, 5), date(2026, 2, 1))
    second = provider.fetch_raw("ENR.DE", date(2026, 1, 5), date(2026, 2, 1))

    assert first.equals(second)
    assert provider.name == "synthetic_fixture"
    assert len(first) > 10
    assert all(first["Adj Close"] > 0)


def test_synthetic_history_changes_by_symbol():
    provider = SyntheticProvider()

    siemens = provider.fetch_raw("ENR.DE", date(2026, 1, 5), date(2026, 2, 1))
    sma = provider.fetch_raw("S92.DE", date(2026, 1, 5), date(2026, 2, 1))

    assert not siemens["Adj Close"].equals(sma["Adj Close"])
