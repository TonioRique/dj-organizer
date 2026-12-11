import pytest

from dj_organizer.camelot import CLASSIC, compatible_keys, normalize_key
from dj_organizer.genres import NO_GENRE, auto_genre, genre_folders, normalize_genre, safe_folder


@pytest.mark.parametrize(
    ("text", "key"),
    [
        ("8A", "8A"), ("08a", "8A"), ("Am", "8A"), ("A minor", "8A"), ("F♯ min", "11A"),
        ("G#m", "1A"), ("C", "8B"), ("Db maj", "3B"), ("A#", "6B"),
        ("13A", None), ("H", None), ("", None), (None, None),
    ],
)  # fmt: skip
def test_normalize_key(text, key):
    assert normalize_key(text) == key


def test_every_classic_name_reads_back():
    assert all(normalize_key(name) == key for key, name in CLASSIC.items())


def test_compatible_keys_wrap_around():
    assert set(compatible_keys("12B")) == {"12B", "12A", "1B", "11B"}
    assert set(compatible_keys("1A")) == {"1A", "1B", "2A", "12A"}


@pytest.mark.parametrize(
    ("tag", "genre"),
    [
        ("Techno (Peak Time / Driving)", "Techno"),
        ("Electronic/Tech House", "Tech House"),
        ("Melodic House & Techno", "Melodic House & Techno"),
        ("hip-hop", "Hip Hop & Rap"),
        ("Dance", "Electronic"),
        ("samba", "Samba"),
        ("Other", NO_GENRE),
        (None, NO_GENRE),
    ],
)
def test_normalize_genre(tag, genre):
    assert normalize_genre(tag) == genre


def test_folder_name_is_used_only_when_the_tag_says_nothing():
    assert auto_genre(None, "Techno") == "Techno"
    assert auto_genre("House", "Techno") == "House"
    assert auto_genre(None, "Unsorted") == NO_GENRE


def test_safe_folder():
    assert safe_folder("Drum/Bass: 2?") == "Drum-Bass- 2-"
    assert safe_folder("..") == NO_GENRE


def test_existing_folder_with_another_spelling_is_reused(tmp_path):
    (tmp_path / "Afro-House").mkdir()
    (tmp_path / "House Party 2019").mkdir()
    folder_for = genre_folders(str(tmp_path))
    assert folder_for("Afro House") == "Afro-House"
    assert folder_for("House") == "House"
