import type { CSSProperties } from "react";
import { keyColor, musicalName } from "../lib/camelot";
import { folderOf, type Sort, type SortKey } from "../lib/library";
import type { Track } from "../lib/types";

type Props = {
  tracks: Track[];
  sort: Sort;
  selectedId: string | null;
  onSort: (sort: Sort) => void;
  onSelect: (id: string) => void;
  onClearFilters: () => void;
};

const COLUMNS: { key: SortKey | null; label: string; className?: string }[] = [
  { key: "bpm", label: "BPM", className: "col-num" },
  { key: "key", label: "Key", className: "col-key" },
  { key: "energy", label: "Energy", className: "col-energy" },
  { key: "title", label: "Track" },
  { key: "genre", label: "Genre and folder", className: "col-genre" },
  { key: null, label: "Vibe", className: "col-vibe" },
  { key: null, label: "Role", className: "col-role" },
];

export function LibraryTable({ tracks, sort, selectedId, onSort, onSelect, onClearFilters }: Props) {
  if (tracks.length === 0) {
    return (
      <div className="empty">
        <p>No track matches these filters.</p>
        <button type="button" className="button" onClick={onClearFilters}>
          Clear filters
        </button>
      </div>
    );
  }

  return (
    <div className="table-scroll" tabIndex={0} role="region" aria-label="Tracks">
      <table className="tracks">
        <thead>
          <tr>
            {COLUMNS.map((column) => {
              const sorted = column.key !== null && sort.key === column.key;
              return (
                <th
                  key={column.label}
                  scope="col"
                  className={column.className}
                  aria-sort={sorted ? (sort.direction === "asc" ? "ascending" : "descending") : undefined}
                >
                  {column.key ? (
                    <button
                      type="button"
                      className="sort"
                      onClick={() =>
                        onSort({
                          key: column.key!,
                          direction: sorted && sort.direction === "asc" ? "desc" : "asc",
                        })
                      }
                    >
                      {column.label}
                      <span className="sort-arrow" aria-hidden="true">
                        {sorted ? (sort.direction === "asc" ? "▲" : "▼") : ""}
                      </span>
                    </button>
                  ) : (
                    column.label
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {tracks.map((track) => {
            const selected = track.id === selectedId;
            return (
              <tr key={track.id} aria-selected={selected} data-selected={selected || undefined}>
                <td className="col-num">
                  {track.bpm ?? <span className="missing">needs analysis</span>}
                </td>
                <td className="col-key">
                  {track.key ? (
                    <span
                      className="key"
                      style={{ "--key-color": keyColor(track.key) } as CSSProperties}
                      title={musicalName(track.key)}
                    >
                      {track.key}
                    </span>
                  ) : (
                    <span className="missing">—</span>
                  )}
                </td>
                <td className="col-energy">
                  <span className="energy" aria-label={`Energy ${track.energy} of 10`}>
                    <span className="energy-bar" style={{ "--energy": track.energy } as CSSProperties} />
                    <span aria-hidden="true">{track.energy}</span>
                  </span>
                </td>
                <td>
                  <button type="button" className="track" aria-pressed={selected} onClick={() => onSelect(track.id)}>
                    <span className="track-title">{track.title}</span>
                    <span className="track-artist">{track.artist}</span>
                  </button>
                </td>
                <td className="col-genre">
                  <span className="genre">{track.genre}</span>
                  <span className="folder" data-unsorted={folderOf(track.path) !== track.genre || undefined}>
                    {folderOf(track.path)}/
                  </span>
                </td>
                <td className="col-vibe">{track.vibe}</td>
                <td className="col-role">
                  <span className="role" data-role={track.role}>
                    {track.role}
                  </span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
