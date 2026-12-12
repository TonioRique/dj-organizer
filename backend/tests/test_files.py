"""Everything that moves, copies or writes files."""

import os

import pytest
from conftest import tree

from dj_organizer import drives, export, files, library, organize, tagwriter
from dj_organizer.errors import ConflictError, UserError
from dj_organizer.tags import read_tags


@pytest.fixture
def messy(db, music, add_track):
    add_track("Unsorted/one.flac", title="One", genre="Techno")
    (music / "Unsorted" / "one.lrc").write_text("lyrics")
    add_track("Unsorted/two.flac", title="Two", genre="Afro House")
    add_track("Afro-House/two.flac", title="Other two", genre="Afro House")
    add_track("Techno/2024/three.flac", title="Three", genre="Techno")
    library.scan(db, str(music))
    return music


def apply(db):
    return organize.apply_organize(db, organize.plan_organize(db)["planId"])


# Organize


def test_organize_moves_into_genre_folders_without_overwriting(db, messy):
    result = apply(db)
    assert (result["moved"], result["errors"]) == (2, [])
    assert sorted(m["folder"] for m in result["moves"]) == ["Afro-House", "Techno"]
    assert tree(messy) == {
        "Techno/one.flac",
        "Techno/one.lrc",
        "Techno/2024/three.flac",
        "Afro-House/two.flac",
        "Afro-House/two (2).flac",
    }
    assert not (messy / "Unsorted").exists()
    assert all(t["inPlace"] for t in library.list_tracks(db)["tracks"])
    assert organize.plan_organize(db)["moves"] == []


def test_undo_puts_everything_back(db, messy):
    before = tree(messy)
    apply(db)
    assert organize.undoable_moves(db) == 2
    assert organize.undo_organize(db) == {"restored": 2, "errors": []}
    assert tree(messy) == before
    assert len(organize.plan_organize(db)["moves"]) == 2
    with pytest.raises(UserError, match="nothing to undo"):
        organize.undo_organize(db)


def test_loose_files_go_to_their_genre_at_once_and_undo_brings_them_back(db, music, add_track):
    add_track("loose.flac", title="Loose", genre="Techno")
    add_track("nothing.flac", title="No genre")
    add_track("Unsorted/deep.flac", title="Deep", genre="House")
    library.scan(db, str(music))
    before = tree(music)

    result = organize.organize_loose(db)
    assert result["moves"] == [{"file": "loose.flac", "folder": "Techno"}]
    assert "Techno/loose.flac" in tree(music)
    assert {"nothing.flac", "Unsorted/deep.flac"} <= tree(music)  # left where they were

    assert organize.undoable_moves(db) == 1
    organize.undo_organize(db)
    assert tree(music) == before


def test_undo_never_overwrites_and_can_be_retried(db, messy):
    apply(db)
    blocker = messy / "Unsorted" / "one.flac"
    blocker.parent.mkdir()
    blocker.write_text("new file")
    result = organize.undo_organize(db)
    assert result["restored"] == 1
    assert len(result["errors"]) == 1
    assert blocker.read_text() == "new file"

    blocker.unlink()
    assert organize.undo_organize(db) == {"restored": 1, "errors": []}


def test_an_outdated_preview_is_refused(db, messy):
    plan = organize.plan_organize(db)
    track = next(t for t in library.list_tracks(db)["tracks"] if t["title"] == "One")
    library.update_track(db, int(track["id"]), {"genre": "House"})
    before = tree(messy)
    with pytest.raises(ConflictError):
        organize.apply_organize(db, plan["planId"])
    assert tree(messy) == before


def test_a_file_that_cannot_be_moved_is_reported_and_stays(db, messy, monkeypatch):
    real = os.rename

    def locked(src, dst):
        if src.endswith("one.flac"):
            raise PermissionError(13, "in use")
        real(src, dst)

    monkeypatch.setattr(files.os, "rename", locked)
    result = apply(db)
    assert (result["moved"], result["errors"]) == (
        1,
        [{"file": "one.flac", "code": "os", "message": "in use"}],
    )
    assert (messy / "Unsorted" / "one.flac").exists()
    assert not (messy / "Techno" / "one.flac").exists()


# Export


def test_export_copies_only_what_changed_and_deletes_nothing(messy, tmp_path):
    usb = tmp_path / "usb"
    assert export.apply_export(str(messy), str(usb))["copied"] == 5
    assert tree(usb) == tree(messy)

    (usb / "old.mp3").write_bytes(b"only on the drive")
    (usb / "Unsorted" / "one.flac").write_bytes(b"outdated")
    plan = export.plan_export(str(messy), str(usb))
    assert [(i["path"], i["status"]) for i in plan["copy"]] == [
        (os.path.join("Unsorted", "one.flac"), "changed")
    ]
    assert (plan["same"], plan["extra"]) == (4, 1)

    export.apply_export(str(messy), str(usb))
    assert (usb / "old.mp3").exists()
    assert export.plan_export(str(messy), str(usb))["copy"] == []


def test_interrupted_copy_leaves_no_partial_file(messy, tmp_path, monkeypatch):
    def unplugged(*_args):
        raise OSError(5, "device gone")

    monkeypatch.setattr(files.shutil, "copyfileobj", unplugged)
    result = export.apply_export(str(messy), str(tmp_path / "usb"))
    assert result["copied"] == 0
    assert len(result["errors"]) == 5
    assert tree(tmp_path / "usb") == set()


def test_export_refuses_a_full_drive_and_nested_folders(messy, tmp_path, monkeypatch):
    for dest in (messy, messy / "copy", messy.parent):
        with pytest.raises(UserError, match="cannot be inside"):
            export.plan_export(str(messy), str(dest))
    usage = type("Usage", (), {"free": 10})
    monkeypatch.setattr(export.shutil, "disk_usage", lambda _path: usage)
    with pytest.raises(UserError, match="not enough free space"):
        export.apply_export(str(messy), str(tmp_path / "usb"))
    assert not (tmp_path / "usb").exists()


def test_files_over_4_gb_are_skipped_on_fat32(messy, tmp_path, monkeypatch):
    monkeypatch.setattr(drives, "file_system", lambda _path: "FAT32")
    monkeypatch.setattr(export, "FAT32_MAX", 100)
    plan = export.plan_export(str(messy), str(tmp_path / "usb"))
    assert len(plan["tooBig"]) == 4
    assert [item["path"] for item in plan["copy"]] == [os.path.join("Unsorted", "one.lrc")]


@pytest.mark.skipif(os.name != "nt", reason="drive letters")
def test_the_last_drive_is_recognized_when_its_letter_changes(db, messy, monkeypatch):
    def connect(letter):
        drive = {"serial": "AB12", "root": f"{letter}:\\", "label": "USB", "removable": True}
        monkeypatch.setattr(drives, "list_drives", lambda exclude=None: [drive])

    connect("X")
    export.remember_drive(db, "X:\\Sets")
    connect("Y")
    [drive] = export.available_drives(db)
    assert (drive["dest"], drive["lastUsed"]) == ("Y:\\Sets", True)


# Tags


def test_write_tags_fills_gaps_and_undo_removes_only_those(db, music, add_track):
    path = add_track("a.flac", title="One", bpm="124")
    library.scan(db, str(music))
    with library.open_db(db) as con:
        con.execute("UPDATE tracks SET bpm_an = 99, camelot_an = '8A'")

    assert tagwriter.apply_write_tags(db) == {"written": 1, "errors": []}
    assert (read_tags(str(path)).bpm, read_tags(str(path)).camelot) == (124, "8A")
    assert tagwriter.plan_write_tags(db) == []

    assert tagwriter.undo_write_tags(db)["restored"] == 1
    tags = read_tags(str(path))
    assert (tags.title, tags.bpm, tags.camelot) == ("One", 124, None)


@pytest.mark.parametrize("extension", ["mp3", "wav", "aiff", "ogg"])
def test_tags_round_trip_in_each_format(tmp_path, extension):
    import soundfile
    from conftest import SR, synth

    from dj_organizer.tags import remove_tags, write_tags

    path = str(tmp_path / f"a.{extension}")
    soundfile.write(path, synth(1), SR)
    write_tags(path, 127.5, "F#m")
    assert (read_tags(path).bpm, read_tags(path).camelot) == (127.5, "11A")
    remove_tags(path, bpm=True)
    assert (read_tags(path).bpm, read_tags(path).camelot) == (None, "11A")
