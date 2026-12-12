from datetime import UTC, datetime

import pandas as pd
import pytest
from fastapi.testclient import TestClient
from test_snapshot import StubProvider

from volatilityiq.api.app import create_app
from volatilityiq.ingestion import pipeline
from volatilityiq.storage.runs import list_runs
from volatilityiq.storage.snapshots import current_snapshot
from volatilityiq.storage.warehouse import WarehouseBuildError


def test_dbt_gates_publication_and_serves_actual_lineage(tmp_path, monkeypatch):
    pytest.importorskip("dbt.cli.main")
    monkeypatch.setenv("VOLATILITYIQ_TRANSFORM_ENGINE", "dbt")
    today = datetime(2026, 1, 9, 18, tzinfo=UTC)

    original = pipeline.refresh_snapshot(tmp_path, StubProvider(), "2026-01-05", today)
    client = TestClient(create_app(tmp_path))
    operations = client.get("/api/v1/data/operations").json()
    lineage = {entry["name"]: entry for entry in operations["lineage"]}
    assert operations["transform_engine"] == "dbt"
    assert lineage["silver_daily_prices"]["id"] in lineage["gold_daily_risk"]["depends_on"]
    instrument_dim = next(entry for entry in operations["catalog"] if entry["relation"] == "dim_instrument")
    assert {"market", "sector", "currency"} <= {column["name"] for column in instrument_dim["columns"]}
    original_gold = pipeline._gold_for_symbol

    def duplicate_session(bars, sessions):
        gold = original_gold(bars, sessions)
        return pd.concat([gold, gold.iloc[:1]], ignore_index=True)

    monkeypatch.setattr(pipeline, "_gold_for_symbol", duplicate_session)
    with pytest.raises(WarehouseBuildError):
        pipeline.refresh_snapshot(tmp_path, StubProvider(), "2026-01-05", today)
    failed, passed = list_runs(tmp_path)
    assert current_snapshot(tmp_path).name == original.snapshot_id
    assert failed.status == "failed"
    assert any("risk_input_keys" in model.node and model.status == "fail" for model in failed.models)
    assert (tmp_path / "quarantine" / failed.run_id / "dbt" / "run_results.json").is_file()
    assert any(model.status == "pass" for model in passed.models)
