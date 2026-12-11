import { useI18n } from "../i18n/I18n";
import { genreLabel } from "../i18n/text";
import type { CamelotKey } from "../lib/camelot";
import { EMPTY_FILTERS, type Filters as FilterState } from "../lib/library";

type Props = {
  filters: FilterState;
  genres: string[];
  /** Key of the track on the deck, for "only what mixes with it". */
  deckKey: CamelotKey | null;
  /** How many tracks still need analysis; the filter for them shows only then. */
  pending: number;
  shown: number;
  total: number;
  onChange: (filters: FilterState) => void;
};

function toNumber(value: string): number | null {
  const number = Number.parseInt(value, 10);
  return Number.isFinite(number) ? number : null;
}

export function Filters({ filters, genres, deckKey, pending, shown, total, onChange }: Props) {
  const { t } = useI18n();
  const set = (patch: Partial<FilterState>) => onChange({ ...filters, ...patch });
  const active = (Object.keys(EMPTY_FILTERS) as (keyof FilterState)[]).some(
    (name) => filters[name] !== EMPTY_FILTERS[name],
  );

  return (
    <form
      className="filters"
      role="search"
      aria-label={t.filters.label}
      onSubmit={(e) => e.preventDefault()}
    >
      <label className="field field-search">
        <span className="field-label">{t.filters.search}</span>
        <input
          type="search"
          value={filters.query}
          placeholder={t.filters.searchPlaceholder}
          onChange={(e) => set({ query: e.target.value })}
        />
      </label>
      <label className="field">
        <span className="field-label">{t.filters.genre}</span>
        <select
          value={filters.genre ?? ""}
          onChange={(e) => set({ genre: e.target.value || null })}
        >
          <option value="">{t.filters.allGenres}</option>
          {genres.map((genre) => (
            <option key={genre} value={genre}>
              {genreLabel(t, genre)}
            </option>
          ))}
        </select>
      </label>
      <fieldset className="field field-range">
        <legend className="field-label">{t.filters.bpm}</legend>
        <input
          type="number"
          inputMode="numeric"
          aria-label={t.filters.bpmFrom}
          placeholder={t.filters.from}
          min={60}
          max={200}
          value={filters.bpmMin ?? ""}
          onChange={(e) => set({ bpmMin: toNumber(e.target.value) })}
        />
        <input
          type="number"
          inputMode="numeric"
          aria-label={t.filters.bpmTo}
          placeholder={t.filters.to}
          min={60}
          max={200}
          value={filters.bpmMax ?? ""}
          onChange={(e) => set({ bpmMax: toNumber(e.target.value) })}
        />
      </fieldset>
      <label className="field">
        <span className="field-label">{t.filters.energy}</span>
        <select
          value={filters.energyMin ?? ""}
          onChange={(e) => set({ energyMin: toNumber(e.target.value) })}
        >
          <option value="">{t.filters.anyEnergy}</option>
          {[3, 5, 7, 9].map((energy) => (
            <option key={energy} value={energy}>
              {t.filters.energyAtLeast(energy)}
            </option>
          ))}
        </select>
      </label>

      <div className="filters-summary">
        {deckKey && (
          <label className="check">
            <input
              type="checkbox"
              checked={filters.compatibleWith !== null}
              onChange={(e) => set({ compatibleWith: e.target.checked ? deckKey : null })}
            />
            {t.filters.mixes(deckKey)}
          </label>
        )}
        {(pending > 0 || filters.notAnalyzed) && (
          <label className="check">
            <input
              type="checkbox"
              checked={filters.notAnalyzed}
              onChange={(e) => set({ notAnalyzed: e.target.checked })}
            />
            {t.filters.notAnalyzed}
          </label>
        )}
        <p className="count" aria-live="polite">
          {t.filters.shown(shown, total)}
        </p>
        {active && (
          <button type="button" className="link-button" onClick={() => onChange(EMPTY_FILTERS)}>
            {t.filters.clear}
          </button>
        )}
      </div>
    </form>
  );
}
