import type { CSSProperties } from "react";
import { keyColor, musicalName } from "../lib/camelot";
import type { Filters as FilterState } from "../lib/library";

type Props = {
  filters: FilterState;
  genres: string[];
  shown: number;
  total: number;
  onChange: (filters: FilterState) => void;
};

function toNumber(value: string): number | null {
  const number = Number.parseInt(value, 10);
  return Number.isFinite(number) ? number : null;
}

export function Filters({ filters, genres, shown, total, onChange }: Props) {
  const set = (patch: Partial<FilterState>) => onChange({ ...filters, ...patch });
  const active =
    filters.query !== "" ||
    filters.genre !== null ||
    filters.bpmMin !== null ||
    filters.bpmMax !== null ||
    filters.compatibleWith !== null ||
    filters.energyMin !== null;

  return (
    <form
      className="filters"
      role="search"
      aria-label="Filter the library"
      onSubmit={(e) => e.preventDefault()}
    >
      <label className="field field-search">
        <span className="field-label">Search</span>
        <input
          type="search"
          value={filters.query}
          placeholder="Title, artist or vibe"
          onChange={(e) => set({ query: e.target.value })}
        />
      </label>
      <label className="field">
        <span className="field-label">Genre</span>
        <select
          value={filters.genre ?? ""}
          onChange={(e) => set({ genre: e.target.value || null })}
        >
          <option value="">All genres</option>
          {genres.map((genre) => (
            <option key={genre}>{genre}</option>
          ))}
        </select>
      </label>
      <fieldset className="field field-range">
        <legend className="field-label">BPM</legend>
        <input
          type="number"
          inputMode="numeric"
          aria-label="Lowest BPM"
          placeholder="from"
          min={60}
          max={200}
          value={filters.bpmMin ?? ""}
          onChange={(e) => set({ bpmMin: toNumber(e.target.value) })}
        />
        <input
          type="number"
          inputMode="numeric"
          aria-label="Highest BPM"
          placeholder="to"
          min={60}
          max={200}
          value={filters.bpmMax ?? ""}
          onChange={(e) => set({ bpmMax: toNumber(e.target.value) })}
        />
      </fieldset>
      <label className="field">
        <span className="field-label">Energy</span>
        <select
          value={filters.energyMin ?? ""}
          onChange={(e) => set({ energyMin: toNumber(e.target.value) })}
        >
          <option value="">Any</option>
          {[3, 5, 7, 9].map((energy) => (
            <option key={energy} value={energy}>
              {energy} and up
            </option>
          ))}
        </select>
      </label>

      <div className="filters-summary">
        {filters.compatibleWith && (
          <button
            type="button"
            className="chip"
            style={{ "--key-color": keyColor(filters.compatibleWith) } as CSSProperties}
            onClick={() => set({ compatibleWith: null })}
            aria-label={`Stop showing only tracks that mix with ${filters.compatibleWith}`}
          >
            <span className="chip-dot" aria-hidden="true" />
            Mixes with {filters.compatibleWith}
            <span className="chip-sub">{musicalName(filters.compatibleWith)}</span>
            <span aria-hidden="true" className="chip-x">
              ×
            </span>
          </button>
        )}
        <p className="count" aria-live="polite">
          <strong>{shown}</strong> of {total} tracks
        </p>
        {active && (
          <button
            type="button"
            className="link-button"
            onClick={() =>
              onChange({
                query: "",
                genre: null,
                bpmMin: null,
                bpmMax: null,
                compatibleWith: null,
                energyMin: null,
              })
            }
          >
            Clear filters
          </button>
        )}
      </div>
    </form>
  );
}
