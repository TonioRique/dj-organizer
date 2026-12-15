import type { CamelotKey } from "../lib/camelot";

const CLASSIC: Record<string, string> = {
  "1A": "Abm", "2A": "Ebm", "3A": "Bbm", "4A": "Fm", "5A": "Cm", "6A": "Gm",
  "7A": "Dm", "8A": "Am", "9A": "Em", "10A": "Bm", "11A": "F#m", "12A": "Dbm",
  "1B": "B", "2B": "F#", "3B": "Db", "4B": "Ab", "5B": "Eb", "6B": "Bb",
  "7B": "F", "8B": "C", "9B": "G", "10B": "D", "11B": "A", "12B": "E",
}; // prettier-ignore
const ENHARMONIC: Record<string, string> = {
  "G#m": "Abm", "D#m": "Ebm", "A#m": "Bbm", Gbm: "F#m", "C#m": "Dbm",
  Gb: "F#", "C#": "Db", "G#": "Ab", "D#": "Eb", "A#": "Bb", Cb: "B",
}; // prettier-ignore
const CAMELOT = Object.fromEntries(Object.entries(CLASSIC).map(([key, name]) => [name, key]));

/** Camelot key for "8a", "08A", "Am", "A min", "F♯ minor"... or null if it is not a key. */
export function normalizeKey(text: string | null | undefined): CamelotKey | null {
  if (!text) return null;
  const clean = text.trim().replace(/♯/g, "#").replace(/♭/g, "b");
  const match = /^0?(\d{1,2})\s*([ABab])$/.exec(clean);
  if (match) {
    const number = Number(match[1]);
    return number >= 1 && number <= 12
      ? (`${number}${match[2]!.toUpperCase()}` as CamelotKey)
      : null;
  }
  let name = clean.replace(/\s+/g, "");
  name = name.replace(/(minor|min)$/i, "m").replace(/(major|maj)$/i, "");
  name = name.slice(0, 1).toUpperCase() + name.slice(1);
  return (CAMELOT[ENHARMONIC[name] ?? name] as CamelotKey | undefined) ?? null;
}
