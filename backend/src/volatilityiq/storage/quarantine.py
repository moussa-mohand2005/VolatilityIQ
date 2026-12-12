"""Persist rejected provider payloads locally outside published snapshots."""

import os
from pathlib import Path
from urllib.parse import quote

import pandas as pd
from pyarrow import ArrowException


def _archive(frame: pd.DataFrame, directory: Path, name: str) -> None:
    destination = directory / f"{name}.parquet"
    temporary = destination.with_suffix(".tmp")
    try:
        try:
            frame.to_parquet(temporary)
        except (ArrowException, ValueError, TypeError):
            # Arbitrary mixed-type input can itself violate Parquet's schema.
            destination = destination.with_suffix(".json")
            frame.to_json(temporary, orient="split", date_format="iso", default_handler=str)
        os.replace(temporary, destination)
    finally:
        temporary.unlink(missing_ok=True)


def archive_rejection(
    root: Path, run_id: str, symbol: str, raw: pd.DataFrame, rejected: pd.DataFrame | None,
) -> None:
    directory = root / "quarantine" / run_id
    directory.mkdir(parents=True, exist_ok=True)
    name = quote(symbol, safe="")
    _archive(raw, directory, f"{name}.source")
    if rejected is not None and not rejected.empty:
        _archive(rejected, directory, f"{name}.rejected")
