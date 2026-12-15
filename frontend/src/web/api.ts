import { parseBlob } from "music-metadata";
import { ApiError } from "../api/http";
import type { CamelotKey } from "../lib/camelot";
import type { Api, FileProblem, Job, Track } from "../lib/types";
import {
  baseOf,
  dirAt,
  exists,
  fileHandleAt,
  foldersIn,
  moveFile,
  parentOf,
  removeEmptyFolders,
} from "./files";
import { autoGenre, folderKey, NO_GENRE, safeFolder } from "./genres";
import { analysisPool, decodeMono } from "./analysis/run";
import { normalizeKey } from "./keys";
import { getItem, setItem } from "./store";

/**
 * The app as a website: everything happens in this browser, on the folder the person picks.
 * Chrome and Edge let a page read and change a folder of the computer once the person allows
 * it; the folder, the library and what was set by hand are kept in this browser.
 */

// What the File System Access API offers beyond TypeScript's own DOM types.
type Permission = "granted" | "denied" | "prompt";
type Handle = FileSystemHandle & {
  queryPermission(options: { mode: "readwrite" }): Promise<Permission>;
  requestPermission(options: { mode: "readwrite" }): Promise<Permission>;
};
type Folder = FileSystemDirectoryHandle &
  Handle & { values(): AsyncIterable<FileSystemDirectoryHandle | FileSystemFileHandle> };
declare global {
  interface Window {
    showDirectoryPicker?: (options?: { id?: string; mode?: "readwrite" }) => Promise<Folder>;
  }
}

const AUDIO_EXT = new Set([".mp3", ".flac", ".wav", ".aiff", ".aif", ".m4a", ".ogg", ".opus"]);
const EXPORTED_EXT = new Set([...AUDIO_EXT, ".lrc"]);
const SKIP_DIRS = new Set(["system volume information", "$recycle.bin"]);
const ROOT_KEY = "root";
const TRACKS_KEY = "tracks";
const UNDO_KEY = "undo";
const USB_KEY = "usb";
/** What was copied to the drive and when the original was last changed: a copy's own date is
 * the day it was copied, so this is how an unchanged track is told apart next time. */
type Exported = Record<string, { size: number; modified: number }>;
const exportedKey = (drive: Folder) => `exported:${drive.name}`;

/** One file moved by organizing: written down before it moves, so it can always go back. */
type UndoEntry = { id: string | null; from: string; to: string; newFolder: boolean };
const SIDECAR_EXT = [".lrc"]; // files that travel with the track of the same name

/** A short fingerprint of a plan, so only the plan that was previewed is carried out. */
function digest(text: string): string {
  let a = 0x811c9dc5;
  let b = 0;
  for (let i = 0; i < text.length; i++) {
    a = Math.imul(a ^ text.charCodeAt(i), 0x01000193) >>> 0;
    b = (Math.imul(b, 31) + text.charCodeAt(i)) >>> 0;
  }
  return a.toString(16) + b.toString(16);
}

/** A track as kept here: what the interface shows, plus where its values came from. */
type Stored = Track & {
  genreTag: string | null;
  folder: string | null;
  bpmTag: number | null;
  keyTag: CamelotKey | null;
  /** Energy the person set; null when it comes from the analysis. */
  energyUser: number | null;
  energyAn: number | null;
};

export const webSupported = () => typeof window !== "undefined" && !!window.showDirectoryPicker;

const extOf = (name: string) => name.slice(name.lastIndexOf(".")).toLowerCase();
const folderOf = (path: string) => (path.includes("/") ? path.slice(0, path.indexOf("/")) : null);
const nameOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);

/** Whether a file in `folder` already sits in the folder of `genre` ("Afro-House" serves "Afro House"). */
const inFolderOf = (folder: string | null, genre: string) =>
  folder !== null && folderKey(folder) === folderKey(safeFolder(genre));

const BITRATE = /\s*[([]\s*\d+\s*kbps\s*[)\]]/gi;

/** A file with no artist often carries it in its name, as "Artist - Title". */
function splitArtist(rawTitle: string, artist: string): [string, string] {
  const title = rawTitle.replace(BITRATE, "").trim() || rawTitle;
  if (artist || !title.includes(" - ")) return [title, artist];
  const at = title.indexOf(" - ");
  const name = title.slice(0, at).trim();
  const rest = title.slice(at + 3).trim();
  return name && rest ? [rest, name] : [title, artist];
}

async function* walk(
  folder: Folder,
  prefix = "",
  extensions: Set<string> = AUDIO_EXT,
): AsyncGenerator<[string, FileSystemFileHandle]> {
  for await (const entry of folder.values()) {
    if (entry.name.startsWith(".")) continue;
    const path = prefix + entry.name;
    if (entry.kind === "directory") {
      if (!SKIP_DIRS.has(entry.name.toLowerCase())) {
        yield* walk(entry as Folder, `${path}/`, extensions);
      }
    } else if (extensions.has(extOf(entry.name))) {
      yield [path, entry as FileSystemFileHandle];
    }
  }
}

async function fileAt(root: Folder, path: string): Promise<File> {
  const parts = path.split("/");
  let folder: FileSystemDirectoryHandle = root;
  for (const part of parts.slice(0, -1)) folder = await folder.getDirectoryHandle(part);
  return (await folder.getFileHandle(parts[parts.length - 1]!)).getFile();
}

export function createWebApi(): Api {
  let root: Folder | null = null;
  let tracks: Stored[] = [];
  let undo: UndoEntry[] = [];
  let usb: Folder | null = null;
  const ready = Promise.all([
    getItem<Folder>(ROOT_KEY),
    getItem<Stored[]>(TRACKS_KEY),
    getItem<UndoEntry[]>(UNDO_KEY),
    getItem<Folder>(USB_KEY),
  ]).then(([folder, saved, log, drive]) => {
    usb = drive ?? null;
    root = folder ?? null;
    tracks = saved ?? [];
    undo = log ?? [];
  });
  let job: Job = {
    id: 0, status: "idle", kind: null, done: 0, total: 0, current: "", result: null, error: null,
  }; // prettier-ignore
  let cancelled = false;

  const save = () => setItem(TRACKS_KEY, tracks).catch(() => undefined);

  /** Asks again for the folder when the browser forgot the permission (after a reload). */
  async function allowed(): Promise<Folder> {
    await ready;
    if (!root) {
      throw new ApiError({ code: "scan_first", message: "Scan a music folder first.", params: {} });
    }
    if ((await root.queryPermission({ mode: "readwrite" })) === "granted") return root;
    if ((await root.requestPermission({ mode: "readwrite" })) === "granted") return root;
    throw new ApiError({
      code: "folder_denied",
      message: "The browser was not allowed to open the music folder.",
      params: {},
    });
  }

  const shown = (track: Stored): Track => ({
    id: track.id,
    title: track.title,
    artist: track.artist,
    bpm: track.bpm,
    key: track.key,
    bpmDetected: track.bpmDetected,
    keyDetected: track.keyDetected,
    energy: track.energy,
    energyEstimated: track.energyEstimated,
    genre: track.genre,
    genreManual: track.genreManual,
    vibe: track.vibe,
    role: track.role,
    path: track.path,
    sizeBytes: track.sizeBytes,
    duration: track.duration,
    analysisError: track.analysisError,
    inPlace: track.inPlace,
  });

  async function library() {
    await ready;
    return {
      root: root?.name ?? "",
      tracks: [...tracks]
        .sort((a, b) => a.genre.localeCompare(b.genre) || a.title.localeCompare(b.title))
        .map(shown),
      genres: [...new Set(tracks.map((track) => track.genre))].sort(),
      undoable: undo.filter((entry) => entry.id !== null).length,
    };
  }

  function progress(kind: Job["kind"] & string, done: number, total: number, current: string) {
    job = {
      id: job.id,
      status: "running",
      kind,
      done,
      total,
      current,
      result: null,
      error: null,
    } as Job;
  }

  async function scanFolder(folder: Folder) {
    const found: [string, FileSystemFileHandle][] = [];
    for await (const item of walk(folder)) found.push(item);
    found.sort(([a], [b]) => a.localeCompare(b));
    const byPath = new Map(tracks.map((track) => [track.path.toLowerCase(), track]));
    const foundPaths = new Set(found.map(([path]) => path.toLowerCase()));
    const missing = new Map(
      tracks
        .filter((track) => !foundPaths.has(track.path.toLowerCase()))
        .map((track) => [`${nameOf(track.path).toLowerCase()}|${track.sizeBytes}`, track]),
    );
    let nextId = tracks.reduce((top, track) => Math.max(top, Number(track.id) || 0), 0) + 1;
    const stats = { total: found.length, added: 0, updated: 0, moved: 0, removed: 0 };
    const next: Stored[] = [];
    for (const [index, [path, handle]] of found.entries()) {
      if (cancelled) break;
      progress("scan", index, found.length, nameOf(path));
      const file = await handle.getFile();
      let known = byPath.get(path.toLowerCase());
      if (known) stats.updated += 1;
      else if ((known = missing.get(`${nameOf(path).toLowerCase()}|${file.size}`))) {
        missing.delete(`${nameOf(path).toLowerCase()}|${file.size}`);
        stats.moved += 1;
      } else stats.added += 1;

      const stem = nameOf(path).replace(/\.[^.]+$/, "");
      let title = stem.replace(/^\d+\s*[-.]\s*/, "") || stem;
      let artist = "";
      let genreTag: string | null = null;
      let bpmTag: number | null = null;
      let keyTag: CamelotKey | null = null;
      let duration: number | null = null;
      try {
        const { common, format } = await parseBlob(file, { skipCovers: true, duration: false });
        title = common.title?.trim() || title;
        artist = common.artist?.trim() ?? "";
        genreTag = common.genres?.filter(Boolean).join("/") || null;
        bpmTag = common.bpm ? Math.round(common.bpm * 100) / 100 : null;
        keyTag = normalizeKey(common.key);
        duration = format.duration ?? null;
      } catch {
        // A file whose tags cannot be read is listed by its name.
      }
      [title, artist] = splitArtist(title, artist);
      const folder = folderOf(path);
      const genre = known?.genreManual ? known.genre : autoGenre(genreTag, folder);
      const energyUser = known?.energyUser ?? null;
      const energyAn = known?.energyAn ?? null;
      const changed = known && known.sizeBytes !== file.size;
      const bpmDetected = changed ? null : (known?.bpmDetected ?? null);
      const keyDetected = changed ? null : (known?.keyDetected ?? null);
      next.push({
        id: known?.id ?? String(nextId++),
        title,
        artist,
        bpm: bpmTag ?? bpmDetected,
        key: keyTag ?? keyDetected,
        bpmDetected,
        keyDetected,
        energy: energyUser ?? energyAn,
        energyEstimated: energyUser === null && energyAn !== null,
        genre,
        genreManual: known?.genreManual ?? false,
        vibe: known?.vibe ?? "",
        role: known?.role ?? null,
        path,
        sizeBytes: file.size,
        duration,
        analysisError: changed ? null : (known?.analysisError ?? null),
        inPlace: inFolderOf(folder, genre),
        genreTag,
        folder,
        bpmTag,
        keyTag,
        energyUser,
        energyAn,
      });
    }
    if (!cancelled) {
      stats.removed = missing.size;
      tracks = next;
      await save();
    }
    return stats;
  }

  /**
   * Fills in missing BPM, key and energy from the sound. Values in a file's own tags always
   * win. A file that failed is not tried again until it changes, unless it only crashed.
   */
  async function analyzeMissing(folder: Folder) {
    const todo = tracks.filter(
      (track) =>
        (track.bpm === null || track.key === null || track.energy === null) &&
        (track.analysisError === null || track.analysisError === "crashed"),
    );
    const errors: FileProblem[] = [];
    let done = 0;
    progress("analyze", 0, todo.length, "");
    const pool = analysisPool(Math.max(1, Math.min(2, (navigator.hardwareConcurrency || 2) - 1)));
    const update = (id: string, change: (track: Stored) => Stored) => {
      tracks = tracks.map((track) => (track.id === id ? change(track) : track));
    };
    try {
      // Decoding happens here, one file at a time; the workers analyze in parallel.
      const running: Promise<void>[] = [];
      for (const track of todo) {
        if (cancelled) break;
        let samples: Float32Array;
        try {
          samples = await decodeMono(await fileAt(folder, track.path));
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          errors.push({ file: nameOf(track.path), code: "decode", message });
          update(track.id, (t) => ({ ...t, analysisError: "decode" }));
          progress("analyze", ++done, todo.length, nameOf(track.path));
          continue;
        }
        const job = pool.run(samples, track.genre, track.bpmTag).then((result) => {
          if ("error" in result) {
            errors.push({ file: nameOf(track.path), code: result.code, message: result.error });
            update(track.id, (t) => ({ ...t, analysisError: result.code }));
          } else {
            update(track.id, (t) => {
              const key = (result.key as CamelotKey | null) ?? null;
              return {
                ...t,
                bpmDetected: result.bpm,
                keyDetected: key,
                energyAn: result.energy,
                bpm: t.bpmTag ?? result.bpm,
                key: t.keyTag ?? key,
                energy: t.energyUser ?? result.energy,
                energyEstimated: t.energyUser === null,
                analysisError: null,
              };
            });
          }
          progress("analyze", ++done, todo.length, nameOf(track.path));
        });
        running.push(job);
        // Never more decoded tracks waiting in memory than workers to take them.
        if (running.length >= 2)
          await Promise.race(running.map((p, i) => p.then(() => i))).then((i) =>
            running.splice(i, 1),
          );
      }
      await Promise.all(running);
    } finally {
      pool.close();
      await save();
    }
    return { total: todo.length, analyzed: todo.length - errors.length, errors };
  }

  const moved = (track: Stored, path: string): Stored => {
    const folder = folderOf(path);
    return { ...track, path, folder, inPlace: inFolderOf(folder, track.genre) };
  };

  /** What would move where, touching nothing. `looseOnly`: only files right in the folder. */
  async function planMoves(folder: Folder, looseOnly: boolean) {
    // A genre goes to the folder that already serves it: "Afro-House" for "Afro House".
    const existing = await foldersIn(folder);
    const exact = new Map(existing.map((name) => [name.toLowerCase(), name]));
    const similar = new Map<string, string>();
    for (const name of existing)
      if (!similar.has(folderKey(name))) similar.set(folderKey(name), name);
    const folderFor = (genre: string) => {
      const name = safeFolder(genre);
      return exact.get(name.toLowerCase()) ?? similar.get(folderKey(name)) ?? name;
    };
    const moves: { trackId: string; from: string; to: string }[] = [];
    const taken = new Set<string>();
    const ordered = [...tracks].sort(
      (a, b) => a.genre.localeCompare(b.genre) || a.path.localeCompare(b.path),
    );
    for (const track of ordered) {
      if (looseOnly && (track.path.includes("/") || track.genre === NO_GENRE)) continue;
      const target = folderFor(track.genre);
      if (track.path.toLowerCase().startsWith(`${target.toLowerCase()}/`)) continue;
      const name = baseOf(track.path);
      const dot = name.lastIndexOf(".");
      let to = `${target}/${name}`;
      for (let n = 2; taken.has(to.toLowerCase()) || (await exists(folder, to)); n++) {
        to = `${target}/${name.slice(0, dot)} (${n})${name.slice(dot)}`;
      }
      taken.add(to.toLowerCase());
      moves.push({ trackId: track.id, from: track.path, to });
    }
    return { planId: digest(JSON.stringify([folder.name, looseOnly, moves])), moves };
  }

  async function organizeFiles(folder: Folder, planId: string | null, looseOnly: boolean) {
    const plan = await planMoves(folder, looseOnly);
    if (planId !== null && plan.planId !== planId) {
      throw new ApiError({
        code: "plan_changed",
        message: "The library changed since this preview. Check the new one first.",
        params: {},
      });
    }
    const errors: FileProblem[] = [];
    const done: { file: string; folder: string }[] = [];
    // A new organize replaces what the last undo would have put back.
    undo = [];
    for (const [index, move] of plan.moves.entries()) {
      if (cancelled) break;
      progress("organize", index, plan.moves.length, baseOf(move.from));
      const newFolder = !(await foldersIn(folder)).some(
        (name) => name.toLowerCase() === parentOf(move.to).toLowerCase(),
      );
      undo.push({ id: move.trackId, from: move.from, to: move.to, newFolder });
      await setItem(UNDO_KEY, undo);
      try {
        await moveFile(folder, move.from, move.to);
      } catch (error) {
        undo.pop();
        errors.push({
          file: baseOf(move.from),
          code: "os",
          message: error instanceof Error ? error.message : String(error),
        });
        continue;
      }
      tracks = tracks.map((track) => (track.id === move.trackId ? moved(track, move.to) : track));
      done.push({ file: baseOf(move.from), folder: parentOf(move.to) });
      for (const extension of SIDECAR_EXT) {
        const from = move.from.replace(/\.[^.]+$/, extension);
        const to = move.to.replace(/\.[^.]+$/, extension);
        if ((await exists(folder, from)) && !(await exists(folder, to))) {
          undo.push({ id: null, from, to, newFolder: false });
          await setItem(UNDO_KEY, undo);
          await moveFile(folder, from, to).catch(() => undo.pop());
        }
      }
      await removeEmptyFolders(folder, parentOf(move.from));
    }
    await setItem(UNDO_KEY, undo);
    await save();
    return { moved: done.length, errors, moves: done };
  }

  async function undoFiles(folder: Folder) {
    if (undo.length === 0) {
      throw new ApiError({
        code: "nothing_to_undo",
        message: "There is nothing to undo.",
        params: {},
      });
    }
    const errors: FileProblem[] = [];
    const failed: UndoEntry[] = [];
    let restored = 0;
    const entries = [...undo].reverse();
    for (const [index, entry] of entries.entries()) {
      progress("undo", index, entries.length, baseOf(entry.from));
      if (!(await exists(folder, entry.to))) {
        if (await exists(folder, entry.from)) continue; // never moved, or already back
        errors.push({
          file: baseOf(entry.to),
          code: "gone",
          message: "no longer where it was moved to",
        });
        failed.unshift(entry);
        continue;
      }
      try {
        await moveFile(folder, entry.to, entry.from);
      } catch (error) {
        errors.push({
          file: baseOf(entry.to),
          code: "os",
          message: error instanceof Error ? error.message : String(error),
        });
        failed.unshift(entry);
        continue;
      }
      if (entry.id !== null) {
        tracks = tracks.map((track) => (track.id === entry.id ? moved(track, entry.from) : track));
        restored += 1;
      }
    }
    // Only folders that organizing created, and only once they are empty.
    for (const entry of entries)
      if (entry.newFolder) await removeEmptyFolders(folder, parentOf(entry.to));
    undo = failed;
    await setItem(UNDO_KEY, undo);
    await save();
    return { restored, errors };
  }

  async function driveAllowed(): Promise<Folder> {
    await ready;
    const drive = usb;
    if (drive && (await drive.queryPermission({ mode: "readwrite" })) !== "granted") {
      await drive.requestPermission({ mode: "readwrite" });
    }
    if (!drive || (await drive.queryPermission({ mode: "readwrite" })) !== "granted") {
      throw new ApiError({
        code: "drive_gone",
        message: "That drive is no longer connected.",
        params: {},
      });
    }
    return drive;
  }

  const driveOf = (drive: Folder, folder: Folder | null) => ({
    serial: "picked",
    label: drive.name,
    root: drive.name,
    fileSystem: "",
    free: -1,
    dest: `${drive.name}/${folder?.name ?? ""}`,
  });

  /** Compares the music folder with its copy on the drive. Touches nothing. */
  async function planExport(folder: Folder, drive: Folder) {
    const inside =
      (await folder.isSameEntry(drive)) ||
      (await folder.resolve(drive)) !== null ||
      (await drive.resolve(folder)) !== null;
    if (inside) {
      throw new ApiError({
        code: "copy_inside",
        message: "The copy cannot be inside the music folder, nor the other way around.",
        params: {},
      });
    }
    let dest: Folder | null = null;
    try {
      dest = (await drive.getDirectoryHandle(folder.name)) as Folder;
    } catch {
      // Nothing copied yet.
    }
    const exported = (await getItem<Exported>(exportedKey(drive))) ?? {};
    const copy: { path: string; size: number; status: "new" | "changed" }[] = [];
    const known = new Set<string>();
    let same = 0;
    let needed = 0;
    for await (const [path, handle] of walk(folder, "", EXPORTED_EXT)) {
      known.add(path.toLowerCase());
      const file = await handle.getFile();
      let target: File | null = null;
      try {
        if (dest) target = await (await fileHandleAt(dest, path)).getFile();
      } catch {
        target = null;
      }
      if (!target) {
        copy.push({ path, size: file.size, status: "new" });
        needed += file.size;
        continue;
      }
      const record = exported[path];
      const gap = Math.abs(file.lastModified - target.lastModified);
      // FAT32 keeps time in 2 second steps, and may be an hour off after a clock change.
      const unchanged =
        record?.modified === file.lastModified || gap <= 2000 || Math.abs(gap - 3_600_000) <= 2000;
      if (target.size === file.size && unchanged) same += 1;
      else {
        copy.push({ path, size: file.size, status: "changed" });
        needed += Math.max(0, file.size - target.size);
      }
    }
    let extra = 0;
    if (dest) for await (const [path] of walk(dest)) if (!known.has(path.toLowerCase())) extra += 1;
    copy.sort((a, b) => a.path.toLowerCase().localeCompare(b.path.toLowerCase()));
    return {
      copy,
      same,
      bytes: copy.reduce((total, item) => total + item.size, 0),
      needed,
      // A website cannot see a drive's free space: the copy says so if it runs out.
      free: -1,
      fits: true,
      tooBig: [] as string[],
      extra,
    };
  }

  async function exportFiles(folder: Folder, drive: Folder) {
    const plan = await planExport(folder, drive);
    const dest = (await drive.getDirectoryHandle(folder.name, { create: true })) as Folder;
    const exported = (await getItem<Exported>(exportedKey(drive))) ?? {};
    const errors: FileProblem[] = [];
    let copied = 0;
    let bytes = 0;
    for (const [index, item] of plan.copy.entries()) {
      if (cancelled) break;
      progress("export", index, plan.copy.length, item.path);
      try {
        const source = await fileAt(folder, item.path);
        const target = await (
          await dirAt(dest, parentOf(item.path), true)
        ).getFileHandle(baseOf(item.path), { create: true });
        // The browser writes to a temporary file and only gives it the name once complete.
        const writable = await target.createWritable();
        await writable.write(source);
        await writable.close();
        exported[item.path] = { size: source.size, modified: source.lastModified };
        copied += 1;
        bytes += item.size;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (error instanceof DOMException && error.name === "QuotaExceededError") {
          errors.push({ file: item.path, code: "no_space", message: "the drive is full" });
          break;
        }
        errors.push({ file: item.path, code: "os", message });
      }
      if (index % 10 === 9) await setItem(exportedKey(drive), exported);
    }
    await setItem(exportedKey(drive), exported);
    return { copied, bytes, errors, dest: `${drive.name}/${folder.name}` };
  }

  /** Runs a task in the background; the interface follows it through `job()`. */
  function start<K extends Job["kind"] & string>(kind: K, work: () => Promise<unknown>): Job {
    cancelled = false;
    const id = job.id + 1;
    job = {
      id,
      status: "running",
      kind,
      done: 0,
      total: 0,
      current: "",
      result: null,
      error: null,
    };
    void work().then(
      (result) => {
        job = cancelled
          ? { ...job, id, status: "cancelled", kind, result: null, error: null }
          : ({ ...job, id, status: "done", kind, done: job.total, result, error: null } as Job);
      },
      (error: unknown) => {
        const problem =
          error instanceof ApiError
            ? error.problem
            : {
                code: "",
                message: error instanceof Error ? error.message : String(error),
                params: {},
              };
        job = { ...job, id, status: "failed", kind, result: null, error: problem };
      },
    );
    return job;
  }

  return {
    library,
    job: async () => job,
    cancel: async () => {
      cancelled = true;
      return job;
    },
    scan: async () => start("scan", async () => scanFolder(await allowed())),
    analyze: async () => start("analyze", async () => analyzeMissing(await allowed())),
    updateTrack: async (id, changes) => {
      await ready;
      tracks = tracks.map((track) => {
        if (track.id !== id) return track;
        const next = { ...track, ...changes } as Stored;
        if (changes.energy !== undefined) {
          next.energyUser = changes.energy;
          next.energy = changes.energy ?? track.energyAn;
          next.energyEstimated = changes.energy === null && track.energyAn !== null;
        }
        if (changes.genre !== undefined) {
          const genre = changes.genre.trim();
          next.genre = genre ? safeFolder(genre) : autoGenre(track.genreTag, track.folder);
          next.genreManual = genre !== "";
        }
        next.inPlace = inFolderOf(track.folder, next.genre);
        return next;
      });
      await save();
      return library();
    },
    organizePlan: async () => planMoves(await allowed(), false),
    organize: async (planId) =>
      start("organize", async () => organizeFiles(await allowed(), planId, false)),
    organizeLoose: async () =>
      start("organize", async () => organizeFiles(await allowed(), null, true)),
    undoOrganize: async () => start("undo", async () => undoFiles(await allowed())),
    drives: async () => {
      await ready;
      return usb ? [driveOf(usb, root)] : [];
    },
    exportPlan: async () => planExport(await allowed(), await driveAllowed()),
    export: async () =>
      start("export", async () => exportFiles(await allowed(), await driveAllowed())),
    pickDrive: async () => {
      if (!window.showDirectoryPicker) return false;
      try {
        usb = await window.showDirectoryPicker({ id: "usb", mode: "readwrite" });
        await setItem(USB_KEY, usb);
        return true;
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") return false;
        throw error;
      }
    },
    browse: async () => {
      if (!window.showDirectoryPicker) {
        throw new ApiError({
          code: "browser_unsupported",
          message: "This browser cannot open folders. Use Chrome or Edge on a computer.",
          params: {},
        });
      }
      try {
        await ready;
        const folder = await window.showDirectoryPicker({ id: "music", mode: "readwrite" });
        // Another folder is another library.
        if (root && !(await root.isSameEntry(folder))) {
          tracks = [];
          await save();
        }
        root = folder;
        await setItem(ROOT_KEY, folder);
        return folder.name;
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") return null;
        throw error;
      }
    },
    audioUrl: () => null,
    coverUrl: () => null,
    file: async (track) => fileAt(await allowed(), track.path),
    cover: async (track) => {
      const file = await fileAt(await allowed(), track.path);
      const { common } = await parseBlob(file, { duration: false });
      const picture =
        common.picture?.find((p) => /front/i.test(p.type ?? "")) ?? common.picture?.[0];
      return picture ? new Blob([new Uint8Array(picture.data)], { type: picture.format }) : null;
    },
  };
}
