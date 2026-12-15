import { parseBlob } from "music-metadata";
import { ApiError } from "../api/http";
import type { CamelotKey } from "../lib/camelot";
import type { Api, FileProblem, Job, Track } from "../lib/types";
import { autoGenre, folderKey, safeFolder } from "./genres";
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
const SKIP_DIRS = new Set(["system volume information", "$recycle.bin"]);
const ROOT_KEY = "root";
const TRACKS_KEY = "tracks";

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

async function* walk(folder: Folder, prefix = ""): AsyncGenerator<[string, FileSystemFileHandle]> {
  for await (const entry of folder.values()) {
    if (entry.name.startsWith(".")) continue;
    const path = prefix + entry.name;
    if (entry.kind === "directory") {
      if (!SKIP_DIRS.has(entry.name.toLowerCase())) yield* walk(entry as Folder, `${path}/`);
    } else if (AUDIO_EXT.has(extOf(entry.name))) {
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
  const ready = Promise.all([getItem<Folder>(ROOT_KEY), getItem<Stored[]>(TRACKS_KEY)]).then(
    ([folder, saved]) => {
      root = folder ?? null;
      tracks = saved ?? [];
    },
  );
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
      undoable: 0,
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

  /** Runs a task in the background; the interface follows it through `job()`. */
  function start<K extends "scan" | "analyze">(kind: K, work: () => Promise<unknown>): Job {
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

  const notYet = (what: string) =>
    Promise.reject(
      new ApiError({
        code: "web_not_yet",
        message: `${what} is not in the website yet.`,
        params: {},
      }),
    );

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
    organizePlan: () => notYet("Organizing"),
    organize: () => notYet("Organizing"),
    organizeLoose: () => notYet("Organizing"),
    undoOrganize: () => notYet("Organizing"),
    drives: async () => [],
    exportPlan: () => notYet("Exporting"),
    export: () => notYet("Exporting"),
    browse: async () => {
      if (!window.showDirectoryPicker) return null;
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
