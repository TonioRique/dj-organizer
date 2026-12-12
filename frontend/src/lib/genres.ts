/** The folder for tracks whose genre is not known; the backend uses the same name. */
export const UNKNOWN_GENRE = "Unknown Genre";

/** Each genre's badge colours, the same on the deck and in the suggestions. */
const GENRE_COLORS: Record<string, { background: string; color: string }> = {
  house: { background: "#fff0b3", color: "#6b5000" },
  "deep house": { background: "#e4dcff", color: "#4a2fa0" },
  "tech house": { background: "#fdece6", color: "#a52a0c" },
  "afro house": { background: "#ffe8cc", color: "#7a4300" },
  techno: { background: "#191b29", color: "#fff0b3" },
  "melodic techno": { background: "#2b2d40", color: "#d3c6fb" },
  pop: { background: "#ffe1ec", color: "#9c1f55" },
  rock: { background: "#4a4e66", color: "#ffe68a" },
  funk: { background: "#c8350f", color: "#fff6d6" },
};

const OTHER = { background: "#efeaf9", color: "#4a2fa0" };

export function genreColors(genre: string | null): { background: string; color: string } {
  return GENRE_COLORS[(genre ?? "").trim().toLowerCase()] ?? OTHER;
}
