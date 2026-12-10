import { compatibleKeys, type CamelotKey } from "./camelot";
import type { Drive, Track } from "./types";

export type Filters = {
  query: string;
  genre: string | null;
  bpmMin: number | null;
  bpmMax: number | null;
  /** Show only tracks that mix harmonically with this key. */
  compatibleWith: CamelotKey | null;
  energyMin: number | null;
};

export const EMPTY_FILTERS: Filters = {
  query: "",
  genre: null,
  bpmMin: null,
  bpmMax: null,
  compatibleWith: null,
  energyMin: null,
};

function normalize(text: string): string {
  return text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
}

export function filterTracks(tracks: Track[], filters: Filters): Track[] {
  const query = normalize(filters.query.trim());
  const compatible = filters.compatibleWith ? compatibleKeys(filters.compatibleWith) : null;

  return tracks.filter((track) => {
    if (query) {
      const haystack = normalize(`${track.title} ${track.artist} ${track.vibe} ${track.genre}`);
      if (!haystack.includes(query)) return false;
    }
    if (filters.genre && track.genre !== filters.genre) return false;
    if (filters.bpmMin !== null && (track.bpm === null || track.bpm < filters.bpmMin)) return false;
    if (filters.bpmMax !== null && (track.bpm === null || track.bpm > filters.bpmMax)) return false;
    if (compatible && (track.key === null || !compatible.has(track.key))) return false;
    if (filters.energyMin !== null && track.energy < filters.energyMin) return false;
    return true;
  });
}

export type SortKey = "bpm" | "key" | "energy" | "title" | "genre";
export type Sort = { key: SortKey; direction: "asc" | "desc" };

function keyOrder(track: Track): number {
  if (!track.key) return Number.POSITIVE_INFINITY;
  const number = Number.parseInt(track.key, 10);
  return number * 2 + (track.key.endsWith("B") ? 1 : 0);
}

export function sortTracks(tracks: Track[], sort: Sort): Track[] {
  const factor = sort.direction === "asc" ? 1 : -1;
  const value = (track: Track): number | string => {
    switch (sort.key) {
      case "bpm":
        return track.bpm ?? Number.POSITIVE_INFINITY;
      case "key":
        return keyOrder(track);
      case "energy":
        return track.energy;
      case "title":
        return normalize(track.title);
      case "genre":
        return normalize(track.genre);
    }
  };

  return [...tracks].sort((a, b) => {
    const left = value(a);
    const right = value(b);
    // Tracks with no value stay at the bottom in both directions.
    if (left === Number.POSITIVE_INFINITY && right !== Number.POSITIVE_INFINITY) return 1;
    if (right === Number.POSITIVE_INFINITY && left !== Number.POSITIVE_INFINITY) return -1;
    if (left < right) return -1 * factor;
    if (left > right) return 1 * factor;
    return a.title.localeCompare(b.title);
  });
}

export function genresOf(tracks: Track[]): string[] {
  return [...new Set(tracks.map((track) => track.genre))].sort((a, b) => a.localeCompare(b));
}

export function countByKey(tracks: Track[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const track of tracks) {
    if (track.key) counts.set(track.key, (counts.get(track.key) ?? 0) + 1);
  }
  return counts;
}

export function folderOf(path: string): string {
  const index = path.lastIndexOf("/");
  return index === -1 ? "" : path.slice(0, index);
}

export function fileNameOf(path: string): string {
  return path.slice(path.lastIndexOf("/") + 1);
}

export type Move = { trackId: string; from: string; to: string };

/** Where each file goes so that every genre has its own folder. Files already in place are left out. */
export function planOrganize(tracks: Track[]): Move[] {
  return tracks
    .map((track) => ({ trackId: track.id, from: track.path, to: `${track.genre}/${fileNameOf(track.path)}` }))
    .filter((move) => move.from !== move.to)
    .sort((a, b) => a.to.localeCompare(b.to));
}

export function applyMoves(tracks: Track[], moves: Move[]): Track[] {
  const destination = new Map(moves.map((move) => [move.trackId, move.to]));
  return tracks.map((track) => {
    const to = destination.get(track.id);
    return to ? { ...track, path: to } : track;
  });
}

export function reverseMoves(moves: Move[]): Move[] {
  return moves.map((move) => ({ trackId: move.trackId, from: move.to, to: move.from }));
}

export type ExportStatus = "new" | "changed" | "same";
export type ExportItem = { path: string; sizeKb: number; status: ExportStatus };

export type ExportPlan = {
  items: ExportItem[];
  toCopyKb: number;
  fitsOnDrive: boolean;
};

/** Compares the library with what is on the drive. Nothing on the drive is ever deleted. */
export function planExport(tracks: Track[], drive: Drive): ExportPlan {
  const items = tracks
    .map<ExportItem>((track) => {
      const existing = drive.files[track.path];
      const status: ExportStatus =
        existing === undefined ? "new" : existing === track.sizeKb ? "same" : "changed";
      return { path: track.path, sizeKb: track.sizeKb, status };
    })
    .sort((a, b) => a.path.localeCompare(b.path));

  // A changed file replaces the old copy, so it only needs the difference in size.
  const toCopyKb = items.reduce((total, item) => {
    if (item.status === "new") return total + item.sizeKb;
    if (item.status === "changed") return total + Math.max(0, item.sizeKb - (drive.files[item.path] ?? 0));
    return total;
  }, 0);

  return { items, toCopyKb, fitsOnDrive: toCopyKb <= drive.freeKb };
}

export function applyExport(drive: Drive, plan: ExportPlan): Drive {
  const files = { ...drive.files };
  for (const item of plan.items) files[item.path] = item.sizeKb;
  return { ...drive, files, freeKb: drive.freeKb - plan.toCopyKb };
}

/**
 * Stand-in for audio analysis in the demo: a stable value per track, so the same
 * track always gets the same result. The desktop app reads the audio instead.
 */
export function detectFor(track: Track): Pick<Track, "bpm" | "key"> {
  let hash = 0;
  for (const char of track.id + track.title) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  const number = (hash % 12) + 1;
  const mode = hash % 2 === 0 ? "A" : "B";
  return {
    bpm: track.bpm ?? 120 + (hash % 14),
    key: track.key ?? (`${number}${mode}` as CamelotKey),
  };
}

export function formatSize(kb: number): string {
  if (kb >= 1_000_000) return `${(kb / 1_000_000).toFixed(1)} GB`;
  if (kb >= 1_000) return `${(kb / 1_000).toFixed(1)} MB`;
  return `${kb} KB`;
}
