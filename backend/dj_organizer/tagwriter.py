"""Writes detected BPM and key into files that have none, so DJ software can read them."""

import os
from pathlib import Path

from . import undolog
from .camelot import CLASSIC
from .db import open_db
from .errors import UserError, file_problem
from .files import is_under
from .library import music_folder
from .tags import read_tags, remove_tags, write_tags


def plan_write_tags(db: Path, camelot: bool = False) -> list[dict]:
    """Existing tags are never replaced: only what is missing is listed."""
    root = music_folder(db)
    with open_db(db) as con:
        rows = con.execute(
            """SELECT id, location, bpm_tag, bpm_an, camelot_tag, camelot_an FROM tracks
               WHERE (bpm_tag IS NULL AND bpm_an IS NOT NULL)
                  OR (camelot_tag IS NULL AND camelot_an IS NOT NULL) ORDER BY location"""
        ).fetchall()
    plan = []
    for row in rows:
        if not is_under(row["location"], root) or not os.path.isfile(row["location"]):
            continue
        key = row["camelot_an"] if row["camelot_tag"] is None else None
        plan.append(
            {
                "id": row["id"],
                "location": row["location"],
                "bpm": row["bpm_an"] if row["bpm_tag"] is None else None,
                "key": key if camelot or key is None else CLASSIC[key],
            }
        )
    return plan


def _refresh(db: Path, track_id: int, path: str, old_size: int) -> None:
    """Reads the tags back, and keeps the analysis valid although the file size changed."""
    tags, size = read_tags(path), os.path.getsize(path)
    with open_db(db) as con:
        con.execute(
            """UPDATE tracks SET bpm_tag = :bpm, camelot_tag = :key,
                 bpm = COALESCE(:bpm, bpm_an), camelot = COALESCE(:key, camelot_an), size = :size,
                 analyzed_size = CASE WHEN analyzed_size = :old THEN :size ELSE analyzed_size END
               WHERE id = :id""",
            {"bpm": tags.bpm, "key": tags.camelot, "size": size, "old": old_size, "id": track_id},
        )


def apply_write_tags(db: Path, camelot: bool = False) -> dict:
    written, errors = 0, []
    with undolog.UndoLog(db, "tags") as log:
        for item in plan_write_tags(db, camelot):
            path = item["location"]
            has_bpm, has_key = item["bpm"] is not None, item["key"] is not None
            log.add({"id": item["id"], "location": path, "bpm": has_bpm, "key": has_key})
            try:
                old_size = os.path.getsize(path)
                write_tags(path, item["bpm"], item["key"])
                _refresh(db, item["id"], path, old_size)
            except Exception as error:  # mutagen raises many kinds
                errors.append(file_problem(os.path.basename(path), "tags", str(error)))
                continue
            written += 1
    return {"written": written, "errors": errors}


def undo_write_tags(db: Path) -> dict:
    """Removes the BPM and key tags that the last write added."""
    log = undolog.latest(db, "tags")
    if log is None:
        raise UserError("There is nothing to undo.", "nothing_to_undo")
    restored, errors, failed = 0, [], []
    for entry in undolog.read(log):
        with open_db(db) as con:  # the file may have been organized since
            row = con.execute("SELECT location FROM tracks WHERE id = ?", (entry["id"],)).fetchone()
        path = row["location"] if row else entry["location"]
        try:
            old_size = os.path.getsize(path)
            remove_tags(path, bpm=entry["bpm"], key=entry["key"])
            _refresh(db, entry["id"], path, old_size)
        except Exception as error:
            errors.append(file_problem(os.path.basename(path), "tags", str(error)))
            failed.append(entry)
            continue
        restored += 1
    undolog.close(log, failed)
    return {"restored": restored, "errors": errors}
