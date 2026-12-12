from datetime import UTC, datetime

from fastapi.testclient import TestClient
from test_snapshot import StubProvider

from volatilityiq.api.app import create_app
from volatilityiq.ingestion.pipeline import refresh_snapshot
from volatilityiq.ingestion.policy import DataPolicy, save_policy
from volatilityiq.ingestion.scheduler import dispatch_due_refresh, read_scheduler
from volatilityiq.storage.runs import list_runs
from volatilityiq.storage.snapshots import current_snapshot, same_day_vintages


def test_scheduler_waits_for_close_and_runs_once_for_the_completed_session(tmp_path):
    before = datetime(2026, 1, 8, 16, 45, tzinfo=UTC)
    ready = datetime(2026, 1, 8, 17, 1, tzinfo=UTC)
    provider = StubProvider()
    dispatch_due_refresh(tmp_path, provider, "2026-01-05", before)
    assert list_runs(tmp_path) == []
    dispatch_due_refresh(tmp_path, provider, "2026-01-05", ready)
    dispatch_due_refresh(tmp_path, provider, "2026-01-05", ready)

    journal, = list_runs(tmp_path)
    assert journal.status == "success" and journal.trigger == "scheduled"
    assert read_scheduler(tmp_path)["next_run_at"] == "2026-01-09T17:00:00+00:00"


def test_scheduler_backs_off_after_a_failed_refresh(tmp_path):
    ready = datetime(2026, 1, 8, 17, 1, tzinfo=UTC)
    resumed = datetime(2026, 1, 8, 17, 17, tzinfo=UTC)
    dispatch_due_refresh(tmp_path, StubProvider("S92.DE"), "2026-01-05", ready)
    dispatch_due_refresh(tmp_path, StubProvider(), "2026-01-05", ready)
    assert len(list_runs(tmp_path)) == 1
    dispatch_due_refresh(tmp_path, StubProvider(), "2026-01-05", resumed)
    assert [run.status for run in list_runs(tmp_path)] == ["success", "failed"]


def test_operator_configures_refresh_backoff(tmp_path, monkeypatch):
    token = "operator-configuration-test-key-2026"
    monkeypatch.setenv("VOLATILITYIQ_ADMIN_TOKEN", token)
    client = TestClient(create_app(tmp_path))
    url = "/api/v1/admin/data-policy"
    policy = {"delay_minutes": 20, "max_attempts": 2, "retry_minutes": 5}
    assert client.put(url, json=policy).status_code == 401
    headers = {"Authorization": f"Bearer {token}"}
    assert client.put(url, headers=headers, json={**policy, "max_attempts": 0}).status_code == 422
    saved = client.put(url, headers=headers, json=policy)
    assert saved.status_code == 200
    assert TestClient(create_app(tmp_path)).get(url, headers=headers).json() == saved.json()
    first = datetime(2026, 1, 8, 16, 51, tzinfo=UTC)
    second = datetime(2026, 1, 8, 16, 57, tzinfo=UTC)
    dispatch_due_refresh(tmp_path, StubProvider("S92.DE"), "2026-01-05", first)
    assert read_scheduler(tmp_path)["retry_at"] == "2026-01-08T16:56:00+00:00"
    dispatch_due_refresh(tmp_path, StubProvider("S92.DE"), "2026-01-05", second)
    assert len(list_runs(tmp_path)) == 2
    assert read_scheduler(tmp_path)["status"] == "retry_limit"


def test_scheduler_applies_provider_and_pause_on_next_tick(tmp_path):
    ready = datetime(2026, 1, 8, 17, 1, tzinfo=UTC)
    save_policy(tmp_path, DataPolicy(provider="synthetic_fixture", scheduling_enabled=False))
    dispatch_due_refresh(tmp_path, StubProvider(), "2026-01-05", ready)
    assert read_scheduler(tmp_path)["status"] == "disabled"
    assert list_runs(tmp_path) == []
    save_policy(tmp_path, DataPolicy(provider="synthetic_fixture"))
    dispatch_due_refresh(tmp_path, StubProvider(), "2026-01-05", ready)
    assert list_runs(tmp_path)[0].provider == "synthetic_fixture"


def test_retention_keeps_original_daily_vintage_and_last_two_publications(tmp_path):
    provider = StubProvider()
    first, duplicate, previous = [
        refresh_snapshot(tmp_path, provider, "2026-01-05", datetime(2026, 1, 8, hour, tzinfo=UTC))
        for hour in (17, 18, 19)
    ]
    save_policy(tmp_path, DataPolicy(retention_days=1))
    latest = refresh_snapshot(tmp_path, provider, "2026-01-05", datetime(2026, 1, 12, 18, tzinfo=UTC))
    retained = {path.name for path in (tmp_path / "snapshots").iterdir()}
    assert retained == {first.snapshot_id, previous.snapshot_id, latest.snapshot_id}
    assert duplicate.snapshot_id not in retained
    assert current_snapshot(tmp_path).name == latest.snapshot_id
    vintages = same_day_vintages(tmp_path, "ENR.DE", "unknown_provider", latest.as_of)
    assert vintages[first.as_of][0].name == first.snapshot_id
