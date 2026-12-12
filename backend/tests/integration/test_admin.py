import json
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime

from fastapi.testclient import TestClient
from test_snapshot import StubProvider

from volatilityiq.api.app import create_app
from volatilityiq.ingestion.worker import process_next_job
from volatilityiq.storage.jobs import JobRequest, claim, enqueue
from volatilityiq.storage.snapshots import current_snapshot


def test_admin_requires_credentials_and_queues_idempotent_jobs(tmp_path, monkeypatch):
    token = "unit-test-credential-0123456789-demo"
    monkeypatch.delenv("VOLATILITYIQ_ADMIN_TOKEN", raising=False)
    client = TestClient(create_app(tmp_path))
    assert client.get("/api/v1/admin/capabilities").json() == {"enabled": False}
    assert client.get("/api/v1/admin/jobs").status_code == 503
    assert not (tmp_path / "operator.sqlite3").exists()
    monkeypatch.setenv("VOLATILITYIQ_ADMIN_TOKEN", token)
    request = {"action": "refresh"}
    assert client.post("/api/v1/admin/jobs", json=request).status_code == 401
    assert client.get("/api/v1/admin/jobs", headers={"Authorization": "Bearer bad"}).status_code == 401
    client.headers["Authorization"] = f"Bearer {token}"
    first = client.post("/api/v1/admin/jobs", json=request)
    second = client.post("/api/v1/admin/jobs", json=request)
    assert first.status_code == second.status_code == 202
    assert first.json()["id"] == second.json()["id"]
    assert first.json()["status"] == "queued"
    assert client.get("/api/v1/admin/jobs").json() == [first.json()]
    assert "token" not in first.json()


def test_admin_worker_executes_and_validates_without_http_process_writing(tmp_path, monkeypatch):
    token = "unit-test-credential-0123456789-demo"
    monkeypatch.setenv("VOLATILITYIQ_ADMIN_TOKEN", token)
    client = TestClient(create_app(tmp_path), headers={"Authorization": f"Bearer {token}"})
    refresh = client.post("/api/v1/admin/jobs", json={"action": "refresh"}).json()
    now = datetime(2026, 1, 9, 18, tzinfo=UTC)
    process_next_job(tmp_path, StubProvider(), "2026-01-05", now)
    result = client.get("/api/v1/admin/jobs").json()[0]
    assert result["id"] == refresh["id"] and result["status"] == "success"
    assert result["result"]["row_count"] == 8
    validate = client.post("/api/v1/admin/jobs", json={"action": "validate"}).json()
    process_next_job(tmp_path, StubProvider(), "2026-01-05", now)
    result = client.get("/api/v1/admin/jobs").json()[0]
    assert result["id"] == validate["id"] and result["result"]["valid"] is True


def test_targeted_refresh_reuses_other_sources_and_rebuild_is_offline(tmp_path, monkeypatch):
    class Source(StubProvider):
        def __init__(self):
            super().__init__()
            self.symbols = []

        def fetch_raw(self, symbol, start, end):
            self.symbols.append(symbol)
            return super().fetch_raw(symbol, start, end)

    def manifest():
        return json.loads((current_snapshot(tmp_path) / "manifest.json").read_text(encoding="utf-8"))

    token = "unit-test-credential-0123456789-demo"
    monkeypatch.setenv("VOLATILITYIQ_ADMIN_TOKEN", token)
    client = TestClient(create_app(tmp_path), headers={"Authorization": f"Bearer {token}"})
    endpoint = "/api/v1/admin/jobs"
    provider = Source()
    first_time = datetime(2026, 1, 8, 18, tzinfo=UTC)
    second_time = datetime(2026, 1, 9, 18, tzinfo=UTC)
    assert client.post(endpoint, json={"action": "refresh"}).status_code == 202
    process_next_job(tmp_path, provider, "2026-01-05", first_time)
    original = manifest()

    provider.symbols.clear()
    target = {"action": "refresh_instrument", "symbol": "S92.DE"}
    assert client.post(endpoint, json=target).status_code == 202
    process_next_job(tmp_path, provider, "2026-01-05", second_time)
    refreshed = manifest()
    assert provider.symbols == ["S92.DE"]
    assert refreshed["parent_snapshot_id"] == original["snapshot_id"]
    assert refreshed["instrument_retrieved_at"]["ENR.DE"] == original["instrument_retrieved_at"]["ENR.DE"]
    assert second_time <= datetime.fromisoformat(refreshed["instrument_retrieved_at"]["S92.DE"])
    assert datetime.fromisoformat(refreshed["instrument_retrieved_at"]["S92.DE"]) <= datetime.fromisoformat(
        refreshed["built_at"],
    )

    provider.symbols.clear()
    assert client.post(endpoint, json={"action": "rebuild"}).status_code == 202
    process_next_job(tmp_path, provider, "2026-01-05", datetime(2026, 1, 12, 18, tzinfo=UTC))
    rebuilt = manifest()
    assert provider.symbols == []
    assert rebuilt["snapshot_id"] != refreshed["snapshot_id"]
    assert rebuilt["as_of"] == refreshed["as_of"]
    assert rebuilt["instrument_retrieved_at"] == refreshed["instrument_retrieved_at"]


def test_retry_failed_job_and_reject_future_backfill(tmp_path, monkeypatch):
    token = "unit-test-credential-0123456789-demo"
    monkeypatch.setenv("VOLATILITYIQ_ADMIN_TOKEN", token)
    client = TestClient(create_app(tmp_path), headers={"Authorization": f"Bearer {token}"})
    endpoint = "/api/v1/admin/jobs"
    assert client.post(endpoint, json={"action": "backfill", "start_date": "2099-01-01"}).status_code == 422
    job = client.post(endpoint, json={"action": "backfill", "start_date": "2026-01-05"}).json()
    now = datetime(2026, 1, 9, 18, tzinfo=UTC)
    process_next_job(tmp_path, StubProvider("S92.DE"), "2026-01-07", now)
    assert client.get(endpoint).json()[0]["status"] == "failed"
    retry = client.post(f'{endpoint}/{job["id"]}/retry').json()
    assert retry["retry_of"] == job["id"]
    process_next_job(tmp_path, StubProvider(), "2026-01-07", now)
    outcome = client.get(endpoint).json()[0]
    assert outcome["status"] == "success" and outcome["request"]["start_date"] == "2026-01-05"


def test_concurrent_submissions_and_claims_use_one_active_job(tmp_path):
    request = JobRequest(action="refresh")
    with ThreadPoolExecutor(max_workers=4) as pool:
        queued = list(pool.map(lambda _: enqueue(tmp_path, request), range(4)))
        claims = list(pool.map(lambda _: claim(tmp_path), range(4)))
    assert len({job.id for job in queued}) == 1
    assert [job.id for job in claims if job is not None] == [queued[0].id]
