"""Finds ffmpeg, which decodes what libsndfile cannot (m4a, aac)."""

import os
import shutil


def find() -> str | None:
    """ffmpeg on the PATH, or where winget puts it: a server started before the install
    does not see the new PATH until it restarts."""
    found = shutil.which("ffmpeg")
    if found:
        return found
    local = os.environ.get("LOCALAPPDATA")
    if local:
        links = os.path.join(local, "Microsoft", "WinGet", "Links", "ffmpeg.exe")
        if os.path.isfile(links):
            return links
    return None
