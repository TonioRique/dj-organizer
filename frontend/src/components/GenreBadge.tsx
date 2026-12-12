import { useI18n } from "../i18n/I18n";
import { genreLabel } from "../i18n/text";
import { genreColors } from "../lib/genres";

/** The genre in its own colour, the same on the decks and in the suggestions. */
export function GenreBadge({ genre }: { genre: string | null }) {
  const { t } = useI18n();
  if (!genre) return null;
  return (
    <span className="genre-badge" style={genreColors(genre)}>
      {genreLabel(t, genre)}
    </span>
  );
}
