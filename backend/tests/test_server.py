import http.client
import json
import os
import subprocess
import threading

import pytest

from dj_organizer import cli, drives, server
from dj_organizer import db as database
from dj_organizer.errors import ConflictError
from dj_organizer.jobs import JobRunner


class Client:
    def __init__(self, port: int, api: server.Api):
        self.port, self.api = port, api

    def request(self, method, path, body=None, **headers):
        connection = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        data = None if body is None else json.dumps(body)
        if data is not None:
            headers.setdefault("Content-Type", "application/json")
        connection.request(method, path, data, headers)
        response = connection.getresponse()
        content = response.read()
        connection.close()
        is_json = "json" in response.headers.get("Content-Type", "")
        return response.status, json.loads(content) if is_json else content

    def get(self, path, **headers):
        return self.request("GET", path, **headers)

    def post(self, path, body=None, **headers):
        return self.request("POST", path, body or {}, **headers)

    def run(self, path, body=None):
        status, job = self.post(path, body)
        assert status == 200, job
        return self.api.jobs.wait(30)


@pytest.fixture
def client(db):
    httpd = server.make_server(db, 0)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    yield Client(httpd.server_address[1], httpd.RequestHandlerClass.args[0])
    httpd.shutdown()
    httpd.server_close()


def test_whole_flow(client, music, add_track, tmp_path, monkeypatch):
    add_track("Unsorted/one.flac", title="One", genre="Techno")
    assert client.get("/api/library")[1]["root"] == ""
    assert client.run("/api/scan", {"folder": str(music)})["result"]["added"] == 1

    _, data = client.get("/api/library")
    [track] = data["tracks"]
    change = {"id": track["id"], "changes": {"energy": 7, "genre": "House"}}
    _, data = client.post("/api/track", change)
    assert (data["tracks"][0]["energy"], data["tracks"][0]["genre"]) == (7, "House")

    _, plan = client.get("/api/organize")
    assert plan["moves"] == [
        {"trackId": track["id"], "from": "Unsorted/one.flac", "to": "House/one.flac"}
    ]
    job = client.run("/api/organize", {"planId": plan["planId"]})
    assert (job["status"], job["result"]["moved"]) == ("done", 1)
    assert client.get("/api/library")[1]["undoable"] == 1

    drive = {"serial": "AB12", "root": str(tmp_path / "usb"), "label": "USB"}
    monkeypatch.setattr(drives, "list_drives", lambda exclude=None: [drive])
    assert client.get("/api/drives")[1][0]["serial"] == "AB12"
    assert len(client.post("/api/export/plan", {"drive": "AB12"})[1]["copy"]) == 1
    assert client.run("/api/export", {"drive": "AB12"})["result"]["copied"] == 1
    assert (tmp_path / "usb" / "music" / "House" / "one.flac").exists()

    assert client.run("/api/organize/undo")["result"]["restored"] == 1
    assert (music / "Unsorted" / "one.flac").exists()


def test_an_outdated_plan_moves_nothing(client, music, add_track):
    path = add_track("Unsorted/one.flac", genre="Techno")
    client.run("/api/scan", {"folder": str(music)})
    job = client.run("/api/organize", {"planId": "old"})
    assert job["status"] == "failed"
    assert job["error"]["code"] == "plan_changed"
    assert "changed since this preview" in job["error"]["message"]
    assert path.exists()


@pytest.mark.parametrize(
    "headers",
    [
        {"Origin": "https://evil.example"},
        {"Origin": "null"},
        {"Host": "evil.example"},
    ],
)
def test_other_websites_are_refused(client, headers):
    assert client.post("/api/organize/undo", **headers)[0] == 403
    assert client.get("/api/library", **headers)[0] == 403


def test_form_posts_are_refused(client):
    # A page can send text/plain to another site without the browser asking first.
    assert client.post("/api/organize/undo", **{"Content-Type": "text/plain"})[0] == 415


def test_the_interface_own_origin_is_accepted(client):
    assert client.get("/api/job", Origin=f"http://127.0.0.1:{client.port}")[0] == 200


def test_bad_requests(client):
    assert client.post("/api/scan", {})[0] == 400
    assert client.post("/api/track", {"id": "x", "changes": {}})[0] == 400
    assert client.post("/api/nope")[0] == 404
    status, body = client.get("/api/organize")
    assert (status, body["error"], body["code"]) == (
        400,
        "Scan a music folder first.",
        "scan_first",
    )


def test_static_files_stay_inside_the_folder(client, tmp_path, monkeypatch):
    static = tmp_path / "static"
    (static / "assets").mkdir(parents=True)
    (static / "index.html").write_text("<p>app</p>")
    (static / "assets" / "app.js").write_text("1")
    (tmp_path / "secret.txt").write_text("secret")
    monkeypatch.setattr(server, "STATIC", static)
    assert client.get("/") == (200, b"<p>app</p>")
    assert client.get("/assets/app.js") == (200, b"1")
    for path in ("/../secret.txt", "/%2e%2e/secret.txt", "/..%5csecret.txt"):
        assert client.get(path)[0] == 404


def test_one_job_at_a_time_and_cancel():
    jobs, started, go_on = JobRunner(), threading.Event(), threading.Event()

    def task(progress):
        started.set()
        go_on.wait(5)
        progress(1, 2)
        return {}

    jobs.start("scan", task)
    started.wait(5)
    with pytest.raises(ConflictError):
        jobs.start("scan", task)
    jobs.cancel()
    go_on.set()
    assert jobs.wait(5)["status"] == "cancelled"


def test_cli_previews_before_it_moves(tmp_path, music, add_track, capsys):
    path = add_track("Unsorted/one.flac", title="One", genre="Techno")
    db = ["--db", str(tmp_path / "cli" / "library.db")]
    cli.main([*db, "scan", str(music)])
    cli.main([*db, "organize"])
    assert "Nothing was moved" in capsys.readouterr().out
    assert path.exists()
    cli.main([*db, "organize", "--apply"])
    assert (music / "Techno" / "one.flac").exists()
    cli.main([*db, "undo"])
    assert path.exists()
    cli.main([*db, "export", str(tmp_path / "usb"), "--apply"])
    assert (tmp_path / "usb" / "Unsorted" / "one.flac").exists()
    with pytest.raises(SystemExit, match="Error: Not a key"):
        cli.main([*db, "list", "--mixes-with", "H"])


def test_problems_carry_a_code_the_interface_can_translate(client, tmp_path):
    missing = str(tmp_path / "nowhere")
    job = client.run("/api/scan", {"folder": missing})
    assert job["status"] == "failed"
    assert job["error"]["code"] == "folder_not_found"
    assert job["error"]["params"]["folder"].endswith("nowhere")

    status, body = client.get("/api/organize")
    assert (status, body["code"], body["params"]) == (400, "scan_first", {})
    assert body["message"] == body["error"]


def test_audio_and_cover_of_a_track(client, music, add_track, tmp_path):
    from mutagen.flac import FLAC, Picture

    path = add_track("Techno/one.flac", title="One")
    picture = Picture()
    picture.type, picture.mime, picture.data = 3, "image/png", b"\x89PNG fake"
    audio = FLAC(path)
    audio.add_picture(picture)
    audio.save()
    add_track("Techno/two.flac", title="Two")
    client.run("/api/scan", {"folder": str(music)})
    ids = {t["title"]: t["id"] for t in client.get("/api/library")[1]["tracks"]}
    data = path.read_bytes()

    assert client.get(f"/api/audio/{ids['One']}") == (200, data)
    assert client.get(f"/api/audio/{ids['One']}", Range="bytes=4-9") == (206, data[4:10])
    assert client.get(f"/api/audio/{ids['One']}", Range="bytes=-3") == (206, data[-3:])
    assert client.get(f"/api/audio/{ids['One']}", Range=f"bytes={len(data)}-")[0] == 416

    assert client.get(f"/api/cover/{ids['One']}") == (200, b"\x89PNG fake")
    assert client.get(f"/api/cover/{ids['Two']}")[1]["code"] == "no_cover"
    assert client.get("/api/audio/999")[0] == 404
    assert client.get("/api/audio/..%2f..%2fsecret")[0] == 404

    outside = tmp_path / "outside.flac"
    outside.write_bytes(data)
    with database.open_db(client.api.db) as con:
        con.execute("UPDATE tracks SET location = ? WHERE id = ?", (str(outside), ids["Two"]))
    assert client.get(f"/api/audio/{ids['Two']}")[0] == 404


def test_the_interface_cannot_analyze_a_track_twice(client, monkeypatch):
    from dj_organizer import analysis

    calls = []
    monkeypatch.setattr(
        analysis,
        "analyze_library",
        lambda db, everything=False, **_: calls.append(everything) or {"errors": []},
    )
    client.run("/api/analyze", {"all": True})
    assert calls == [False]


def test_browse_returns_the_folder_picked_in_the_system_dialog(client, monkeypatch, tmp_path):
    from dj_organizer import picker

    seen = []

    def fake_run(command, **_kwargs):
        seen.append(command[-2:])
        return subprocess.CompletedProcess(command, 0, stdout=b"C:/Music/House", stderr=b"")

    monkeypatch.setattr(picker.subprocess, "run", fake_run)
    status, body = client.post("/api/browse", {"initial": str(tmp_path), "title": "Pasta"})
    assert (status, body) == (200, {"folder": os.path.normpath("C:/Music/House")})
    assert seen == [[str(tmp_path), "Pasta"]]

    monkeypatch.setattr(
        picker.subprocess,
        "run",
        lambda command, **_: subprocess.CompletedProcess(command, 0, stdout=b"", stderr=b""),
    )
    assert client.post("/api/browse", {"initial": "Z:/nowhere"}) == (200, {"folder": None})
