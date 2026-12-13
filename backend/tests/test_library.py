import shutil
from concurrent.futures import ThreadPoolExecutor

import pytest

from dj_organizer import analysis, library
from dj_organizer.errors import UserError


def tracks(db):
    return {t["title"]: t for t in library.list_tracks(db)["tracks"]}


def test_scan_reads_tags_and_falls_back_to_the_file_name(db, music, add_track):
    add_track("in/a.flac", title="Tagged", artist="Ana", genre="techno", bpm="128", initialkey="Am")
    add_track("in/03 - No Tags.flac")
    (music / "in" / "cover.jpg").write_bytes(b"x")
    assert library.scan(db, str(music))["added"] == 2

    tagged = tracks(db)["Tagged"]
    assert (tagged["artist"], tagged["genre"], tagged["bpm"], tagged["key"]) == (
        "Ana", "Techno", 128, "8A",
    )  # fmt: skip
    assert tagged["path"] == "in/a.flac"
    assert tagged["inPlace"] is False
    assert tracks(db)["No Tags"]["bpm"] is None


def test_damaged_file_is_still_listed(db, music):
    (music / "broken.mp3").write_bytes(b"not audio")
    library.scan(db, str(music))
    assert "broken" in tracks(db)


def test_scan_keeps_what_the_user_set_even_if_the_file_moved(db, music, add_track):
    path = add_track("in/a.flac", title="One", genre="techno")
    library.scan(db, str(music))
    library.update_track(
        db,
        int(tracks(db)["One"]["id"]),
        {"energy": 8, "vibe": "dark", "role": "peak", "genre": "House"},
    )
    (music / "other").mkdir()
    shutil.move(path, music / "other" / "a.flac")
    assert library.scan(db, str(music))["moved"] == 1

    one = tracks(db)["One"]
    assert one["path"] == "other/a.flac"
    assert (one["energy"], one["vibe"], one["role"], one["genre"]) == (8, "dark", "peak", "House")


def test_deleted_files_leave_the_library(db, music, add_track):
    add_track("a.flac", title="One").unlink()
    add_track("b.flac", title="Two")
    library.scan(db, str(music))
    (music / "b.flac").unlink()
    assert library.scan(db, str(music))["removed"] == 1
    assert tracks(db) == {}


def test_only_the_current_folder_is_listed(db, music, add_track, tmp_path):
    add_track("a.flac", title="One")
    library.scan(db, str(music))
    (tmp_path / "empty").mkdir()
    library.scan(db, str(tmp_path / "empty"))
    assert tracks(db) == {}


def test_clearing_the_genre_goes_back_to_the_tag(db, music, add_track):
    add_track("a.flac", title="One", genre="techno")
    library.scan(db, str(music))
    track_id = int(tracks(db)["One"]["id"])
    library.update_track(db, track_id, {"genre": "House"})
    assert tracks(db)["One"]["genreManual"] is True
    library.update_track(db, track_id, {"genre": ""})
    assert (tracks(db)["One"]["genre"], tracks(db)["One"]["genreManual"]) == ("Techno", False)


@pytest.mark.parametrize(
    "changes", [{"energy": 11}, {"energy": True}, {"role": "dj"}, {"location": "x"}, {}]
)
def test_invalid_changes_are_refused(db, music, add_track, changes):
    add_track("a.flac", title="One")
    library.scan(db, str(music))
    with pytest.raises(UserError):
        library.update_track(db, int(tracks(db)["One"]["id"]), changes)


def test_scan_of_a_missing_folder(db, tmp_path):
    with pytest.raises(UserError, match="Folder not found"):
        library.scan(db, str(tmp_path / "nope"))


def test_analysis_fills_gaps_and_never_overrides_tags(db, music, add_track):
    add_track("tagged.flac", seconds=12, title="Tagged", bpm="100", initialkey="5A")
    add_track("bare.flac", seconds=12, title="Bare")
    add_track("short.flac", seconds=1, title="Short")
    library.scan(db, str(music))
    result = analysis.analyze_library(db, workers=2)

    assert (result["total"], result["analyzed"]) == (3, 2)
    assert result["errors"][0]["code"] == "too_short"
    assert "shorter than 5 seconds" in result["errors"][0]["message"]
    found = tracks(db)
    assert (found["Tagged"]["bpm"], found["Tagged"]["key"]) == (100, "5A")
    assert found["Tagged"]["energyEstimated"] is True
    assert found["Bare"]["bpm"] == pytest.approx(124, abs=1)

    library.scan(db, str(music))  # a new scan does not lose the analysis
    assert tracks(db)["Bare"]["bpm"] == found["Bare"]["bpm"]
    assert analysis.analyze_library(db, workers=1)["total"] == 0  # the short one failed: left alone


def test_a_failed_analysis_is_not_tried_again_until_something_changes(
    db, music, add_track, monkeypatch
):
    from dj_organizer import ffmpeg

    add_track("short.flac", seconds=1, title="Short")
    library.scan(db, str(music))
    monkeypatch.setattr(ffmpeg, "find", lambda: None)

    assert analysis.analyze_library(db, workers=1)["total"] == 1
    assert tracks(db)["Short"]["analysisError"] == "too_short"
    assert analysis.analyze_library(db, workers=1)["total"] == 0  # given up on this file

    add_track("short.flac", seconds=2, title="Short")  # the file changed: try again
    library.scan(db, str(music))
    assert tracks(db)["Short"]["analysisError"] is None
    assert analysis.analyze_library(db, workers=1)["total"] == 1


def test_tracks_that_only_lacked_ffmpeg_come_back_once_it_is_there(
    db, music, add_track, monkeypatch
):
    from dj_organizer import audio, ffmpeg

    add_track("song.flac", seconds=6, title="Song")
    library.scan(db, str(music))
    monkeypatch.setattr(ffmpeg, "find", lambda: None)
    # Threads instead of processes, so the fake decoder below is the one that runs.
    monkeypatch.setattr(analysis, "ProcessPoolExecutor", ThreadPoolExecutor)
    monkeypatch.setattr(
        audio, "load", lambda _path: (_ for _ in ()).throw(audio.NeedsFfmpeg("needs ffmpeg"))
    )
    result = analysis.analyze_library(db, workers=1)
    assert result["errors"][0]["code"] == "needs_ffmpeg"
    assert tracks(db)["Song"]["analysisError"] == "needs_ffmpeg"
    assert analysis.analyze_library(db, workers=1)["total"] == 0

    monkeypatch.setattr(ffmpeg, "find", lambda: "ffmpeg")
    assert tracks(db)["Song"]["analysisError"] is None
    assert analysis.analyze_library(db, workers=1)["total"] == 1


def test_a_crashed_analysis_is_tried_again(db, music, add_track):
    from dj_organizer.db import open_db

    add_track("song.flac", seconds=6, title="Song")
    library.scan(db, str(music))
    with open_db(db) as con:
        con.execute("UPDATE tracks SET analysis_error = 'crashed', analyzed_size = size")
    result = analysis.analyze_library(db, workers=1)
    assert result["total"] == 1 and result["errors"] == []
    assert tracks(db)["Song"]["analysisError"] is None


@pytest.mark.parametrize(
    ("title", "artist", "expected"),
    [
        (
            "Tom & Collins, JADED & CRCLE - Ibiza (320kbps)",
            "",
            ("Ibiza", "Tom & Collins, JADED & CRCLE"),
        ),
        ("LARRY LATENIGHT - ADDICTED", "", ("ADDICTED", "LARRY LATENIGHT")),
        ("Dreamer - Sax Version", "Sabo", ("Dreamer - Sax Version", "Sabo")),
        ("Low Orbit", "", ("Low Orbit", "")),
        (" - Untitled", "", (" - Untitled".strip(), "")),
    ],
)
def test_split_artist_takes_the_artist_from_the_title_only_when_it_is_missing(
    title, artist, expected
):
    assert library.split_artist(title, artist) == expected
