"""Opens the system's folder picker for the interface, since a web page cannot see real paths.

The dialog runs in a process of its own: Tk wants the main thread, and the server has none
to spare. Only one dialog at a time.
"""

import os
import subprocess
import sys
import threading

from .errors import UserError

_SCRIPT = """
import sys, tkinter
from tkinter import filedialog
root = tkinter.Tk()
root.withdraw()
root.attributes("-topmost", True)
folder = filedialog.askdirectory(
    parent=root, initialdir=sys.argv[1] or None, title=sys.argv[2], mustexist=True
)
sys.stdout.write(folder or "")
"""

_open = threading.Lock()


def pick_folder(initial: str = "", title: str = "") -> str | None:
    """The folder the user chose, or None when they cancelled."""
    if not _open.acquire(blocking=False):
        raise UserError("The folder picker is already open.", "picker_open")
    try:
        start = initial if initial and os.path.isdir(initial) else ""
        done = subprocess.run(
            [sys.executable, "-I", "-c", _SCRIPT, start, title or "Music folder"],
            capture_output=True,
            env={**os.environ, "PYTHONIOENCODING": "utf-8"},
            check=False,
        )
    finally:
        _open.release()
    if done.returncode != 0:
        raise UserError("The folder picker could not open.", "picker_failed")
    folder = done.stdout.decode("utf-8").strip()
    return os.path.normpath(folder) if folder else None
