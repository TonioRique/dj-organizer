"""Runs the audio analysis over the library, several files at a time."""

import os
from concurrent.futures import ProcessPoolExecutor, as_completed
from concurrent.futures.process import BrokenProcessPool
from pathlib import Path

from . import ffmpeg
from .db import open_db
from .errors import file_problem
from .files import is_under
from .library import Progress, music_folder, no_progress

MISSING = "(bpm IS NULL OR camelot IS NULL OR (energy IS NULL AND energy_an IS NULL))"


def needs_analysis(has_ffmpeg: bool) -> str:
    """Tracks still missing a value, leaving out the ones whose analysis already failed on this
    same file. Those that only lacked ffmpeg come back once it is installed, and a crash is
    tried again every time: it is often the machine, or a file still being copied."""
    retry = " AND analysis_error != 'needs_ffmpeg'" if has_ffmpeg else ""
    gave_up = (
        f"(analysis_error IS NOT NULL AND analysis_error != 'crashed' AND analyzed_size IS size"
        f"{retry})"
    )
    return f"({MISSING} AND NOT {gave_up})"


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
        where = needs_analysis(ffmpeg.find() is not None)
        rows = con.execute(query if everything else f"{query} WHERE {where}").fetchall()
    rows = [r for r in rows if is_under(r["location"], root) and os.path.isfile(r["location"])]
    total, done, errors = len(rows), 0, []
    progress(0, total, "")

    def finish(row, result: dict) -> None:
        nonlocal done
        done += 1
        name = os.path.basename(row["location"])
        if "error" in result:
            code = result.get("code", "decode")
            errors.append(file_problem(name, code, result["error"]))
            with open_db(db) as con:
                con.execute(
                    "UPDATE tracks SET analysis_error = ?, analyzed_size = ? WHERE id = ?",
                    (code, row["size"], row["id"]),
                )
        else:
            with open_db(db) as con:
                con.execute(
                    """UPDATE tracks SET bpm_an = :bpm, camelot_an = :key, energy_an = :energy,
                         analyzed_size = :size, analysis_error = NULL,
                         bpm = COALESCE(bpm_tag, :bpm),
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
