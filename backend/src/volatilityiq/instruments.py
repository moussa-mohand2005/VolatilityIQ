"""Instrument registry used by ingestion and the read-only API."""

from dataclasses import dataclass
from typing import Literal


@dataclass(frozen=True)
class Instrument:
    name: str
    asset_type: Literal["equity", "index"]
    currency: str
    market: str
    sector: str | None = None


INSTRUMENTS = {
    "ENR.DE": Instrument("Siemens Energy", "equity", "EUR", "DE", "industrials"),
    "S92.DE": Instrument("SMA Solar Technology", "equity", "EUR", "DE", "industrials"),
    "^GDAXI": Instrument("DAX", "index", "EUR", "DE"),
    "^STOXX": Instrument("STOXX Europe 600", "index", "EUR", "EUROPE"),
}
EQUITIES = {symbol: asset.name for symbol, asset in INSTRUMENTS.items() if asset.asset_type == "equity"}
BENCHMARKS = {symbol: asset.name for symbol, asset in INSTRUMENTS.items() if asset.asset_type == "index"}
