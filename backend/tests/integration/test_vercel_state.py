import json
from datetime import UTC, datetime
from pathlib import Path
from unittest.mock import Mock

import pytest
import requests
from fastapi.testclient import TestClient

from volatilityiq.api.vercel import cloud_app, run_scheduled
from volatilityiq.storage.vercel_state import BlobConflict, CloudState, VercelBlob


def test_vercel_blob_uses_project_oidc_for_conditional_publishing(monkeypatch):
    monkeypatch.setenv("BLOB_STORE_ID", "store_Test123")
    monkeypatch.setenv("VERCEL_OIDC_TOKEN", "job-token")
    monkeypatch.delenv("BLOB_READ_WRITE_TOKEN", raising=False)
    put = Mock(return_value=Mock(status_code=200))
    monkeypatch.setattr(requests, "put", put)

    VercelBlob.from_environment().put("state.zip", b"job-state", previous='"old"')
    VercelBlob.from_environment("request-token").put("state.zip", b"request-state", previous='"new"')

    job, request = [call.kwargs["headers"] for call in put.call_args_list]
    assert job["Authorization"] == "Bearer job-token"
    assert request["Authorization"] == "Bearer request-token"
    assert request["x-vercel-blob-store-id"] == "Test123"
    assert request["x-if-match"] == '"new"'


class MemoryBlob:
    def __init__(self):
        self.objects: dict[str, tuple[bytes, str]] = {}

    def get(self, key: str, *, fresh: bool = False):
        return self.objects.get(key)

    def put(self, key: str, payload: bytes, *, previous: str | None = None):
        current = self.objects.get(key)
        if (current[1] if current else None) != previous:
            raise BlobConflict
        self.objects[key] = payload, str(int(previous or '0') + 1)


def publish(root: Path, name: str):
    directory = root / 'snapshots' / name
    directory.mkdir(parents=True)
    (directory / 'manifest.json').write_text(json.dumps({'snapshot_id': name}))
    (directory / 'analytics.duckdb').write_bytes(name.encode())
    (root / 'current.json').write_text(json.dumps({'snapshot_id': name}))


def test_restores_current_snapshot_and_reads_archives_on_request(tmp_path):
    blob = MemoryBlob()
    state = CloudState(blob)
    first = tmp_path / 'first'
    first.mkdir()
    initial = state.restore(first)
    publish(first, 'first')
    state.save(first, initial)

    second = tmp_path / 'second'
    second.mkdir()
    version = state.restore(second)
    publish(second, 'second')
    state.save(second, version)

    clean = tmp_path / 'clean'
    clean.mkdir()
    state.restore(clean)
    old = clean / 'snapshots/first'
    assert (clean / 'snapshots/second/analytics.duckdb').read_bytes() == b'second'
    assert (old / 'manifest.json').is_file()
    with state.archived_directory(old) as directory:
        assert (directory / 'analytics.duckdb').read_bytes() == b'first'
    assert (old / 'analytics.duckdb').read_bytes() == b''


def test_stale_write_does_not_replace_the_visible_workspace(tmp_path):
    state = CloudState(MemoryBlob())
    stale = tmp_path / 'stale'
    stale.mkdir()
    old_version = state.restore(stale)
    live = tmp_path / 'live'
    live.mkdir()
    newer_version = state.restore(live)
    publish(live, 'kept')
    state.save(live, newer_version)

    publish(stale, 'stale')
    with pytest.raises(BlobConflict):
        state.save(stale, old_version)

    clean = tmp_path / 'clean'
    clean.mkdir()
    state.restore(clean)
    assert json.loads((clean / 'current.json').read_text())['snapshot_id'] == 'kept'
    assert not (clean / 'snapshots/stale').exists()


def test_api_edits_are_persistent_across_instances(monkeypatch):
    monkeypatch.setenv('VOLATILITYIQ_ADMIN_TOKEN', 'x' * 32)
    blob = MemoryBlob()
    client = TestClient(cloud_app(CloudState(blob)))
    auth = {'Authorization': 'Bearer ' + 'x' * 32}
    assert client.get('/health/live').status_code == 200
    assert client.get('/health/ready').status_code == 503
    initial = client.get('/api/v1/admin/data-policy', headers=auth).json()
    initial['delay_minutes'] = 45
    changed = client.put('/api/v1/admin/data-policy', json=initial, headers=auth)
    assert changed.status_code == 200
    restarted = TestClient(cloud_app(CloudState(blob)))
    payload = restarted.get('/api/v1/admin/data-policy', headers=auth).json()
    assert payload['delay_minutes'] == 45


def test_scheduled_pipeline_serves_published_data_in_a_new_instance(monkeypatch):
    monkeypatch.setenv('VOLATILITYIQ_MODE', 'synthetic')
    monkeypatch.setenv('VOLATILITYIQ_TRANSFORM_ENGINE', 'embedded')
    monkeypatch.setenv('VOLATILITYIQ_START', '2026-01-05')
    blob = MemoryBlob()
    run_scheduled(CloudState(blob), now=datetime(2026, 1, 9, 19, tzinfo=UTC))

    client = TestClient(cloud_app(CloudState(blob)))
    assert client.get('/health/ready').status_code == 200
    detail = client.get('/api/v1/data/status').json()
    assert detail['provider'] == 'synthetic_fixture'
    assert detail['as_of'] == '2026-01-09'
