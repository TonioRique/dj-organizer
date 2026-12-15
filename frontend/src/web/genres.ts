/** Turns messy genre tags into consistent folder names, as the desktop app does. */

export const NO_GENRE = "Unknown Genre";

// Genre tag (lower case) -> folder name.
const ALIASES: Record<string, string> = {
  "melodic house & techno": "Melodic House & Techno",
  "melodic house and techno": "Melodic House & Techno",
  "melodic techno": "Melodic House & Techno",
  "melodic house": "Melodic House & Techno",
  "afro house": "Afro House",
  "afro-house": "Afro House",
  afrohouse: "Afro House",
  "tech house": "Tech House",
  "deep house": "Deep House",
  "bass house": "Bass House",
  "progressive house": "Progressive House",
  "organic house": "Organic House",
  "minimal techno": "Minimal Techno",
  minimal: "Minimal Techno",
  "deep tech": "Minimal Techno",
  "hard techno": "Hard Techno",
  "peak time techno": "Techno",
  techno: "Techno",
  "jackin house": "House",
  house: "House",
  "psy-trance": "Psytrance",
  psytrance: "Psytrance",
  "psy trance": "Psytrance",
  trance: "Trance",
  "drum & bass": "Drum & Bass",
  "drum and bass": "Drum & Bass",
  dnb: "Drum & Bass",
  electro: "Electro",
  "nu disco": "Nu Disco",
  disco: "Nu Disco",
  funk: "Funk",
  rap: "Hip Hop & Rap",
  "hip hop": "Hip Hop & Rap",
  "hip-hop": "Hip Hop & Rap",
  trap: "Hip Hop & Rap",
  "r&b": "R&B",
  mpb: "MPB",
  pop: "Pop",
  "brit pop": "Pop",
  britpop: "Pop",
  latin: "Latin",
  "urbano latino": "Latin",
  reggaeton: "Latin",
  lounge: "Lounge",
  "easy listening": "Lounge",
  downtempo: "Downtempo",
};
// Too broad to be useful: only used when the tag says nothing better.
const GENERIC = new Set([
  "dance",
  "electronic",
  "electronica",
  "electronic dance",
  "edm",
  "worldwide",
  "african",
  "club",
]);
const MEANINGLESS = new Set(["music", "other", "unknown", "genre", "misc", "unknown genre"]);
// Folders where files wait to be sorted; their name says nothing about the genre.
const INBOX_FOLDERS = new Set([
  "unsorted",
  "downloads",
  "download",
  "new",
  "inbox",
  "incoming",
  "music",
  "tracks",
  "misc",
]);

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const titleCase = (text: string) => text.replace(/\b\p{L}/gu, (letter) => letter.toUpperCase());

/** The folder name for a genre tag, or NO_GENRE when the tag says nothing. */
export function normalizeGenre(raw: string | null | undefined): string {
  if (!raw || !raw.trim()) return NO_GENRE;
  const low = raw.toLowerCase();
  const tokens = low
    .split(/[/,;|]/)
    .map((part) => part.replace(/\(.*$/, "").replace(/^[\s()\-.]+|[\s()\-.]+$/g, ""))
    .filter((token) => token && !MEANINGLESS.has(token));
  for (const token of tokens) if (ALIASES[token]) return ALIASES[token];
  const longestFirst = Object.keys(ALIASES).sort((a, b) => b.length - a.length);
  for (const alias of longestFirst) {
    if (new RegExp(`(?<![a-z])${escape(alias)}(?![a-z])`).test(low)) return ALIASES[alias]!;
  }
  for (const token of tokens) {
    if (!GENERIC.has(token) && token.length <= 30) return titleCase(token);
  }
  return tokens.some((token) => GENERIC.has(token)) ? "Electronic" : NO_GENRE;
}

/** Genre from the file's tag; with no usable tag, from the folder the file is already in. */
export function autoGenre(tag: string | null, folder: string | null): string {
  const genre = normalizeGenre(tag);
  if (genre === NO_GENRE && folder && !INBOX_FOLDERS.has(folder.toLowerCase())) {
    return normalizeGenre(folder);
  }
  return genre;
}

/** `name` without the characters Windows does not allow in folder names. */
export function safeFolder(name: string | null | undefined): string {
  const clean = (name ?? "")
    // eslint-disable-next-line no-control-regex
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, "-")
    .trim()
    .replace(/[. ]+$/, "");
  return clean || NO_GENRE;
}

/** Folders with the same key are the same genre: "Afro-House" and "Afro House". */
export function folderKey(name: string): string {
  return name.toLowerCase().replace(/[\W_]+/g, "");
}
