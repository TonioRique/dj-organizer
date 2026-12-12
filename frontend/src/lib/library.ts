import { compatibleKeys, moveBetween, parseKey, type CamelotKey, type Move } from "./camelot";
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

/** BPM as shown: whole numbers, .5 and up rounds up. The matching rules keep the decimals. */
export function roundBpm(bpm: number): number {
  return Math.round(bpm);
}

/** What a dragged suggestion or library row carries: the track's id. Only the decks take it. */
export const TRACK_DRAG = "application/x-dj-organizer-track";

/** BPM further apart than this, in percent, does not mix without a pitch change. */
export const BPM_RANGE = 6;
/** An "almost" match may be this far in BPM, in percent. */
export const NEAR_BPM_RANGE = 10;
export const MAX_SUGGESTIONS = 3;

/**
 * How one key leads to the next. Beyond the compatible moves, the "almost" ones: two steps
 * around the wheel, or one step while changing between minor and major (a diagonal).
 */
export type Fit = Move | "twoUp" | "twoDown" | "diagonal";

export type Suggestion = {
  track: Track;
  /** How its key relates to the deck's. */
  move: Fit;
  /** Its BPM against the deck's, in percent. */
  bpmDiff: number;
  /** Not a clean match: shown only when nothing matches cleanly. */
  near: boolean;
};

type Match = { move: Fit; bpmDiff: number; near: boolean; cost: number };

function farMove(from: string, to: string): Fit | null {
  const a = parseKey(from);
  const b = parseKey(to);
  if (!a || !b) return null;
  const step = (b.number - a.number + 12) % 12;
  if (a.mode === b.mode) return step === 2 ? "twoUp" : step === 10 ? "twoDown" : null;
  return step === 1 || step === 11 ? "diagonal" : null;
}

/**
 * How well `next` follows `from`, or null when it does not mix even nearly. The cost puts
 * the best first: the same key, then the compatible keys, then the almost ones, and within
 * each the closest BPM.
 */
export function matchBetween(from: Track, next: Track): Match | null {
  if (!from.key || !next.key || from.bpm === null || next.bpm === null) return null;
  const bpmDiff = ((next.bpm - from.bpm) / from.bpm) * 100;
  const distance = Math.abs(bpmDiff);
  if (distance > NEAR_BPM_RANGE + 1e-9) return null;
  const close = moveBetween(from.key as CamelotKey, next.key as CamelotKey);
  const move = close ?? farMove(from.key, next.key);
  if (!move) return null;
  const near = !close || distance > BPM_RANGE + 1e-9;
  const keyCost = move === "same" ? 0 : close ? 1 : 2;
  return { move, bpmDiff, near, cost: (near ? 3 : 0) + keyCost + distance / NEAR_BPM_RANGE };
}

/**
 * What mixes with the track on the deck: the same key, one step around the wheel or the
 * relative key, at most 6 % away in BPM. Same key first, then the neighbours, each by the
 * closest energy. When none does, the closest "almost" ones, best first. At most three;
 * the deck's own track is never one of them.
 */
export function suggestionsFor(tracks: Track[], deck: Track | null): Suggestion[] {
  if (!deck) return [];
  const clean: Suggestion[] = [];
  const near: (Suggestion & { cost: number })[] = [];
  for (const track of tracks) {
    if (track.id === deck.id) continue;
    const match = matchBetween(deck, track);
    if (!match) continue;
    const suggestion = { track, move: match.move, bpmDiff: match.bpmDiff, near: match.near };
    if (match.near) near.push({ ...suggestion, cost: match.cost });
    else clean.push(suggestion);
  }
  if (clean.length === 0) {
    return near
      .sort((a, b) => a.cost - b.cost || a.track.title.localeCompare(b.track.title))
      .slice(0, MAX_SUGGESTIONS)
      .map(({ track, move, bpmDiff }) => ({ track, move, bpmDiff, near: true }));
  }
  const energyGap = (track: Track) =>
    deck.energy === null || track.energy === null ? 99 : Math.abs(track.energy - deck.energy);
  return clean
    .sort(
      (a, b) =>
        Number(a.move !== "same") - Number(b.move !== "same") ||
        energyGap(a.track) - energyGap(b.track) ||
        Math.abs(a.bpmDiff) - Math.abs(b.bpmDiff) ||
        a.track.title.localeCompare(b.track.title),
    )
    .slice(0, MAX_SUGGESTIONS);
}

/** A track in a set order, and whether it mixes with the one before it. */
export type SetStep = { track: Track; fits: "clean" | "near" | "break" };

/**
 * Orders the tracks into a set where each one mixes with the one before, as far as the
 * library allows. Each step picks among the few best matches at random, so every run
 * gives another set. When nothing left mixes, the set goes on from a random track, marked
 * as a break. Tracks without a key or a BPM come last.
 */
export function setOrder(
  tracks: Track[],
  start: Track | null,
  random: () => number = Math.random,
): SetStep[] {
  const playable = tracks.filter((track) => track.key && track.bpm !== null);
  const rest = tracks.filter((track) => !track.key || track.bpm === null);
  const left = new Set(playable);
  const pickAny = () => [...left][Math.floor(random() * left.size)]!;
  const steps: SetStep[] = [];
  let current = start && left.has(start) ? start : left.size > 0 ? pickAny() : null;
  if (current) {
    left.delete(current);
    steps.push({ track: current, fits: "clean" });
  }
  while (current && left.size > 0) {
    const from: Track = current;
    const options = [...left]
      .map((track) => ({ track, match: matchBetween(from, track) }))
      .filter((option): option is { track: Track; match: Match } => option.match !== null)
      .sort((a, b) => a.match.cost - b.match.cost);
    if (options.length === 0) {
      current = pickAny();
      steps.push({ track: current, fits: "break" });
    } else {
      // Mostly the best, sometimes the second or third: a set that varies but still flows.
      const roll = random();
      const option = options[roll < 0.6 ? 0 : roll < 0.85 ? 1 : 2] ?? options[0]!;
      current = option.track;
      steps.push({ track: current, fits: option.match.near ? "near" : "clean" });
    }
    left.delete(current);
  }
  return [...steps, ...rest.map((track) => ({ track, fits: "break" as const }))];
}

/** The same numbers every time for one seed: a set order can be redone after a filter. */
export function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}
