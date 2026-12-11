export type Mode = "A" | "B";

/** A key in Camelot notation: 1 to 12 around the wheel, A for minor and B for major. */
export type CamelotKey = `${number}${Mode}`;

export type ParsedKey = { number: number; mode: Mode };

const KEY_PATTERN = /^(1[0-2]|[1-9])([AB])$/;

export function parseKey(value: string): ParsedKey | null {
  const match = KEY_PATTERN.exec(value.trim().toUpperCase());
  if (!match) return null;
  return { number: Number(match[1]), mode: match[2] as Mode };
}

export function formatKey({ number, mode }: ParsedKey): CamelotKey {
  return `${number}${mode}` as CamelotKey;
}

export function isKey(value: string): value is CamelotKey {
  return parseKey(value) !== null;
}

function wrap(number: number): number {
  return ((number - 1 + 12) % 12) + 1;
}

export type Relation = "same" | "adjacent" | "relative";

/**
 * Keys that mix harmonically with `key`: the same key, one step either way on
 * the same ring (an energy change of a fifth), and the relative major or minor.
 */
export function compatibleKeys(key: CamelotKey): Map<CamelotKey, Relation> {
  const parsed = parseKey(key);
  const result = new Map<CamelotKey, Relation>();
  if (!parsed) return result;

  const other: Mode = parsed.mode === "A" ? "B" : "A";
  result.set(key, "same");
  result.set(formatKey({ number: wrap(parsed.number - 1), mode: parsed.mode }), "adjacent");
  result.set(formatKey({ number: wrap(parsed.number + 1), mode: parsed.mode }), "adjacent");
  result.set(formatKey({ number: parsed.number, mode: other }), "relative");
  return result;
}

export function isCompatible(a: string, b: string): boolean {
  if (!isKey(a) || !isKey(b)) return false;
  return compatibleKeys(a).has(b);
}

/** Every key, in wheel order: 1A to 12A, then 1B to 12B. */
export const ALL_KEYS: CamelotKey[] = (["A", "B"] as const).flatMap((mode) =>
  Array.from({ length: 12 }, (_, index) => formatKey({ number: index + 1, mode })),
);

export type Language = "en" | "pt";

// The root note of each position, as a pitch class (0 is C), for the minor and the major ring.
const MINOR_ROOTS = [8, 3, 10, 5, 0, 7, 2, 9, 4, 11, 6, 1];
const MAJOR_ROOTS = [11, 6, 1, 8, 3, 10, 5, 0, 7, 2, 9, 4];
const NOTES: Record<Language, string[]> = {
  en: ["C", "D♭", "D", "E♭", "E", "F", "F♯", "G", "A♭", "A", "B♭", "B"],
  pt: ["Dó", "Ré♭", "Ré", "Mi♭", "Mi", "Fá", "Fá♯", "Sol", "Lá♭", "Lá", "Si♭", "Si"],
};
const MODES: Record<Language, Record<Mode, string>> = {
  en: { A: "minor", B: "major" },
  pt: { A: "menor", B: "maior" },
};

/** The root note of the key as a pitch class, 0 being C. */
export function rootOf(key: CamelotKey): number {
  const parsed = parseKey(key)!;
  return (parsed.mode === "A" ? MINOR_ROOTS : MAJOR_ROOTS)[parsed.number - 1]!;
}

/** The key in staff notation: "A minor", or "Lá menor" in Portuguese. */
export function musicalName(key: string, language: Language = "en"): string | undefined {
  const parsed = parseKey(key);
  if (!parsed) return undefined;
  return `${NOTES[language][rootOf(key as CamelotKey)]} ${MODES[language][parsed.mode]}`;
}

export type Move = "same" | "up" | "down" | "brighter" | "darker";

/** What going from one key to a compatible one does to the mood of a mix. */
export function moveBetween(from: CamelotKey, to: CamelotKey): Move | null {
  const a = parseKey(from);
  const b = parseKey(to);
  if (!a || !b || !isCompatible(from, to)) return null;
  if (a.mode !== b.mode) return b.mode === "B" ? "brighter" : "darker";
  if (a.number === b.number) return "same";
  return wrap(a.number + 1) === b.number ? "up" : "down";
}
