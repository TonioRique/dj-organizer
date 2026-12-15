import type { CamelotKey } from "./camelot";

export type Role = "warm-up" | "build" | "peak" | "closer";

export const ROLES: Role[] = ["warm-up", "build", "peak", "closer"];

export type Track = {
  id: string;
  title: string;
  artist: string;
  /** Null until it is read from the tags or detected from the audio. */
  bpm: number | null;
  key: CamelotKey | null;
  /** What the audio analysis heard, also when the file's own tag is the value in use. */
  bpmDetected: number | null;
  keyDetected: CamelotKey | null;
  /** 1 (calm) to 10 (peak time). */
  energy: number | null;
  /** True while the energy comes from the audio and not from the user. */
  energyEstimated: boolean;
  genre: string;
  genreManual: boolean;
  vibe: string;
  role: Role | null;
  /** Path inside the music folder, with forward slashes: "Unsorted/track.mp3". */
  path: string;
  sizeBytes: number;
  /** Length in seconds, from the file. Null when it could not be read. */
  duration: number | null;
  /** Why the last analysis of this very file failed (a problem code); null when it did not. */
  analysisError: string | null;
  /** Whether the file is in the folder of its genre. */
  inPlace: boolean;
};

export type TrackChanges = Partial<{
  energy: number | null;
  genre: string;
  vibe: string;
  role: Role | null;
}>;

export type Library = {
  /** The music folder, empty until the first scan. */
  root: string;
  tracks: Track[];
  /** Known genres, offered when correcting one. */
  genres: string[];
  /** How many files "Undo organize" would put back. */
  undoable: number;
};

export type Move = { trackId: string; from: string; to: string };
export type OrganizePlan = { planId: string; moves: Move[] };

export type Drive = {
  serial: string;
  label: string;
  root: string;
  fileSystem: string;
  /** Bytes free; -1 when unknown (a website cannot see it). */
  free: number;
  /** Folder on the drive that receives the copy. */
  dest: string;
};

export type ExportPlan = {
  copy: { path: string; size: number; status: "new" | "changed" }[];
  same: number;
  bytes: number;
  needed: number;
  free: number;
  fits: boolean;
  tooBig: string[];
  /** Tracks that are only on the drive. They are never deleted. */
  extra: number;
};

/**
 * A problem reported by the backend. `code` and `params` let the interface word it in the
 * language on screen; `message` is the English text, used when a code is not known here.
 */
export type Problem = { code: string; message: string; params: Record<string, unknown> };

/** Something that went wrong with one file while the task went on with the others. */
export type FileProblem = { file: string; code: string; message: string };

type JobResults = {
  scan: { total: number; added: number; updated: number; moved: number; removed: number };
  analyze: { total: number; analyzed: number; errors: FileProblem[] };
  /** `moves` says where each moved file went: its name and its folder under the music folder. */
  organize: { moved: number; errors: FileProblem[]; moves?: { file: string; folder: string }[] };
  undo: { restored: number; errors: FileProblem[] };
  export: { copied: number; bytes: number; errors: FileProblem[]; dest: string };
};
export type JobKind = keyof JobResults;

type JobBase = { id: number; done: number; total: number; current: string };
export type Job = JobBase &
  (
    | { status: "idle"; kind: null; result: null; error: null }
    | { status: "running" | "cancelled"; kind: JobKind; result: null; error: null }
    | { status: "failed"; kind: JobKind; result: null; error: Problem }
    | { [K in JobKind]: { status: "done"; kind: K; result: JobResults[K]; error: null } }[JobKind]
  );

/** What the interface needs, served by the Python backend or by the in-browser demo. */
export type Api = {
  library(): Promise<Library>;
  job(): Promise<Job>;
  cancel(): Promise<Job>;
  scan(folder: string): Promise<Job>;
  analyze(): Promise<Job>;
  updateTrack(id: string, changes: TrackChanges): Promise<Library>;
  organizePlan(): Promise<OrganizePlan>;
  organize(planId: string): Promise<Job>;
  /** Moves the files lying in the music folder itself into their genre folders, at once. */
  organizeLoose(): Promise<Job>;
  undoOrganize(): Promise<Job>;
  drives(): Promise<Drive[]>;
  exportPlan(serial: string): Promise<ExportPlan>;
  export(serial: string): Promise<Job>;
  /**
   * Opens the system's folder picker and gives the folder chosen, or null if cancelled.
   * Null when there is no picker (the demo runs in the browser alone).
   */
  browse: ((initial: string, title: string) => Promise<string | null>) | null;
  /** Where the browser can fetch the track's audio. Null when there is no file (the demo). */
  audioUrl(track: Track): string | null;
  /** The picture embedded in the file, if it has one; the address may also answer 404. */
  coverUrl(track: Track): string | null;
  /** The website reads the files itself: the track's file, when there is no `audioUrl`. */
  file?: (track: Track) => Promise<Blob>;
  /**
   * The website cannot list drives: the person picks the drive's folder once. True when a
   * folder was picked; absent where drives are found on their own.
   */
  pickDrive?: () => Promise<boolean>;
  /** The website's picture embedded in the file, when there is no `coverUrl`. */
  cover?: (track: Track) => Promise<Blob | null>;
};
