import json
from datetime import UTC, datetime

from test_snapshot import StubProvider

from volatilityiq.cli import main


def test_status_reports_missing_snapshot_without_traceback(tmp_path, capsys):
    code = main(["status", "--data-root", str(tmp_path)])

    assert code == 1
    assert json.loads(capsys.readouterr().out)["code"] == "SNAPSHOT_UNAVAILABLE"


def test_refresh_validate_and_status_use_same_snapshot(tmp_path, capsys):
    now = lambda: datetime(2026, 1, 9, 18, tzinfo=UTC)
    provider = lambda: StubProvider()

    assert main(
        ["refresh", "--data-root", str(tmp_path), "--start", "2026-01-05"],
        provider_factory=provider, now_fn=now,
    ) == 0
    published = json.loads(capsys.readouterr().out)
    assert published["row_count"] == 8

    assert main(["validate", "--data-root", str(tmp_path)]) == 0
    assert json.loads(capsys.readouterr().out)["snapshot_id"] == published["snapshot_id"]

    assert main(["status", "--data-root", str(tmp_path)]) == 0
    assert json.loads(capsys.readouterr().out)["snapshot_id"] == published["snapshot_id"]


def test_refresh_synthetic_mode_is_clearly_labeled(tmp_path, capsys):
    now = lambda: datetime(2026, 1, 9, 18, tzinfo=UTC)

    assert main(
        ["refresh", "--data-root", str(tmp_path), "--start", "2024-01-02", "--mode", "synthetic"],
        now_fn=now,
    ) == 0
    capsys.readouterr()
    assert main(["status", "--data-root", str(tmp_path)]) == 0
    assert json.loads(capsys.readouterr().out)["provider"] == "synthetic_fixture"
