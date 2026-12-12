import { compatibleKeys, moveBetween, type CamelotKey, type Move } from "./camelot";
import type { Track } from "./types";

export type Filters = {
  query: string;
  genre: string | null;
  bpmMin: number | null;
  bpmMax: number | null;
  /** Show only tracks that mix harmonically with this key. */
  compatibleWith: CamelotKey | null;
  energyMin: number | null;
  /** Show only tracks that still miss a BPM, a key or an energy. */
  notAnalyzed: boolean;
};

export const EMPTY_FILTERS: Filters = {
  query: "",
  genre: null,
  bpmMin: null,
  bpmMax: null,
  compatibleWith: null,
  energyMin: null,
  notAnalyzed: false,
};

function normalize(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();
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
    if (filters.energyMin !== null && (track.energy === null || track.energy < filters.energyMin))
      return false;
    if (filters.notAnalyzed && !needsAnalysis(track)) return false;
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
        return track.energy ?? Number.POSITIVE_INFINITY;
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

export function folderOf(path: string): string {
  const index = path.lastIndexOf("/");
  return index === -1 ? "" : path.slice(0, index);
}

export function fileNameOf(path: string): string {
  return path.slice(path.lastIndexOf("/") + 1);
}

/** Still missing a value, and not a file whose analysis already failed. */
export function needsAnalysis(track: Track): boolean {
  return (
    track.analysisError === null &&
    (track.bpm === null || track.key === null || track.energy === null)
  );
}

/** BPM further apart than this, in percent, does not mix without a pitch change. */
export const BPM_RANGE = 6;
export const MAX_SUGGESTIONS = 3;

export type Suggestion = {
  track: Track;
  /** How its key relates to the deck's. */
  move: Move;
  /** Its BPM against the deck's, in percent. */
  bpmDiff: number;
};

/**
 * What mixes with the track on the deck: the same key, one step around the wheel or the
 * relative key, at most 6 % away in BPM. Same key first, then the neighbours, each by the
 * closest energy. At most three; the deck's own track is never one of them.
 */
export function suggestionsFor(tracks: Track[], deck: Track | null): Suggestion[] {
  if (!deck?.key || deck.bpm === null) return [];
  const result: Suggestion[] = [];
  for (const track of tracks) {
    if (track.id === deck.id || !track.key || track.bpm === null) continue;
    const move = moveBetween(deck.key, track.key);
    if (!move) continue;
    const bpmDiff = ((track.bpm - deck.bpm) / deck.bpm) * 100;
    if (Math.abs(bpmDiff) > BPM_RANGE + 1e-9) continue;
    result.push({ track, move, bpmDiff });
  }
  const energyGap = (track: Track) =>
    deck.energy === null || track.energy === null ? 99 : Math.abs(track.energy - deck.energy);
  return result
    .sort(
      (a, b) =>
        Number(a.move !== "same") - Number(b.move !== "same") ||
        energyGap(a.track) - energyGap(b.track) ||
        Math.abs(a.bpmDiff) - Math.abs(b.bpmDiff) ||
        a.track.title.localeCompare(b.track.title),
    )
    .slice(0, MAX_SUGGESTIONS);
}
