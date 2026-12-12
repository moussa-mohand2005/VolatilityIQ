"""Atomic replacement with bounded handling of temporary Windows sharing locks."""

import os
from pathlib import Path
from time import sleep


def replace_file(source: Path, target: Path) -> None:
    for attempt in range(6):
        try:
            os.replace(source, target)
            return
        except PermissionError as exc:
            if getattr(exc, "winerror", None) not in (5, 32, 33) or attempt == 5:
                raise
            sleep(0.025 * 2**attempt)
