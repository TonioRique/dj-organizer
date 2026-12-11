"""Command line: opens the interface, or runs one step at a time.

Commands that change files only show what they would do, until they get --apply.
"""

import argparse
import os
import sys
import webbrowser
from collections import Counter
from pathlib import Path

from . import analysis, db, export, library, organize, tagwriter
from .camelot import compatible_keys, normalize_key
from .errors import UserError
from .server import make_server


def human(size: float) -> str:
    for unit in ("B", "KB", "MB"):
        if size < 1024:
            return f"{size:.0f} {unit}"
        size /= 1024
    return f"{size:.1f} GB"


def show_progress(done: int, total: int, current: str = "") -> None:
    print(f"\r[{done}/{total}] {current[:60]:<60}", end="\n" if done == total else "", flush=True)


def print_errors(result: dict) -> None:
    for error in result["errors"]:
        print(f"  ERROR {error['file']}: {error['message']}")


def cmd_serve(args) -> None:
    try:
        server = make_server(args.db, args.port)
    except OSError as error:
        raise UserError(f"Port {args.port} is busy. Try another with --port.") from error
    url = f"http://127.0.0.1:{args.port}"
    print(f"DJ Organizer is running at {url} (Ctrl+C to stop)")
    if not args.no_browser:
        webbrowser.open(url)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("Stopped.")


def cmd_scan(args) -> None:
    result = library.scan(args.db, args.folder, show_progress)
    print(", ".join(f"{name}: {count}" for name, count in result.items()))


def cmd_analyze(args) -> None:
    result = analysis.analyze_library(args.db, args.all, args.workers, show_progress)
    print(f"{result['analyzed']} of {result['total']} tracks analyzed.")
    print_errors(result)


def cmd_list(args) -> None:
    tracks = library.list_tracks(args.db)["tracks"]
    if args.bpm:
        try:
            low, high = (float(value) for value in args.bpm.split("-"))
        except ValueError:
            raise UserError("Write the BPM range as 122-126.") from None
        tracks = [t for t in tracks if t["bpm"] and low <= t["bpm"] <= high]
    if args.mixes_with:
        key = normalize_key(args.mixes_with)
        if key is None:
            raise UserError(f"Not a key: {args.mixes_with}")
        tracks = [t for t in tracks if t["key"] in compatible_keys(key)]
    if args.genre:
        tracks = [t for t in tracks if args.genre.lower() in t["genre"].lower()]
    for t in sorted(tracks, key=lambda t: (t["genre"], t["bpm"] or 0)):
        name = f"{t['artist']} - {t['title']}" if t["artist"] else t["title"]
        bpm, key, energy = t["bpm"] or "-", t["key"] or "-", t["energy"] or "-"
        print(f"{t['id']:>4} {bpm:>6} {key:<4} {energy:>2}  {name[:50]:<50} {t['genre']}")
    print(f"{len(tracks)} tracks")


def cmd_organize(args) -> None:
    plan = organize.plan_organize(args.db)
    if not plan["moves"]:
        print("Every track is already in its genre folder.")
        return
    for move in plan["moves"]:
        src, dst = (os.path.relpath(move[end], plan["root"]) for end in ("src", "dst"))
        print(f"  {src}  ->  {dst}")
    folders = Counter(os.path.basename(os.path.dirname(m["dst"])) for m in plan["moves"])
    print(", ".join(f"{folder}: {count}" for folder, count in sorted(folders.items())))
    if not args.apply:
        print("Nothing was moved. Run again with --apply to move these files.")
        print("Rekordbox will then show them as missing until you relocate them there.")
        return
    result = organize.apply_organize(args.db, plan["planId"])
    print(f"{result['moved']} files moved. To put them back: dj-organizer undo")
    print_errors(result)


def cmd_undo(args) -> None:
    result = organize.undo_organize(args.db)
    print(f"{result['restored']} files put back.")
    print_errors(result)


def cmd_write_tags(args) -> None:
    if args.undo:
        result = tagwriter.undo_write_tags(args.db)
        print(f"Tags removed from {result['restored']} files.")
        print_errors(result)
        return
    plan = tagwriter.plan_write_tags(args.db, args.camelot)
    for item in plan:
        bpm, key = item["bpm"] or "", item["key"] or ""
        print(f"  {bpm:>6} {key:<4} {os.path.basename(item['location'])}")
    if not args.apply:
        print(f"{len(plan)} files would get tags. Run again with --apply to write them.")
        return
    result = tagwriter.apply_write_tags(args.db, args.camelot)
    print(f"{result['written']} files written. To remove them: dj-organizer write-tags --undo")
    print_errors(result)


def cmd_export(args) -> None:
    root = library.music_folder(args.db)
    dest = args.dest
    if not dest:
        found = export.available_drives(args.db)
        for drive in found:
            print(f"  {drive['dest']}  {drive['label']}  {human(drive['free'])} free")
        print("Choose one: dj-organizer export <folder>" if found else "No USB drive found.")
        return
    if len(dest) <= 3 and dest[1:2] == ":":  # only a drive letter
        dest = os.path.join(dest[:2] + os.sep, os.path.basename(root))
    plan = export.plan_export(root, dest)
    count = Counter(item["status"] for item in plan["copy"])
    print(f"{root}  ->  {plan['dest']}")
    print(f"{count['new']} new, {count['changed']} changed, {plan['same']} already there")
    print(f"{human(plan['bytes'])} to copy, {human(plan['free'])} free")
    if plan["extra"]:
        print(f"{plan['extra']} tracks are only on the drive; they stay there.")
    if not args.apply:
        print("Nothing was copied. Run again with --apply to copy.")
        return
    result = export.apply_export(root, dest, show_progress)
    export.remember_drive(args.db, dest)
    print(f"{result['copied']} files copied. Eject the drive before unplugging it.")
    print_errors(result)


def parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(prog="dj-organizer", description=__doc__.split("\n")[0])
    p.add_argument("--db", type=Path, default=db.default_db(), help="library file")
    commands = p.add_subparsers(dest="command")

    c = commands.add_parser("serve", help="open the interface in the browser (default)")
    c.add_argument("--port", type=int, default=8765)
    c.add_argument("--no-browser", action="store_true")
    c.set_defaults(run=cmd_serve)

    c = commands.add_parser("scan", help="read the audio files in a folder")
    c.add_argument("folder")
    c.set_defaults(run=cmd_scan)

    c = commands.add_parser("analyze", help="detect missing BPM, key and energy")
    c.add_argument("--all", action="store_true", help="analyze every track again")
    c.add_argument("--workers", type=int, help="files at a time")
    c.set_defaults(run=cmd_analyze)

    c = commands.add_parser("list", help="list tracks")
    c.add_argument("--bpm", help="range, such as 122-126")
    c.add_argument("--mixes-with", metavar="KEY", help="tracks compatible with a key, such as 8A")
    c.add_argument("--genre")
    c.set_defaults(run=cmd_list)

    c = commands.add_parser("organize", help="move files into genre folders")
    c.add_argument("--apply", action="store_true")
    c.set_defaults(run=cmd_organize)

    c = commands.add_parser("undo", help="undo the last organize")
    c.set_defaults(run=cmd_undo)

    c = commands.add_parser("write-tags", help="write detected BPM and key into the files")
    c.add_argument("--apply", action="store_true")
    c.add_argument("--camelot", action="store_true", help="write keys as 8A instead of Am")
    c.add_argument("--undo", action="store_true", help="remove the tags the last run added")
    c.set_defaults(run=cmd_write_tags)

    c = commands.add_parser("export", help="copy new and changed files to a USB drive")
    c.add_argument("dest", nargs="?", help="drive (E:) or folder; lists drives if left out")
    c.add_argument("--apply", action="store_true")
    c.set_defaults(run=cmd_export)
    return p


def main(argv: list[str] | None = None) -> None:
    # The Windows console cannot print every character in a title.
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(errors="replace")
    argv = sys.argv[1:] if argv is None else argv
    p = parser()
    args = p.parse_args(argv)
    if args.command is None:
        args = p.parse_args([*argv, "serve"])
    try:
        db.init(args.db)
        args.run(args)
    except UserError as error:
        raise SystemExit(f"Error: {error}") from None
