"""Append-only logs that make file changes reversible.

Each line is written before the change it describes, so a crash can leave an entry for something
that never happened (harmless, undo skips it) but never a change without an entry.
"""

import json
import os
import time
from pathlib import Path

from .db import log_dir


class UndoLog:
    def __init__(self, db: Path, kind: str):
        folder = log_dir(db)
        folder.mkdir(parents=True, exist_ok=True)
        # Nanoseconds, so that names are unique and sort by age.
        self.path = folder / f"{kind}_{time.time_ns()}.jsonl"
        self._file = None

    def __enter__(self) -> "UndoLog":
        self._file = open(self.path, "x", encoding="utf-8")
        return self

    def __exit__(self, *_error) -> None:
        self._file.close()
        if self.path.stat().st_size == 0:
            self.path.unlink()

    def add(self, entry: dict) -> None:
        self._file.write(json.dumps(entry, ensure_ascii=False) + "\n")
        self._file.flush()
        os.fsync(self._file.fileno())


def latest(db: Path, kind: str) -> Path | None:
    return max(log_dir(db).glob(f"{kind}_*.jsonl"), default=None)


def read(path: Path) -> list[dict]:
    entries = []
    for line in path.read_text(encoding="utf-8").split("\n"):
        try:
            entries.append(json.loads(line))
        except json.JSONDecodeError:  # the empty last line, or one cut short by a crash
            continue
    return entries


def close(path: Path, failed: list[dict]) -> None:
    """Retires a log, or keeps only the entries that could not be undone so they can be retried."""
    if failed:
        text = "".join(json.dumps(entry, ensure_ascii=False) + "\n" for entry in failed)
        path.write_text(text, encoding="utf-8")
    else:
        os.replace(path, f"{path}.undone")
