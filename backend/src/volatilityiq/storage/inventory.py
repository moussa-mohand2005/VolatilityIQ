"""Physical artifact inventory for a published snapshot."""

from pathlib import Path

from pyarrow.parquet import ParquetFile


def snapshot_inventory(snapshot: Path, counts: dict[str, int]) -> tuple[list[dict], list[dict]]:
    layers = {"bronze": [], "silver": [], "gold": [], "serving": []}
    artifacts = []
    for path in sorted(snapshot.rglob("*")):
        if not path.is_file():
            continue
        relative = path.relative_to(snapshot)
        layer = {
            "bronze": "bronze", "silver.parquet": "silver", "gold.parquet": "gold",
            "analytics.duckdb": "serving",
        }.get(relative.parts[0])
        records = counts.get(relative.as_posix())
        if layer == "bronze" and path.suffix == ".parquet":
            try:
                with ParquetFile(path) as parquet:
                    records = parquet.metadata.num_rows
            except (OSError, ValueError):
                records = None
        entry = {"path": relative.as_posix(), "bytes": path.stat().st_size,
                 "records": records, "layer": layer}
        artifacts.append(entry)
        if layer:
            layers[layer].append(entry)
    return artifacts, [
        {"layer": name, "files": len(entries), "bytes": sum(item["bytes"] for item in entries),
         "records": sum(item["records"] for item in entries)
         if all(item["records"] is not None for item in entries) else None}
        for name, entries in layers.items() if entries
    ]
