"""Runs the audio analysis over the library, several files at a time."""

import os
from concurrent.futures import ProcessPoolExecutor, as_completed
from concurrent.futures.process import BrokenProcessPool
from pathlib import Path

from .db import open_db
from .errors import file_problem
from .files import is_under
from .library import Progress, music_folder, no_progress

NEEDS_ANALYSIS = "(bpm IS NULL OR camelot IS NULL OR (energy IS NULL AND energy_an IS NULL))"


def default_workers() -> int:
    return max(1, min(4, (os.cpu_count() or 2) - 2))


def analyze_library(
    db: Path, everything: bool = False, workers: int | None = None, progress: Progress = no_progress
) -> dict:
    """Fills in missing BPM, key and energy. Values already in a file's tags always win."""
    from . import audio  # slow to import, and only needed here

    root = music_folder(db)
    query = "SELECT id, location, size, genre, bpm_tag FROM tracks"
    with open_db(db) as con:
        rows = con.execute(query if everything else f"{query} WHERE {NEEDS_ANALYSIS}").fetchall()
    rows = [r for r in rows if is_under(r["location"], root) and os.path.isfile(r["location"])]
    total, done, errors = len(rows), 0, []
    progress(0, total, "")

    def finish(row, result: dict) -> None:
        nonlocal done
        done += 1
        name = os.path.basename(row["location"])
        if "error" in result:
            errors.append(file_problem(name, result.get("code", "decode"), result["error"]))
        else:
            with open_db(db) as con:
                con.execute(
                    """UPDATE tracks SET bpm_an = :bpm, camelot_an = :key, energy_an = :energy,
                         analyzed_size = :size, bpm = COALESCE(bpm_tag, :bpm),
                         camelot = COALESCE(camelot_tag, :key) WHERE id = :id""",
                    {**result, "size": row["size"], "id": row["id"]},
                )
        progress(done, total, name)

    workers = workers or default_workers()
    pending = {row["id"]: row for row in rows}
    while pending:
        pool = ProcessPoolExecutor(max_workers=workers)
        try:
            futures = {
                pool.submit(audio.analyze, row["location"], row["genre"], row["bpm_tag"]): row
                for row in pending.values()
            }
            for future in as_completed(futures):
                row, result = futures[future], future.result()
                del pending[row["id"]]
                finish(row, result)
        except BrokenProcessPool:
            # A worker died, usually out of memory on a long file. Go on with fewer at a time;
            # when even one alone fails, skip the file it was working on.
            if workers == 1:
                row = pending.pop(next(iter(pending)))
                finish(row, {"error": "the analysis crashed on this file", "code": "crashed"})
            workers = max(1, workers // 2)
        finally:
            pool.shutdown(cancel_futures=True)
    return {"total": total, "analyzed": total - len(errors), "errors": errors}
