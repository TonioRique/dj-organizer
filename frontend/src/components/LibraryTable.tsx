import { Fragment, useState, type CSSProperties } from "react";
import { useI18n } from "../i18n/I18n";
import { genreLabel } from "../i18n/text";
import { isCompatible, musicalName, parseKey } from "../lib/camelot";
import { folderOf, type Sort, type SortKey } from "../lib/library";
import type { Api, Track, TrackChanges } from "../lib/types";
import { Cover } from "./Cover";
import { TrackEditor } from "./TrackEditor";

type Props = {
  api: Api;
  tracks: Track[];
  /** Offered when correcting a genre. */
  genres: string[];
  sort: Sort;
  deck: Track | null;
  onSort: (sort: Sort) => void;
  onLoad: (track: Track) => void;
  onEdit: (id: string, changes: TrackChanges) => void;
  onClearFilters: () => void;
};

/** Worth a look: the file's tag says one thing and the audio another. */
function Disagrees({ text }: { text: string }) {
  return (
    <span className="disagrees" role="img" aria-label={text} title={text}>
      ≠
    </span>
  );
}

export function LibraryTable(props: Props) {
  const { api, tracks, genres, sort, deck, onSort, onLoad, onEdit, onClearFilters } = props;
  const { t, language } = useI18n();
  const [editing, setEditing] = useState<string | null>(null);

  if (tracks.length === 0) {
    return (
      <div className="empty">
        <p>{t.library.noMatch}</p>
        <button type="button" className="button button-outline" onClick={onClearFilters}>
          {t.filters.clear}
        </button>
      </div>
    );
  }

  const columns: { key: SortKey; label: string; className: string }[] = [
    { key: "title", label: t.table.track, className: "col-track" },
    { key: "key", label: t.table.key, className: "col-key" },
    { key: "bpm", label: t.table.bpm, className: "col-num" },
    { key: "energy", label: t.table.energy, className: "col-energy" },
    { key: "genre", label: t.table.genre, className: "col-genre" },
  ];

  return (
    <div className="table-scroll" tabIndex={0} role="region" aria-label={t.table.label}>
      <table className="tracks">
        <thead>
          <tr>
            {columns.map((column) => {
              const sorted = sort.key === column.key;
              return (
                <th
                  key={column.key}
                  scope="col"
                  className={column.className}
                  aria-sort={
                    sorted ? (sort.direction === "asc" ? "ascending" : "descending") : undefined
                  }
                >
                  <button
                    type="button"
                    className="sort"
                    onClick={() =>
                      onSort({
                        key: column.key,
                        direction: sorted && sort.direction === "asc" ? "desc" : "asc",
                      })
                    }
                  >
                    {column.label}
                    <span className="sort-arrow" aria-hidden="true">
                      {sorted ? (sort.direction === "asc" ? "▲" : "▼") : ""}
                    </span>
                  </button>
                </th>
              );
            })}
            <th scope="col" className="col-edit">
              <span className="visually-hidden">{t.table.editColumn}</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {tracks.map((track) => {
            const loaded = track.id === deck?.id;
            const open = track.id === editing;
            const mixes =
              !loaded && deck?.key && track.key ? isCompatible(deck.key, track.key) : false;
            return (
              <Fragment key={track.id}>
                <tr data-loaded={loaded || undefined}>
                  <td className="col-track">
                    <button
                      type="button"
                      className="track"
                      aria-label={t.table.load(track.title)}
                      aria-current={loaded || undefined}
                      onClick={() => onLoad(track)}
                    >
                      <Cover api={api} track={track} />
                      <span className="track-text">
                        <span className="track-title">{track.title}</span>
                        <span className="track-artist">{track.artist}</span>
                      </span>
                    </button>
                  </td>
                  <td className="col-key">
                    {track.key ? (
                      <span className="key-cell">
                        <span
                          className="key-chip"
                          data-mode={parseKey(track.key)?.mode}
                          title={musicalName(track.key, language)}
                        >
                          {track.key}
                        </span>
                        {track.keyDetected && track.key !== track.keyDetected && (
                          <Disagrees text={t.table.disagrees(track.keyDetected)} />
                        )}
                        {loaded && <span className="key-note">{t.table.loaded}</span>}
                        {mixes && <span className="key-note">{t.table.mixes}</span>}
                      </span>
                    ) : track.analysisError ? (
                      <span
                        className="missing"
                        title={t.fileProblem[track.analysisError] ?? undefined}
                      >
                        {t.table.analysisFailed}
                      </span>
                    ) : (
                      <span className="missing">{t.table.needsAnalysis}</span>
                    )}
                  </td>
                  <td className="col-num">
                    {track.bpm === null ? <span className="missing">–</span> : t.number(track.bpm)}
                    {track.bpm !== null &&
                      track.bpmDetected !== null &&
                      Math.abs(track.bpm - track.bpmDetected) >= 0.6 && (
                        <Disagrees text={t.table.disagrees(`${t.number(track.bpmDetected)} BPM`)} />
                      )}
                  </td>
                  <td className="col-energy">
                    {track.energy === null ? (
                      <span className="missing">–</span>
                    ) : (
                      <span
                        className="energy"
                        role="img"
                        data-estimated={track.energyEstimated || undefined}
                        aria-label={t.table.energyValue(track.energy, track.energyEstimated)}
                        title={t.table.energyValue(track.energy, track.energyEstimated)}
                        style={{ "--energy": track.energy } as CSSProperties}
                      >
                        <span className="energy-fill" />
                      </span>
                    )}
                  </td>
                  <td className="col-genre">
                    <span className="genre">{genreLabel(t, track.genre)}</span>
                    {!track.inPlace && (
                      <span className="folder" title={t.table.notInFolder}>
                        {folderOf(track.path) || "."}/
                      </span>
                    )}
                  </td>
                  <td className="col-edit">
                    <button
                      type="button"
                      className="icon-button"
                      aria-label={t.table.edit(track.title)}
                      aria-expanded={open}
                      onClick={() => setEditing(open ? null : track.id)}
                    >
                      <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
                        <path
                          d="M11.2 2.3a1.5 1.5 0 0 1 2.1 0l.4.4a1.5 1.5 0 0 1 0 2.1L6 12.5l-3 .8.8-3z"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.4"
                          strokeLinejoin="round"
                        />
                      </svg>
                    </button>
                  </td>
                </tr>
                {open && (
                  <tr className="editor-row">
                    <td colSpan={columns.length + 1}>
                      <TrackEditor
                        track={track}
                        genres={genres}
                        onEdit={onEdit}
                        onClose={() => setEditing(null)}
                      />
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
