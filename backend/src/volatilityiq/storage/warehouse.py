"""Build a serving database from a validated, unpublished snapshot."""

import json
import os
import subprocess
import sys
from dataclasses import asdict
from pathlib import Path
from typing import Literal

import duckdb
import pandas as pd

from volatilityiq.instruments import INSTRUMENTS
from volatilityiq.storage.runs import ModelResult

Engine = Literal["embedded", "dbt"]
_PROJECT = Path(__file__).resolve().parents[1] / "dbt_project"


class WarehouseBuildError(ValueError):
    def __init__(self, message: str, models: list[ModelResult] | None = None):
        super().__init__(message)
        self.models = models or []


def _register_inputs(con: duckdb.DuckDBPyConnection, silver: pd.DataFrame, gold: pd.DataFrame) -> None:
    con.register("silver_frame", silver)
    con.register("gold_frame", gold)


def _models(artifacts: Path) -> list[ModelResult]:
    path = artifacts / "run_results.json"
    if not path.is_file():
        return []
    payload = json.loads(path.read_text(encoding="utf-8"))
    return [ModelResult(
        node=row["unique_id"], status=row["status"],
        duration_ms=round(row["execution_time"] * 1000), failures=row.get("failures"),
    ) for row in payload["results"] if row["unique_id"].startswith(("model.", "test."))]


def published_lineage(snapshot: Path) -> list[dict]:
    path = snapshot / "dbt" / "manifest.json"
    if not path.is_file():
        return []
    graph = json.loads(path.read_text(encoding="utf-8"))
    nodes = {key: node for collection in ("sources", "nodes")
             for key, node in graph[collection].items()
             if node["resource_type"] in ("source", "model")}
    return [
        {"id": key, "name": node["name"], "type": node["resource_type"],
         "depends_on": [parent for parent in node.get("depends_on", {}).get("nodes", [])
                        if parent in nodes]}
        for key, node in sorted(nodes.items())
    ]


def _run_dbt(staging: Path, database: Path) -> list[ModelResult]:
    artifacts = staging.resolve() / "dbt"
    artifacts.mkdir()
    command = [sys.executable, "-c", "from dbt.cli.main import cli; cli()", "build",
               "--project-dir", str(_PROJECT), "--profiles-dir", str(_PROJECT),
               "--target-path", str(artifacts), "--log-path", str(artifacts)]
    environment = {**os.environ, "VOLATILITYIQ_DBT_DATABASE": str(database.resolve()),
                   "DBT_SEND_ANONYMOUS_USAGE_STATS": "false", "DBT_USE_COLORS": "false"}
    with (artifacts / "console.log").open("wb") as log:
        try:
            result = subprocess.run(command, cwd=staging.resolve(), env=environment,
                                    stdout=log, stderr=subprocess.STDOUT, timeout=180, check=False)
        except subprocess.TimeoutExpired as exc:
            raise WarehouseBuildError("dbt build exceeded 180 seconds") from exc
    models = _models(artifacts)
    if result.returncode != 0 or not models or not (artifacts / "manifest.json").is_file():
        raise WarehouseBuildError("dbt build did not complete; see local dbt artifacts", models)
    return models


def build_warehouse(
    staging: Path, silver: pd.DataFrame, gold: pd.DataFrame, engine: Engine,
) -> list[ModelResult]:
    database = staging / "analytics.duckdb"
    with duckdb.connect(str(database)) as con:
        _register_inputs(con, silver, gold)
        if engine == "embedded":
            con.execute("CREATE TABLE silver_daily_prices AS SELECT * FROM silver_frame")
            con.execute("CREATE TABLE gold_daily_risk AS SELECT * FROM gold_frame")
            return []
        registry = pd.DataFrame([
            {"symbol": symbol, **asdict(asset)}
            for symbol, asset in INSTRUMENTS.items()
        ])
        con.register("instrument_frame", registry)
        con.execute("CREATE SCHEMA ingest")
        con.execute("CREATE TABLE ingest.price_input AS SELECT * FROM silver_frame")
        con.execute("CREATE TABLE ingest.risk_input AS SELECT * FROM gold_frame")
        con.execute("CREATE TABLE ingest.instrument_input AS SELECT * FROM instrument_frame")
    models = _run_dbt(staging, database)
    with duckdb.connect(str(database), read_only=True) as con:
        counts = con.execute(
            "SELECT (SELECT count(*) FROM silver_daily_prices), "
            "(SELECT count(*) FROM gold_daily_risk)"
        ).fetchone()
    if counts != (len(silver), len(gold)):
        raise WarehouseBuildError("dbt serving counts disagree with validated Parquet inputs", models)
    return models
