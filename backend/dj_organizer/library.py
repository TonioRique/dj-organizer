"""The music folder as a library: scanning it, listing it and editing tracks."""

import os
import re
from collections import Counter
from collections.abc import Callable
from pathlib import Path

from . import ffmpeg
from .db import get_setting, open_db, set_setting
from .errors import UserError
from .files import AUDIO_EXT, is_under, walk_files
from .genres import auto_genre, genre_folders, safe_folder
from .tags import read_tags

ROLES = ("warm-up", "build", "peak", "closer")
Progress = Callable[..., None]


def no_progress(*_args, **_kwargs) -> None:
    pass


def music_folder(db: Path) -> str:
    with open_db(db) as con:
        root = get_setting(con, "root")
    if not root:
        raise UserError("Scan a music folder first.", "scan_first")
    if not os.path.isdir(root):
        raise UserError(
            f"The music folder is not available: {root}", "folder_unavailable", folder=root
        )
    return root


def scan(db: Path, folder: str, progress: Progress = no_progress) -> dict:
    """Reads every audio file under `folder`.

    Scanning again is safe: what comes from the files is refreshed, what the user set by hand
    (energy, vibe, role, corrected genres) is kept, also when a file was moved meanwhile.
    """
    if not folder.strip():
        raise UserError("Type the path of your music folder.", "folder_required")
    root = os.path.abspath(folder.strip().strip('"'))
    if not os.path.isdir(root):
        raise UserError(f"Folder not found: {root}", "folder_not_found", folder=root)
    paths = sorted(walk_files(root, AUDIO_EXT))
    found = {os.path.normcase(path) for path in paths}
    stats = Counter(total=len(paths), added=0, updated=0, moved=0, removed=0)

    with open_db(db) as con:
        rows = con.execute("SELECT id, location, size FROM tracks").fetchall()
        known = {os.path.normcase(row["location"]): row["id"] for row in rows}
        missing = {
            (os.path.basename(os.path.normcase(row["location"])), row["size"]): row
            for row in rows
            if os.path.normcase(row["location"]) not in found
            and not os.path.exists(row["location"])
        }
        for done, path in enumerate(paths, 1):
            size = os.path.getsize(path)
            tags = read_tags(path)
            parts = os.path.relpath(path, root).split(os.sep)
            folder_name = parts[0] if len(parts) > 1 else None
            track_id = known.get(os.path.normcase(path))
            if track_id is not None:
                stats["updated"] += 1
            elif row := missing.pop((os.path.basename(os.path.normcase(path)), size), None):
                track_id = row["id"]
                con.execute("UPDATE tracks SET location = ? WHERE id = ?", (path, track_id))
                stats["moved"] += 1
            else:
                cursor = con.execute("INSERT INTO tracks (location) VALUES (?)", (path,))
                track_id = cursor.lastrowid
                stats["added"] += 1
            con.execute(
                """UPDATE tracks SET size = :size, title = :title, artist = :artist,
                     genre_tag = :tag, genre_folder = :folder,
                     genre = CASE WHEN genre_manual THEN genre ELSE :genre END,
                     bpm_tag = :bpm, camelot_tag = :key,
                     bpm = COALESCE(:bpm, bpm_an), camelot = COALESCE(:key, camelot_an),
                     duration = :duration WHERE id = :id""",
                {
                    "id": track_id,
                    "size": size,
                    "title": tags.title,
                    "artist": tags.artist,
                    "tag": tags.genre,
                    "folder": folder_name,
                    "genre": auto_genre(tags.genre, folder_name),
                    "bpm": tags.bpm,
                    "key": tags.camelot,
                    "duration": tags.duration,
                },
            )
            progress(done, len(paths), os.path.basename(path))
        for row in missing.values():
            if is_under(row["location"], root):
                con.execute("DELETE FROM tracks WHERE id = ?", (row["id"],))
                stats["removed"] += 1
        set_setting(con, "root", root)
    return dict(stats)


def _analysis_error(row, has_ffmpeg: bool) -> str | None:
    """Why this file could not be analyzed, while that still holds."""
    code = row["analysis_error"]
    if code is None or row["analyzed_size"] != row["size"]:
        return None
    return None if code == "needs_ffmpeg" and has_ffmpeg else code


_BITRATE = re.compile(r"\s*[(\[]\s*\d+\s*kbps\s*[)\]]", re.IGNORECASE)


def split_artist(title: str, artist: str) -> tuple[str, str]:
    """Title and artist to show. A file with no artist often carries it in its name or title,
    as "Artist - Title": it is taken from there. A bitrate note such as "(320kbps)" goes."""
    title = _BITRATE.sub("", title).strip() or title
    if artist or " - " not in title:
        return title, artist
    name, rest = (part.strip() for part in title.split(" - ", 1))
    return (rest, name) if name and rest else (title, artist)


def _wire(row, root: str, folder: str, has_ffmpeg: bool = False) -> dict:
    """A track the way the interface receives it."""
    path = os.path.relpath(row["location"], root).replace(os.sep, "/")
    energy = row["energy"] if row["energy"] is not None else row["energy_an"]
    title, artist = split_artist(row["title"] or os.path.basename(path), row["artist"] or "")
    return {
        "id": str(row["id"]),
        "title": title,
        "artist": artist,
        "bpm": row["bpm"],
        "bpmDetected": row["bpm_an"],
        "key": row["camelot"],
        "keyDetected": row["camelot_an"],
        "energy": energy,
        "energyEstimated": row["energy"] is None and energy is not None,
        "genre": row["genre"],
        "genreManual": bool(row["genre_manual"]),
        "vibe": row["vibe"] or "",
        "role": row["role"] if row["role"] in ROLES else None,
        "path": path,
        "sizeBytes": row["size"],
        "duration": row["duration"],
        "analysisError": _analysis_error(row, has_ffmpeg),
        "inPlace": path.lower().startswith(f"{folder.lower()}/"),
    }


def list_tracks(db: Path) -> dict:
    with open_db(db) as con:
        root = get_setting(con, "root", "")
        rows = con.execute("SELECT * FROM tracks ORDER BY genre, title").fetchall()
    if not root:
        return {"root": "", "tracks": []}
    folder_for = genre_folders(root)
    has_ffmpeg = ffmpeg.find() is not None
    return {
        "root": root,
        "tracks": [
            _wire(row, root, folder_for(row["genre"]), has_ffmpeg)
            for row in rows
            if is_under(row["location"], root)
        ],
    }


def track_file(db: Path, track_id: int) -> str:
    """The file of a track, as long as it is in the music folder and still there."""
    root = music_folder(db)
    with open_db(db) as con:
        row = con.execute("SELECT location FROM tracks WHERE id = ?", (track_id,)).fetchone()
    if row is None or not is_under(row["location"], root) or not os.path.isfile(row["location"]):
        raise UserError(f"Track {track_id} is not in the library.", "track_missing")
    return row["location"]


def update_track(db: Path, track_id: int, changes: dict) -> None:
    """Sets energy, vibe, role or genre. An empty value clears it (genre goes back to automatic)."""
    unknown = set(changes) - {"energy", "vibe", "role", "genre"}
    if unknown or not changes:
        fields = ", ".join(sorted(unknown))
        raise UserError(
            f"Cannot change: {fields or 'nothing given'}", "cannot_change", fields=fields
        )
    sets: dict[str, object] = {}
    with open_db(db) as con:
        row = con.execute("SELECT * FROM tracks WHERE id = ?", (track_id,)).fetchone()
        if row is None:
            raise UserError(f"Track {track_id} is not in the library.", "track_missing")
        if "energy" in changes:
            energy = changes["energy"]
            if energy is not None and (type(energy) is not int or not 1 <= energy <= 10):
                raise UserError("Energy goes from 1 to 10.", "energy_range")
            sets["energy"] = energy
        if "role" in changes:
            role = changes["role"] or None
            if role is not None and role not in ROLES:
                raise UserError(f"Role must be one of: {', '.join(ROLES)}", "role_invalid")
            sets["role"] = role
        if "vibe" in changes:
            sets["vibe"] = str(changes["vibe"] or "").strip() or None
        if "genre" in changes:
            genre = str(changes["genre"] or "").strip()
            automatic = auto_genre(row["genre_tag"], row["genre_folder"])
            sets["genre"] = safe_folder(genre) if genre else automatic
            sets["genre_manual"] = int(bool(genre))
        columns = ", ".join(f"{name} = ?" for name in sets)  # names come from this function only
        con.execute(f"UPDATE tracks SET {columns} WHERE id = ?", (*sets.values(), track_id))
