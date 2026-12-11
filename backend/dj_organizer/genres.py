"""Turns messy genre tags into consistent folder names."""

import os
import re
from collections.abc import Callable

NO_GENRE = "Unknown Genre"

# Genre tag (lower case) -> folder name.
ALIASES = {
    "melodic house & techno": "Melodic House & Techno",
    "melodic house and techno": "Melodic House & Techno",
    "melodic techno": "Melodic House & Techno",
    "melodic house": "Melodic House & Techno",
    "afro house": "Afro House",
    "afro-house": "Afro House",
    "afrohouse": "Afro House",
    "tech house": "Tech House",
    "deep house": "Deep House",
    "bass house": "Bass House",
    "progressive house": "Progressive House",
    "organic house": "Organic House",
    "minimal techno": "Minimal Techno",
    "minimal": "Minimal Techno",
    "deep tech": "Minimal Techno",
    "hard techno": "Hard Techno",
    "peak time techno": "Techno",
    "techno": "Techno",
    "jackin house": "House",
    "house": "House",
    "psy-trance": "Psytrance",
    "psytrance": "Psytrance",
    "psy trance": "Psytrance",
    "trance": "Trance",
    "drum & bass": "Drum & Bass",
    "drum and bass": "Drum & Bass",
    "dnb": "Drum & Bass",
    "electro": "Electro",
    "nu disco": "Nu Disco",
    "disco": "Nu Disco",
    "funk": "Funk",
    "rap": "Hip Hop & Rap",
    "hip hop": "Hip Hop & Rap",
    "hip-hop": "Hip Hop & Rap",
    "trap": "Hip Hop & Rap",
    "r&b": "R&B",
    "mpb": "MPB",
    "pop": "Pop",
    "brit pop": "Pop",
    "britpop": "Pop",
    "latin": "Latin",
    "urbano latino": "Latin",
    "reggaeton": "Latin",
    "lounge": "Lounge",
    "easy listening": "Lounge",
    "downtempo": "Downtempo",
}
# Too broad to be useful: only used when the tag says nothing better.
GENERIC = {
    "dance", "electronic", "electronica", "electronic dance", "edm", "worldwide", "african", "club",
}  # fmt: skip
MEANINGLESS = {"music", "other", "unknown", "genre", "misc", "unknown genre"}
# Folders where files wait to be sorted; their name says nothing about the genre.
INBOX_FOLDERS = {
    "unsorted", "downloads", "download", "new", "inbox", "incoming", "music", "tracks", "misc",
}  # fmt: skip


def normalize_genre(raw: str | None) -> str:
    """The folder name for a genre tag, or NO_GENRE when the tag says nothing."""
    if not raw or not raw.strip():
        return NO_GENRE
    low = raw.lower()
    tokens = [re.sub(r"\(.*$", "", part).strip(" ()-.") for part in re.split(r"[/,;|]", low)]
    tokens = [token for token in tokens if token and token not in MEANINGLESS]
    # 1. a part that is exactly a known genre
    for token in tokens:
        if token in ALIASES:
            return ALIASES[token]
    # 2. a known genre inside the text, most specific first
    for alias in sorted(ALIASES, key=len, reverse=True):
        if re.search(rf"(?<![a-z]){re.escape(alias)}(?![a-z])", low):
            return ALIASES[alias]
    # 3. an unknown but plausible genre is kept as it is
    for token in tokens:
        if token not in GENERIC and len(token) <= 30:
            return token.title()
    return "Electronic" if any(token in GENERIC for token in tokens) else NO_GENRE


def auto_genre(tag: str | None, folder: str | None) -> str:
    """Genre from the file's tag; with no usable tag, from the folder the file is already in."""
    genre = normalize_genre(tag)
    if genre == NO_GENRE and folder and folder.lower() not in INBOX_FOLDERS:
        genre = normalize_genre(folder)
    return genre


def safe_folder(name: str | None) -> str:
    """`name` without the characters Windows does not allow in folder names."""
    name = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "-", name or "").strip().rstrip(". ")
    return name or NO_GENRE


def folder_key(name: str) -> str:
    """Folders with the same key are the same genre: 'Afro-House' and 'Afro House'."""
    return re.sub(r"[\W_]+", "", name.lower())


def genre_folders(root: str) -> Callable[[str | None], str]:
    """Maps a genre to its folder, reusing one that exists: 'Afro-House' serves 'Afro House'."""
    exact: dict[str, str] = {}
    similar: dict[str, str] = {}
    if os.path.isdir(root):
        for name in sorted(os.listdir(root)):
            if os.path.isdir(os.path.join(root, name)):
                exact[name.lower()] = name
                similar.setdefault(folder_key(name), name)

    def folder_for(genre: str | None) -> str:
        name = safe_folder(genre)
        return exact.get(name.lower()) or similar.get(folder_key(name), name)

    return folder_for
