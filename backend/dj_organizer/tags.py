"""Reading and writing the tags inside audio files (ID3, MP4 and Vorbis comments)."""

import os
import re
from dataclasses import dataclass

import mutagen
from mutagen.id3 import ID3, TBPM, TKEY
from mutagen.mp4 import MP4, MP4FreeForm

from .camelot import normalize_key

MP4_KEY = "----:com.apple.iTunes:initialkey"
NAMES = {
    "title": ("TIT2", "title", "©nam"),
    "artist": ("TPE1", "artist", "©ART"),
    "genre": ("TCON", "genre", "©gen"),
    "bpm": ("TBPM", "bpm", "tmpo"),
    "key": ("TKEY", "initialkey", "key", MP4_KEY),
}


@dataclass
class Tags:
    title: str
    artist: str | None = None
    genre: str | None = None
    bpm: float | None = None
    camelot: str | None = None
    duration: float | None = None


def _text(value) -> str | None:
    if hasattr(value, "genres"):  # ID3 resolves numeric genres such as "(17)"
        value = "/".join(value.genres)
    elif hasattr(value, "text"):
        value = value.text
    if isinstance(value, list):
        value = value[0] if value else None
    if isinstance(value, bytes):
        value = value.decode("utf-8", "ignore")
    return (str(value).strip() or None) if value is not None else None


def _get(tags, field: str) -> str | None:
    for name in NAMES[field]:
        try:
            if name in tags and (text := _text(tags[name])):
                return text
        except (KeyError, ValueError):  # some formats reject names that belong to another
            continue
    return None


def _bpm(text: str | None) -> float | None:
    try:
        return round(float((text or "").replace(",", ".")), 2) or None
    except ValueError:
        return None


def read_tags(path: str) -> Tags:
    """Never fails: a file that cannot be read is listed by its name."""
    stem = os.path.splitext(os.path.basename(path))[0]
    result = Tags(title=re.sub(r"^\d+\s*[-.]\s*", "", stem) or stem)
    try:
        audio = mutagen.File(path)
    except Exception:  # mutagen raises many different errors on damaged files
        return result
    if audio is None:
        return result
    result.duration = getattr(audio.info, "length", None)
    if audio.tags is not None:
        result.title = _get(audio.tags, "title") or result.title
        result.artist = _get(audio.tags, "artist")
        result.genre = _get(audio.tags, "genre")
        result.bpm = _bpm(_get(audio.tags, "bpm"))
        result.camelot = normalize_key(_get(audio.tags, "key"))
    return result


def bpm_text(bpm: float) -> str:
    return str(int(bpm)) if float(bpm).is_integer() else f"{bpm:.1f}"


def write_tags(path: str, bpm: float | None = None, key: str | None = None) -> None:
    """Writes the given values and leaves every other tag alone."""
    audio = _open(path)
    if audio.tags is None:
        audio.add_tags()
    tags = audio.tags
    if isinstance(tags, ID3):
        if bpm is not None:
            tags.setall("TBPM", [TBPM(encoding=3, text=[bpm_text(bpm)])])
        if key is not None:
            tags.setall("TKEY", [TKEY(encoding=3, text=[key])])
    elif isinstance(audio, MP4):
        if bpm is not None:
            tags["tmpo"] = [round(bpm)]  # MP4 only stores whole numbers
        if key is not None:
            tags[MP4_KEY] = [MP4FreeForm(key.encode())]
    else:
        if bpm is not None:
            tags["BPM"] = [bpm_text(bpm)]
        if key is not None:
            tags["INITIALKEY"] = [key]
    _save(audio)


def remove_tags(path: str, bpm: bool = False, key: bool = False) -> None:
    audio = _open(path)
    if audio.tags is None:
        return
    names = [
        *(["TBPM", "BPM", "tmpo"] if bpm else []),
        *(["TKEY", "INITIALKEY", MP4_KEY] if key else []),
    ]
    for name in names:
        if isinstance(audio.tags, ID3):
            audio.tags.delall(name)
        else:
            try:
                if name in audio.tags:
                    del audio.tags[name]
            except (KeyError, ValueError):
                continue
    _save(audio)


def _open(path: str):
    audio = mutagen.File(path)
    if audio is None:
        raise ValueError("format not recognized")
    return audio


def _save(audio) -> None:
    if isinstance(audio.tags, ID3):
        version = audio.tags.version[1]
        audio.save(v2_version=version if version in (3, 4) else 3)
    else:
        audio.save()
