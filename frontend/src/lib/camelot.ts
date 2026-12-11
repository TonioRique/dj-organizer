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

/** One hue per position on the wheel, so a key keeps its color everywhere in the app. */
export function keyHue(key: string): number {
  const parsed = parseKey(key);
  return parsed ? ((parsed.number - 1) * 30 + 200) % 360 : 0;
}

export function keyColor(key: string): string {
  const parsed = parseKey(key);
  if (!parsed) return "var(--ink-faint)";
  const lightness = parsed.mode === "A" ? 0.74 : 0.84;
  return `oklch(${lightness} 0.11 ${keyHue(key)})`;
}

const MUSICAL_NAMES: Record<CamelotKey, string> = {
  "1A": "A♭ minor",
  "2A": "E♭ minor",
  "3A": "B♭ minor",
  "4A": "F minor",
  "5A": "C minor",
  "6A": "G minor",
  "7A": "D minor",
  "8A": "A minor",
  "9A": "E minor",
  "10A": "B minor",
  "11A": "F♯ minor",
  "12A": "D♭ minor",
  "1B": "B major",
  "2B": "F♯ major",
  "3B": "D♭ major",
  "4B": "A♭ major",
  "5B": "E♭ major",
  "6B": "B♭ major",
  "7B": "F major",
  "8B": "C major",
  "9B": "G major",
  "10B": "D major",
  "11B": "A major",
  "12B": "E major",
};

export function musicalName(key: string): string | undefined {
  return isKey(key) ? MUSICAL_NAMES[key as CamelotKey] : undefined;
}
