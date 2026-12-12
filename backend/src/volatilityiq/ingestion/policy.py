"""Persist the administrator's data policy with atomic replacement."""

from pathlib import Path
from typing import Literal
from uuid import uuid4

from pydantic import BaseModel, ConfigDict, Field

from volatilityiq.providers.synthetic import SyntheticProvider
from volatilityiq.providers.yahoo import YahooProvider
from volatilityiq.storage.atomic import replace_file


class DataPolicy(BaseModel):
    model_config = ConfigDict(extra="forbid")

    provider: Literal["configured", "yfinance", "synthetic_fixture"] = "configured"
    scheduling_enabled: bool = True
    delay_minutes: int = Field(default=30, ge=0, le=720)
    max_attempts: int = Field(default=3, ge=1, le=10)
    retry_minutes: int = Field(default=15, ge=1, le=120)
    retention_days: int | None = Field(default=None, ge=1, le=3650)


def read_policy(root: Path) -> DataPolicy | None:
    try:
        saved = (root / "data-policy.json").read_text(encoding="utf-8")
    except FileNotFoundError:
        return None
    return DataPolicy.model_validate_json(saved)


def save_policy(root: Path, policy: DataPolicy) -> None:
    root.mkdir(parents=True, exist_ok=True)
    temporary = root / f".data-policy-{uuid4().hex}.tmp"
    try:
        temporary.write_text(policy.model_dump_json(indent=2), encoding="utf-8")
        replace_file(temporary, root / "data-policy.json")
    finally:
        temporary.unlink(missing_ok=True)


def policy_provider(policy: DataPolicy, fallback: object) -> object:
    if policy.provider in ("configured", getattr(fallback, "name", None)):
        return fallback
    return SyntheticProvider() if policy.provider == "synthetic_fixture" else YahooProvider()
