"""The SQLite library and where it lives."""

import os
import sqlite3
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path

SCHEMA = """
CREATE TABLE IF NOT EXISTS tracks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    location TEXT UNIQUE NOT NULL,
    size INTEGER,
    title TEXT, artist TEXT,
    genre_tag TEXT,                       -- genre as written in the file
    genre_folder TEXT,                    -- top folder the file was in when scanned
    genre TEXT,                           -- destination folder
    genre_manual INTEGER NOT NULL DEFAULT 0,
    bpm REAL, camelot TEXT,               -- value in use: the file's tag, else the analysis
    bpm_tag REAL, camelot_tag TEXT,
    bpm_an REAL, camelot_an TEXT,
    energy_an INTEGER,                    -- estimate from the audio
    analyzed_size INTEGER,                -- size of the file when it was analyzed
    analysis_error TEXT,                  -- code of the last failed analysis, if it failed
    duration REAL,
    energy INTEGER, vibe TEXT, role TEXT  -- set by the user
);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);
"""
# Columns added after the first version, so an older library file keeps working.
ADDED_COLUMNS = {
    "genre_folder": "TEXT", "bpm_tag": "REAL", "camelot_tag": "TEXT", "bpm_an": "REAL",
    "camelot_an": "TEXT", "energy_an": "INTEGER", "analyzed_size": "INTEGER",
    "analysis_error": "TEXT",
}  # fmt: skip


def default_db() -> Path:
    home = os.environ.get("DJ_ORGANIZER_HOME")
    return (Path(home) if home else Path.home() / ".dj-organizer") / "library.db"


def log_dir(db: Path) -> Path:
    """Undo logs live next to the library they belong to."""
    return Path(db).parent / "logs"


def init(db: Path) -> None:
    db = Path(db)
    db.parent.mkdir(parents=True, exist_ok=True)
    with open_db(db) as con:
        con.executescript(SCHEMA)
        existing = {row["name"] for row in con.execute("PRAGMA table_info(tracks)")}
        for name, kind in ADDED_COLUMNS.items():
            if name not in existing:
                con.execute(f"ALTER TABLE tracks ADD COLUMN {name} {kind}")


@contextmanager
def open_db(db: Path) -> Iterator[sqlite3.Connection]:
    """A connection that commits on success, rolls back on error and always closes."""
    con = sqlite3.connect(db, timeout=10)
    con.row_factory = sqlite3.Row
    try:
        with con:
            yield con
    finally:
        con.close()


def get_setting(con: sqlite3.Connection, key: str, default: str | None = None) -> str | None:
    row = con.execute("SELECT value FROM settings WHERE key = ?", (key,)).fetchone()
    return row[0] if row else default


def set_setting(con: sqlite3.Connection, key: str, value: str) -> None:
    con.execute("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)", (key, value))
