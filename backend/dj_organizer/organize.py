"""Moves tracks into one folder per genre: plan, apply, undo."""

import hashlib
import json
import os
from pathlib import Path

from . import undolog
from .db import open_db
from .errors import ConflictError, UserError, file_problem, os_problem
from .files import SIDECAR_EXT, is_under, move_file, remove_empty_folders
from .genres import NO_GENRE, genre_folders
from .library import Progress, music_folder, no_progress


def _free_name(path: str, taken: set[str]) -> str:
    stem, extension = os.path.splitext(path)
    candidate, number = path, 2
    while os.path.exists(candidate) or os.path.normcase(candidate) in taken:
        candidate = f"{stem} ({number}){extension}"
        number += 1
    return candidate


def _is_loose(path: str, root: str, genre: str | None) -> bool:
    """Right in the music folder, not in any subfolder, and with a genre to go to."""
    folder = os.path.normcase(os.path.normpath(os.path.dirname(path)))
    return folder == os.path.normcase(os.path.normpath(root)) and (genre or NO_GENRE) != NO_GENRE


def plan_organize(db: Path, loose_only: bool = False) -> dict:
    """What would move where. `planId` identifies this exact plan. Touches nothing.
    `loose_only` keeps to the files lying in the music folder itself."""
    root = music_folder(db)
    folder_for = genre_folders(root)
    moves, taken = [], set()
    with open_db(db) as con:
        rows = con.execute("SELECT id, location, genre FROM tracks ORDER BY genre, location")
        for row in rows:
            src = row["location"]
            if not is_under(src, root) or not os.path.isfile(src):
                continue
            if loose_only and not _is_loose(src, root, row["genre"]):
                continue
            folder = os.path.join(root, folder_for(row["genre"]))
            if is_under(src, folder):  # already there, also when in a subfolder
                continue
            dst = _free_name(os.path.join(folder, os.path.basename(src)), taken)
            taken.add(os.path.normcase(dst))
            moves.append({"id": row["id"], "src": src, "dst": dst})
    digest = hashlib.sha256(json.dumps([root, loose_only, moves]).encode()).hexdigest()[:16]
    return {"planId": digest, "root": root, "moves": moves}


def apply_organize(
    db: Path, plan_id: str, progress: Progress = no_progress, loose_only: bool = False
) -> dict:
    """Carries out the plan that was previewed, and only that one."""
    plan = plan_organize(db, loose_only)
    if plan["planId"] != plan_id:
        raise ConflictError(
            "The library changed since this preview. Check the new one first.", "plan_changed"
        )
    moved, errors, done_moves = 0, [], []
    with undolog.UndoLog(db, "organize") as log:
        for done, move in enumerate(plan["moves"], 1):
            src, dst = move["src"], move["dst"]
            new_folder = not os.path.isdir(os.path.dirname(dst))
            log.add({**move, "new_folder": new_folder})
            try:
                move_file(src, dst)
            except OSError as error:
                errors.append(os_problem(os.path.basename(src), error))
                if new_folder:
                    remove_empty_folders(os.path.dirname(dst), plan["root"])
                continue
            with open_db(db) as con:
                con.execute("UPDATE tracks SET location = ? WHERE id = ?", (dst, move["id"]))
            moved += 1
            folder = os.path.relpath(os.path.dirname(dst), plan["root"]).replace(os.sep, "/")
            done_moves.append({"file": os.path.basename(src), "folder": folder})
            for extension in SIDECAR_EXT:
                side_src = os.path.splitext(src)[0] + extension
                side_dst = os.path.splitext(dst)[0] + extension
                if os.path.exists(side_src) and not os.path.exists(side_dst):
                    log.add({"id": None, "src": side_src, "dst": side_dst, "new_folder": False})
                    try:
                        move_file(side_src, side_dst)
                    except OSError as error:
                        errors.append(os_problem(os.path.basename(side_src), error))
            remove_empty_folders(os.path.dirname(src), plan["root"])
            progress(done, len(plan["moves"]), os.path.basename(src))
    return {"moved": moved, "errors": errors, "moves": done_moves}


def organize_loose(db: Path, progress: Progress = no_progress) -> dict:
    """Moves the files lying in the music folder itself into their genre folders, at once.
    The same undo as organizing puts them back."""
    plan = plan_organize(db, loose_only=True)
    return apply_organize(db, plan["planId"], progress, loose_only=True)


def undoable_moves(db: Path) -> int:
    """How many tracks the next undo would put back."""
    path = undolog.latest(db, "organize")
    if path is None:
        return 0
    return sum(
        entry["id"] is not None and os.path.exists(entry["dst"]) for entry in undolog.read(path)
    )


def undo_organize(db: Path, progress: Progress = no_progress) -> dict:
    path = undolog.latest(db, "organize")
    if path is None:
        raise UserError("There is nothing to undo.", "nothing_to_undo")
    entries = undolog.read(path)
    restored, errors, failed = 0, [], []
    for done, entry in enumerate(reversed(entries), 1):
        src, dst = entry["src"], entry["dst"]
        if os.path.exists(src) and not os.path.exists(dst):
            continue  # this move never happened, or was already undone
        try:
            if not os.path.exists(dst):
                name = os.path.basename(dst)
                errors.append(file_problem(name, "gone", "no longer where it was moved to"))
                failed.insert(0, entry)
                continue
            move_file(dst, src)
        except OSError as error:
            errors.append(os_problem(os.path.basename(dst), error))
            failed.insert(0, entry)
            continue
        if entry["id"] is not None:
            with open_db(db) as con:
                con.execute("UPDATE tracks SET location = ? WHERE id = ?", (src, entry["id"]))
            restored += 1
        progress(done, len(entries), os.path.basename(src))
    for folder in {os.path.dirname(entry["dst"]) for entry in entries if entry["new_folder"]}:
        try:
            os.rmdir(folder)  # only folders that organizing created, and only if empty
        except OSError:
            pass
    undolog.close(path, failed)
    return {"restored": restored, "errors": errors}
