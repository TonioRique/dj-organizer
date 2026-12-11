"""File operations that never overwrite anything and never leave half a file behind."""

import errno
import os
import shutil
from collections.abc import Iterator

AUDIO_EXT = {".mp3", ".flac", ".wav", ".aiff", ".aif", ".m4a", ".ogg", ".opus"}
SIDECAR_EXT = (".lrc",)  # files that travel with the track of the same name
SKIP_DIRS = {"system volume information", "$recycle.bin"}


def is_under(path: str, root: str) -> bool:
    return os.path.normcase(path).startswith(os.path.normcase(os.path.join(root, "")))


def walk_files(root: str, extensions: set[str]) -> Iterator[str]:
    """Files under `root` with one of `extensions`, skipping hidden and system folders."""
    for folder, subfolders, names in os.walk(root):
        subfolders[:] = [
            d for d in subfolders if not d.startswith(".") and d.lower() not in SKIP_DIRS
        ]
        for name in names:
            if not name.startswith(".") and os.path.splitext(name)[1].lower() in extensions:
                yield os.path.normpath(os.path.join(folder, name))


def copy_file(src: str, dst: str) -> None:
    """Copies through a .part file, so an interrupted copy never has the final name."""
    part = dst + ".part"
    try:
        os.makedirs(os.path.dirname(dst), exist_ok=True)
        with open(src, "rb") as source, open(part, "wb") as target:
            shutil.copyfileobj(source, target, 1024 * 1024)
            target.flush()
            os.fsync(target.fileno())  # USB drives get pulled out: make sure it is on disk
        shutil.copystat(src, part)
        os.replace(part, dst)
    except OSError:
        if os.path.exists(part):
            os.remove(part)
        raise


def move_file(src: str, dst: str) -> None:
    """Moves a file, refusing to overwrite.

    shutil.move is avoided on purpose: when a file is open in another program it falls back to
    copying and then fails to delete the original, which leaves the track duplicated.
    """
    if os.path.exists(dst):
        raise FileExistsError(errno.EEXIST, "a file with this name is already there", dst)
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    try:
        os.rename(src, dst)
    except OSError as error:
        if error.errno != errno.EXDEV:
            raise
        copy_file(src, dst)  # another drive
        try:
            os.remove(src)
        except OSError:
            os.remove(dst)
            raise


def remove_empty_folders(folder: str, stop: str) -> None:
    """Deletes `folder` if it is empty, then its parents, up to `stop` (which is kept)."""
    while is_under(folder, stop):
        try:
            os.rmdir(folder)
        except OSError:
            return
        folder = os.path.dirname(folder)
