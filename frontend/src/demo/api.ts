import type { CamelotKey } from "../lib/camelot";
import { fileNameOf, folderOf } from "../lib/library";
import type { Api, Drive, ExportPlan, Job, Move, Track } from "../lib/types";
import { ApiError } from "../api/http";
import { demoCover } from "./covers";
import { sampleDrives, sampleTracks } from "./sample-library";

const STORAGE_KEY = "dj-organizer:demo:v3";

export type DemoDrive = Drive & { files: Record<string, number> };
type State = { tracks: Track[]; drives: DemoDrive[]; lastMoves: Move[] };

const freshState = (): State => ({
  tracks: sampleTracks(),
  drives: sampleDrives(),
  lastMoves: [],
});

function load(): State {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    return saved ? (JSON.parse(saved) as State) : freshState();
  } catch {
    return freshState();
  }
}

export function resetDemo(): void {
  localStorage.removeItem(STORAGE_KEY);
}

const place = (track: Track): Track => ({
  ...track,
  inPlace: folderOf(track.path) === track.genre,
});

/** Stand-in for audio analysis: made up, but the same every time for the same track. */
function analyzed(track: Track): Track {
  let hash = 0;
  for (const char of track.id + track.title) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  const bpmDetected = track.bpm ?? 120 + (hash % 14);
  const keyDetected =
    track.key ?? (`${(hash % 12) + 1}${hash % 2 === 0 ? "A" : "B"}` as CamelotKey);
  return { ...track, bpm: bpmDetected, bpmDetected, key: keyDetected, keyDetected };
}

function planExport(tracks: Track[], drive: DemoDrive): ExportPlan {
  const plan = { copy: [] as ExportPlan["copy"], same: 0, needed: 0 };
  for (const { path, sizeBytes: size } of tracks) {
    const existing = drive.files[path];
    if (existing === size) plan.same += 1;
    else {
      plan.copy.push({ path, size, status: existing === undefined ? "new" : "changed" });
      plan.needed += size - (existing ?? 0);
    }
  }
  const inLibrary = new Set(tracks.map((track) => track.path));
  return {
    ...plan,
    bytes: plan.copy.reduce((total, item) => total + item.size, 0),
    free: drive.free,
    fits: plan.needed <= drive.free,
    tooBig: [],
    extra: Object.keys(drive.files).filter((path) => !inLibrary.has(path)).length,
  };
}

/**
 * The same API as the Python backend over fictional tracks kept in this browser. It runs the
 * public demo and the interface tests. With `stepMs` at 0, tasks finish at once.
 */
export function createDemoApi(stepMs = 60): Api {
  let state = load();
  let job: Job = {
    id: 0, status: "idle", kind: null, done: 0, total: 0, current: "", result: null, error: null,
  }; // prettier-ignore
  let timer: ReturnType<typeof setInterval> | undefined;

  function save(changes: Partial<State>) {
    state = { ...state, ...changes };
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Private mode or a full quota: the demo still works, it just forgets on reload.
    }
  }

  const library = () => ({
    root: "C:\\Music\\DJ Library",
    tracks: state.tracks,
    genres: [...new Set(sampleTracks().map((track) => track.genre))].sort(),
    undoable: state.lastMoves.length,
  });

  function move(moves: Move[]) {
    const destination = new Map(moves.map((m) => [m.trackId, m.to]));
    return state.tracks.map((track) =>
      place({ ...track, path: destination.get(track.id) ?? track.path }),
    );
  }

  function planMoves(): Move[] {
    return state.tracks
      .filter((track) => !track.inPlace)
      .map((track) => ({
        trackId: track.id,
        from: track.path,
        to: `${track.genre}/${fileNameOf(track.path)}`,
      }));
  }

  type Done = Extract<Job, { status: "done" }>;
  function start<K extends Done["kind"]>(
    kind: K,
    total: number,
    finish: () => Extract<Done, { kind: K }>["result"],
  ): Job {
    const base = { id: job.id + 1, total, current: "" };
    const complete = () => {
      clearInterval(timer);
      job = { ...base, status: "done", kind, done: total, result: finish(), error: null } as Job;
    };
    if (stepMs === 0 || total === 0) {
      complete();
      return job;
    }
    let done = 0;
    job = { ...base, status: "running", kind, done, result: null, error: null };
    timer = setInterval(() => {
      done += 1;
      if (done >= total) complete();
      else job = { ...base, status: "running", kind, done, result: null, error: null };
    }, stepMs);
    return job;
  }

  function driveBy(serial: string): DemoDrive {
    const drive = state.drives.find((d) => d.serial === serial);
    if (!drive) {
      throw new ApiError({
        code: "drive_gone",
        message: "That drive is no longer connected.",
        params: {},
      });
    }
    return drive;
  }

  return {
    library: async () => library(),
    job: async () => job,
    cancel: async () => {
      clearInterval(timer);
      if (job.status === "running") job = { ...job, status: "cancelled" };
      return job;
    },
    scan: async () => {
      const total = state.tracks.length;
      return start("scan", total, () => ({
        total, added: 0, updated: total, moved: 0, removed: 0,
      })); // prettier-ignore
    },
    analyze: async () => {
      const missing = state.tracks.filter((t) => t.bpm === null || t.key === null);
      return start("analyze", missing.length * 8, () => {
        const ids = new Set(missing.map((track) => track.id));
        save({ tracks: state.tracks.map((t) => (ids.has(t.id) ? analyzed(t) : t)) });
        return { total: ids.size, analyzed: ids.size, errors: [] };
      });
    },
    updateTrack: async (id, changes) => {
      const original = sampleTracks().find((track) => track.id === id);
      save({
        tracks: state.tracks.map((track) => {
          if (track.id !== id) return track;
          const next = { ...track, ...changes };
          if (changes.energy !== undefined) {
            next.energy = changes.energy ?? original?.energy ?? null;
            next.energyEstimated = changes.energy === null;
          }
          if (changes.genre !== undefined) {
            next.genre = changes.genre.trim() || (original?.genre ?? track.genre);
            next.genreManual = changes.genre.trim() !== "";
          }
          return place(next);
        }),
      });
      return library();
    },
    organizePlan: async () => ({ planId: "demo", moves: planMoves() }),
    organize: async () => {
      const moves = planMoves();
      return start("organize", moves.length, () => {
        save({ tracks: move(moves), lastMoves: moves });
        return { moved: moves.length, errors: [] };
      });
    },
    organizeLoose: async () => {
      const moves = planMoves().filter(
        (m) => !m.from.includes("/") && !m.to.startsWith("Unknown Genre/"),
      );
      return start("organize", moves.length, () => {
        save({ tracks: move(moves), lastMoves: moves });
        return {
          moved: moves.length,
          errors: [],
          moves: moves.map((m) => ({
            file: m.from,
            folder: m.to.slice(0, m.to.lastIndexOf("/")),
          })),
        };
      });
    },
    undoOrganize: async () => {
      const moves = state.lastMoves;
      return start("undo", moves.length, () => {
        const back = moves.map((m) => ({ ...m, from: m.to, to: m.from }));
        save({ tracks: move(back), lastMoves: [] });
        return { restored: moves.length, errors: [] };
      });
    },
    drives: async () => state.drives,
    exportPlan: async (serial) => planExport(state.tracks, driveBy(serial)),
    export: async (serial) => {
      const drive = driveBy(serial);
      const plan = planExport(state.tracks, drive);
      return start("export", plan.copy.length, () => {
        const files = { ...drive.files };
        for (const item of plan.copy) files[item.path] = item.size;
        const updated = { ...drive, files, free: drive.free - plan.needed };
        save({ drives: state.drives.map((d) => (d.serial === serial ? updated : d)) });
        return { copied: plan.copy.length, bytes: plan.bytes, errors: [], dest: drive.dest };
      });
    },
    // The fictional tracks have no files: the player makes a loop in their key and tempo.
    audioUrl: () => null,
    browse: null,
    coverUrl: (track) => demoCover(Number.parseInt(track.id.slice(1), 10) - 1),
  };
}
