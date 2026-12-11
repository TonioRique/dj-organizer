"""Key notation: reading what DJ software writes in tags, and converting to Camelot."""

import re

CLASSIC = {
    "1A": "Abm", "2A": "Ebm", "3A": "Bbm", "4A": "Fm", "5A": "Cm", "6A": "Gm",
    "7A": "Dm", "8A": "Am", "9A": "Em", "10A": "Bm", "11A": "F#m", "12A": "Dbm",
    "1B": "B", "2B": "F#", "3B": "Db", "4B": "Ab", "5B": "Eb", "6B": "Bb",
    "7B": "F", "8B": "C", "9B": "G", "10B": "D", "11B": "A", "12B": "E",
}  # fmt: skip

_ENHARMONIC = {
    "G#m": "Abm", "D#m": "Ebm", "A#m": "Bbm", "Gbm": "F#m", "C#m": "Dbm",
    "Gb": "F#", "C#": "Db", "G#": "Ab", "D#": "Eb", "A#": "Bb", "Cb": "B",
}  # fmt: skip
_CAMELOT = {name: key for key, name in CLASSIC.items()}


def normalize_key(text: str | None) -> str | None:
    """Camelot key for '8a', '08A', 'Am', 'A min', 'F♯ minor'... or None if it is not a key."""
    if not text:
        return None
    text = text.strip().replace("♯", "#").replace("♭", "b")
    match = re.fullmatch(r"0?(\d{1,2})\s*([ABab])", text)
    if match and 1 <= int(match[1]) <= 12:
        return f"{int(match[1])}{match[2].upper()}"
    name = re.sub(r"\s+", "", text)
    name = re.sub(r"(?i)(minor|min)$", "m", name)
    name = re.sub(r"(?i)(major|maj)$", "", name)
    name = name[:1].upper() + name[1:]
    return _CAMELOT.get(_ENHARMONIC.get(name, name))


def compatible_keys(key: str) -> list[str]:
    """Keys that mix with `key`: itself, its relative, and one step either way on the wheel."""
    number, mode = int(key[:-1]), key[-1]
    other = "B" if mode == "A" else "A"
    return [key, f"{number}{other}", f"{number % 12 + 1}{mode}", f"{(number - 2) % 12 + 1}{mode}"]
