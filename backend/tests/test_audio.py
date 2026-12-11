import pytest
from conftest import synth

from dj_organizer import audio

A_MINOR = (220.0, 261.63, 329.63)
C_MAJOR = (261.63, 329.63, 392.0)


@pytest.mark.parametrize("bpm", [90, 124, 128])
def test_detects_the_tempo_of_a_steady_kick(bpm):
    assert audio.detect_bpm(synth(30, bpm)) == pytest.approx(bpm, abs=0.5)


@pytest.mark.parametrize(("notes", "key"), [(A_MINOR, "8A"), (C_MAJOR, "8B")])
def test_detects_the_key_of_a_chord(notes, key):
    assert audio.detect_key(synth(15, notes=notes)) == key


def test_silence_has_no_tempo_or_key():
    silence = synth(10) * 0
    assert audio.detect_bpm(silence) is None
    assert audio.detect_key(silence) is None


def test_energy_stays_between_1_and_10_and_grows_with_loudness():
    assert audio.energy_score(loudness=-60, brightness=0, attack=0, tempo=60) == 1
    assert audio.energy_score(loudness=0, brightness=9000, attack=9, tempo=200) == 10
    track = synth(10)
    assert audio.estimate_energy(track * 0.1, 124) < audio.estimate_energy(track, 124)


def test_a_file_that_cannot_be_read_reports_the_problem(tmp_path):
    path = tmp_path / "broken.mp3"
    path.write_bytes(b"not audio")
    assert "error" in audio.analyze(str(path))
