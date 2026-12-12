"""Local web server: the JSON API and the built interface.

It can move files, so it only listens on this computer and refuses requests that come from other
websites open in the same browser (see `_check_origin`).
"""

import json
import mimetypes
import os
import re
from functools import partial
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlsplit

from . import analysis, export, library, organize, picker
from .errors import ConflictError, UserError, problem
from .genres import ALIASES
from .jobs import JobRunner
from .tags import read_cover

STATIC = Path(__file__).parent / "static"
AUDIO_TYPES = {
    ".mp3": "audio/mpeg",
    ".m4a": "audio/mp4",
    ".flac": "audio/flac",
    ".wav": "audio/wav",
    ".aiff": "audio/aiff",
    ".aif": "audio/aiff",
    ".ogg": "audio/ogg",
    ".opus": "audio/ogg",
}
MAX_BODY = 64 * 1024
NOT_BUILT = (
    "<!doctype html><title>DJ Organizer</title><p>The interface is not built yet. "
    "Run <code>npm install</code> and <code>npm run build</code> in <code>frontend/</code>."
)


class Api:
    """What the interface can ask for. Each method takes the request body and returns JSON data."""

    def __init__(self, db: Path, jobs: JobRunner | None = None):
        self.db = db
        self.jobs = jobs or JobRunner()
        self.get = {
            "/api/library": self.library,
            "/api/job": self.jobs.snapshot,
            "/api/organize": self.organize_plan,
            "/api/drives": lambda: export.available_drives(self.db),
        }
        self.post = {
            "/api/scan": self.scan,
            "/api/analyze": self.analyze,
            "/api/track": self.update_track,
            "/api/organize": self.organize,
            "/api/organize/undo": self.undo_organize,
            "/api/organize/loose": self.organize_loose,
            "/api/export/plan": self.export_plan,
            "/api/export": self.export,
            "/api/job/cancel": self.cancel,
            "/api/browse": self.browse,
        }

    def library(self) -> dict:
        return {
            **library.list_tracks(self.db),
            "genres": sorted(set(ALIASES.values())),
            "undoable": organize.undoable_moves(self.db),
        }

    def browse(self, body: dict) -> dict:
        """Waits while the user picks a folder in the system dialog."""
        initial = str(body.get("initial") or "")
        return {"folder": picker.pick_folder(initial, str(body.get("title") or ""))}

    def scan(self, body: dict) -> dict:
        folder = str(body["folder"])
        return self.jobs.start("scan", lambda p: library.scan(self.db, folder, p))

    def analyze(self, _body: dict) -> dict:
        # Only what is missing: the interface never analyzes a track a second time.
        return self.jobs.start("analyze", lambda p: analysis.analyze_library(self.db, progress=p))

    def update_track(self, body: dict) -> dict:
        library.update_track(self.db, int(body["id"]), body["changes"])
        return self.library()

    def organize_plan(self) -> dict:
        plan = organize.plan_organize(self.db)

        def relative(path: str) -> str:
            return os.path.relpath(path, plan["root"]).replace(os.sep, "/")

        return {
            "planId": plan["planId"],
            "moves": [
                {"trackId": str(m["id"]), "from": relative(m["src"]), "to": relative(m["dst"])}
                for m in plan["moves"]
            ],
        }

    def organize(self, body: dict) -> dict:
        plan_id = str(body["planId"])
        return self.jobs.start("organize", lambda p: organize.apply_organize(self.db, plan_id, p))

    def organize_loose(self, _body: dict) -> dict:
        return self.jobs.start("organize", lambda p: organize.organize_loose(self.db, p))

    def undo_organize(self, _body: dict) -> dict:
        return self.jobs.start("undo", lambda p: organize.undo_organize(self.db, p))

    def export_plan(self, body: dict) -> dict:
        drive = export.find_drive(self.db, str(body["drive"]))
        return export.plan_export(library.music_folder(self.db), drive["dest"])

    def export(self, body: dict) -> dict:
        # The destination is worked out here from a connected drive, never taken from the request.
        dest = export.find_drive(self.db, str(body["drive"]))["dest"]
        root = library.music_folder(self.db)

        def task(progress):
            export.remember_drive(self.db, dest)
            return export.apply_export(root, dest, progress)

        return self.jobs.start("export", task)

    def cancel(self, _body: dict) -> dict:
        self.jobs.cancel()
        return self.jobs.snapshot()


class Handler(BaseHTTPRequestHandler):
    def __init__(self, api: Api, *args, **kwargs):
        self.api = api
        super().__init__(*args, **kwargs)

    def log_message(self, *_args) -> None:
        pass

    def do_GET(self) -> None:
        if not self._check_origin():
            return
        path = urlsplit(self.path).path
        if path in self.api.get:
            self._answer(self.api.get[path])
        elif path.startswith(("/api/audio/", "/api/cover/")):
            self._media(path)
        elif path.startswith("/api/"):
            self._fail("not_found", "Not found", 404)
        else:
            self._static(path)

    def do_POST(self) -> None:
        if not self._check_origin():
            return
        action = self.api.post.get(urlsplit(self.path).path)
        if action is None:
            return self._fail("not_found", "Not found", 404)
        if self.headers.get_content_type() != "application/json":
            return self._fail("send_json", "Send JSON", 415)
        try:
            length = int(self.headers.get("Content-Length", 0))
            if not 0 <= length <= MAX_BODY:
                return self._fail("too_large", "Request too large", 413)
            body = json.loads(self.rfile.read(length) or b"{}")
        except ValueError:
            return self._fail("invalid_json", "Invalid JSON", 400)
        if not isinstance(body, dict):
            return self._fail("invalid_json", "Invalid JSON", 400)
        self._answer(partial(action, body))

    def _check_origin(self) -> bool:
        """Blocks other websites: by Origin, and by Host in case a domain resolves to this PC."""
        port = self.server.server_address[1]
        hosts = {f"127.0.0.1:{port}", f"localhost:{port}"}
        origin = self.headers.get("Origin")
        if self.headers.get("Host") in hosts and (
            origin is None or origin in {f"http://{host}" for host in hosts}
        ):
            return True
        self._fail("cross_site", "Requests from other sites are not allowed", 403)
        return False

    def _fail(self, code: str, message: str, status: int) -> None:
        self._json({"error": message, **problem(code, message)}, status)

    def _answer(self, action) -> None:
        try:
            self._json(action())
        except ConflictError as error:
            self._json({"error": str(error), **error.wire()}, 409)
        except UserError as error:
            self._json({"error": str(error), **error.wire()}, 400)
        except (KeyError, TypeError, ValueError):
            self._fail("invalid_request", "Invalid request", 400)
        except OSError as error:
            self._fail("os", error.strerror or str(error), 500)

    def _media(self, path: str) -> None:
        """The audio of a track, or the picture embedded in it. Only tracks in the library."""
        kind, _, track_id = path[len("/api/") :].partition("/")
        if not track_id.isdigit():
            return self._fail("not_found", "Not found", 404)
        try:
            file = library.track_file(self.api.db, int(track_id))
        except UserError as error:
            return self._json({"error": str(error), **error.wire()}, 404)
        if kind == "cover":
            cover = read_cover(file)
            if cover is None:
                return self._fail("no_cover", "This track has no picture", 404)
            return self._send(200, cover[0], cover[1], cache=True)
        self._audio(file)

    def _audio(self, file: str) -> None:
        """Sends the file, or the byte range the player asks for, so that it can seek."""
        size = os.path.getsize(file)
        start, end = 0, size - 1
        match = re.fullmatch(r"bytes=(\d*)-(\d*)", self.headers.get("Range", ""))
        if match and (match[1] or match[2]):
            if match[1]:
                start = int(match[1])
                end = min(int(match[2]), size - 1) if match[2] else size - 1
            else:  # the last N bytes
                start = max(0, size - int(match[2]))
            if start > end or start >= size:
                self.send_response(416)
                self.send_header("Content-Range", f"bytes */{size}")
                self.send_header("Content-Length", "0")
                self.end_headers()
                return
        partial_content = match is not None and (start, end) != (0, size - 1)
        self.send_response(206 if partial_content else 200)
        kind = AUDIO_TYPES.get(os.path.splitext(file)[1].lower(), "application/octet-stream")
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(end - start + 1))
        self.send_header("Accept-Ranges", "bytes")
        if partial_content:
            self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
        self.send_header("Cache-Control", "no-cache")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        with open(file, "rb") as source:
            source.seek(start)
            left = end - start + 1
            try:
                while left > 0:
                    chunk = source.read(min(256 * 1024, left))
                    if not chunk:
                        break
                    self.wfile.write(chunk)
                    left -= len(chunk)
            except (BrokenPipeError, ConnectionResetError):
                pass  # the player moved on, which it does all the time while seeking

    def _static(self, path: str) -> None:
        file = (STATIC / unquote(path).lstrip("/")).resolve()
        if path == "/":
            file = STATIC / "index.html"
            if not file.is_file():
                return self._send(200, NOT_BUILT.encode(), "text/html")
        if not file.is_relative_to(STATIC.resolve()) or not file.is_file():
            return self._fail("not_found", "Not found", 404)
        # Windows takes types from the registry, where .js is sometimes wrong.
        kind = {".js": "text/javascript"}.get(file.suffix) or mimetypes.guess_type(file.name)[0]
        self._send(200, file.read_bytes(), kind or "application/octet-stream")

    def _json(self, data, status: int = 200) -> None:
        body = json.dumps(data, ensure_ascii=False).encode()
        self._send(status, body, "application/json; charset=utf-8")

    def _send(self, status: int, body: bytes, kind: str, cache: bool = False) -> None:
        self.send_response(status)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(body)))
        # A cover is asked for with the file size in the address, so a new picture gets a new one.
        self.send_header("Cache-Control", "private, max-age=86400" if cache else "no-cache")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(body)


def make_server(db: Path, port: int) -> ThreadingHTTPServer:
    return ThreadingHTTPServer(("127.0.0.1", port), partial(Handler, Api(db)))
