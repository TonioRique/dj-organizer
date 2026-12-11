from pathlib import Path

import mutagen
import numpy as np
import pytest
import soundfile

from dj_organizer import db as database

SR = 22050


def synth(seconds: float, bpm: float = 124.0, notes: tuple[float, ...] = (220.0,)) -> np.ndarray:
    """A kick drum on every beat over a sustained chord."""
    time = np.arange(int(seconds * SR)) / SR
    chord = sum(np.sin(2 * np.pi * note * time) for note in notes) / len(notes) * 0.2
    since_beat = time % (60.0 / bpm)
    kick = np.sin(2 * np.pi * 55 * since_beat) * np.exp(-since_beat * 30)
    return (chord + kick * 0.7).astype(np.float32)


@pytest.fixture
def db(tmp_path: Path) -> Path:
    path = tmp_path / "home" / "library.db"
    database.init(path)
    return path


@pytest.fixture
def music(tmp_path: Path) -> Path:
    folder = tmp_path / "music"
    folder.mkdir()
    return folder


@pytest.fixture
def add_track(music: Path):
    """Writes a short, real FLAC with the given tags."""

    def add(relative: str, seconds: float = 0.2, **tags) -> Path:
        path = music / relative
        path.parent.mkdir(parents=True, exist_ok=True)
        soundfile.write(path, synth(seconds), SR, format="FLAC")
        if tags:
            audio = mutagen.File(path)
            for name, value in tags.items():
                audio[name] = str(value)
            audio.save()
        return path

    return add


def tree(folder: Path) -> set[str]:
    return {p.relative_to(folder).as_posix() for p in folder.rglob("*") if p.is_file()}
