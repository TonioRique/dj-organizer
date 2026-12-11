"""Copies the library to a USB drive: only what is new or changed, and nothing is ever deleted."""

import os
import shutil
from pathlib import Path

from . import drives
from .db import get_setting, open_db, set_setting
from .errors import UserError, file_problem, os_problem
from .files import AUDIO_EXT, SIDECAR_EXT, copy_file, is_under, walk_files
from .library import Progress, music_folder, no_progress

EXPORTED = AUDIO_EXT | set(SIDECAR_EXT)
FAT32_MAX = 4 * 1024**3 - 1


def _same_file(source: os.stat_result, target: os.stat_result) -> bool:
    if source.st_size != target.st_size:
        return False
    # FAT32 stores local time in 2 second steps, so a copy can also be an hour off after a
    # daylight saving change.
    difference = abs(source.st_mtime - target.st_mtime)
    return difference <= 2 or abs(difference - 3600) <= 2


def _existing_parent(path: str) -> str:
    while not os.path.isdir(path):
        parent = os.path.dirname(path)
        if parent == path:
            raise UserError(
                f"{path} is not available. Is the drive still connected?",
                "drive_unavailable",
                path=path,
            )
        path = parent
    return path


def plan_export(root: str, dest: str) -> dict:
    """Compares the music folder with its copy at `dest`. Touches nothing."""
    root, dest = os.path.abspath(root), os.path.abspath(dest)
    if not os.path.isdir(root):
        raise UserError(
            f"The music folder is not available: {root}", "folder_unavailable", folder=root
        )
    same_folder = os.path.normcase(root) == os.path.normcase(dest)
    if same_folder or is_under(dest, root) or is_under(root, dest):
        raise UserError(
            "The copy cannot be inside the music folder, nor the other way around.",
            "copy_inside",
        )
    free = shutil.disk_usage(_existing_parent(dest)).free
    fat32 = drives.file_system(dest).upper() == "FAT32"

    copy, too_big, known = [], [], set()
    same = needed = largest_replaced = 0
    for src in walk_files(root, EXPORTED):
        relative = os.path.relpath(src, root)
        known.add(os.path.normcase(relative))
        source = os.stat(src)
        if fat32 and source.st_size > FAT32_MAX:
            too_big.append(relative)
            continue
        try:
            target = os.stat(os.path.join(dest, relative))
        except FileNotFoundError:
            copy.append({"path": relative, "size": source.st_size, "status": "new"})
            needed += source.st_size
            continue
        if _same_file(source, target):
            same += 1
        else:
            copy.append({"path": relative, "size": source.st_size, "status": "changed"})
            needed += source.st_size - target.st_size
            largest_replaced = max(largest_replaced, target.st_size)
    extra = 0
    if os.path.isdir(dest):
        extra = sum(
            os.path.normcase(os.path.relpath(path, dest)) not in known
            for path in walk_files(dest, AUDIO_EXT)
        )
    # The old copy stays until the new one is complete, so replacing needs room for both.
    needed = max(0, needed) + largest_replaced
    return {
        "dest": dest,
        "copy": sorted(copy, key=lambda item: item["path"].lower()),
        "same": same,
        "bytes": sum(item["size"] for item in copy),
        "needed": needed,
        "free": free,
        "fits": needed <= free,
        "tooBig": too_big,
        "extra": extra,
    }


def apply_export(root: str, dest: str, progress: Progress = no_progress) -> dict:
    plan = plan_export(root, dest)
    if not plan["fits"]:
        raise UserError("There is not enough free space on the drive.", "no_space")
    copied = copied_bytes = 0
    errors = [
        file_problem(path, "too_big_fat32", "larger than 4 GB, the limit of FAT32")
        for path in plan["tooBig"]
    ]
    progress(0, len(plan["copy"]), "")
    for done, item in enumerate(plan["copy"], 1):
        try:
            copy_file(os.path.join(root, item["path"]), os.path.join(plan["dest"], item["path"]))
            copied += 1
            copied_bytes += item["size"]
        except OSError as error:
            if not os.path.isdir(os.path.splitdrive(plan["dest"])[0] + os.sep):
                raise UserError(
                    f"The drive was disconnected after {copied} files. Those are complete; "
                    "connect it and export again to copy the rest.",
                    "drive_disconnected",
                    copied=copied,
                ) from error
            errors.append(os_problem(item["path"], error))
        progress(done, len(plan["copy"]), item["path"])
    return {"copied": copied, "bytes": copied_bytes, "errors": errors, "dest": plan["dest"]}


def available_drives(db: Path) -> list[dict]:
    """Connected drives with the folder to export to. The one used last time comes first.

    A drive is recognized by its serial number, because its letter can change.
    """
    root = music_folder(db)
    with open_db(db) as con:
        last, folder = get_setting(con, "usb_serial"), get_setting(con, "usb_sub")
    found = []
    for drive in drives.list_drives(exclude=root):
        used = drive["serial"] == last
        name = folder if used and folder else os.path.basename(root) or "Music"
        dest = os.path.normpath(os.path.join(drive["root"], name))
        found.append({**drive, "dest": dest, "lastUsed": used})
    return sorted(found, key=lambda drive: not drive["lastUsed"])


def find_drive(db: Path, serial: str) -> dict:
    for drive in available_drives(db):
        if drive["serial"] == serial:
            return drive
    raise UserError("That drive is no longer connected.", "drive_gone")


def remember_drive(db: Path, dest: str) -> None:
    letter = os.path.splitdrive(os.path.abspath(dest))[0].upper()
    for drive in drives.list_drives():
        if drive["root"][:2] == letter:
            with open_db(db) as con:
                set_setting(con, "usb_serial", drive["serial"])
                set_setting(con, "usb_sub", os.path.relpath(os.path.abspath(dest), drive["root"]))
            return
