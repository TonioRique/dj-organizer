import {
  Fragment,
  useEffect,
  useState,
  type CSSProperties,
  type DragEvent,
  type KeyboardEvent,
} from "react";
import { usePlayer, type DeckIndex, type Player } from "../audio/player";
import { useI18n } from "../i18n/I18n";
import { genreLabel } from "../i18n/text";
import { isCompatible, musicalName, parseKey } from "../lib/camelot";
import {
  folderOf,
  roundBpm,
  TRACK_DRAG,
  type SetStep,
  type Sort,
  type SortKey,
} from "../lib/library";
import type { Api, Track, TrackChanges } from "../lib/types";
import { Cover } from "./Cover";
import { TrackEditor } from "./TrackEditor";

type Props = {
  api: Api;
  tracks: Track[];
  /** Offered when correcting a genre. */
  genres: string[];
  /** Null while the rows follow a set order instead of a column. */
  sort: Sort | null;
  deck: Track | null;
  player: Player;
  /** In a set order: how each track follows the one above it. */
  fits: Map<string, SetStep["fits"]> | null;
  /** The row a controller's BROWSE knob is on, ready to load. */
  cursor?: string | null;
  onPlay: (track: Track, deck: DeckIndex) => void;
  onSort: (sort: Sort) => void;
  /** A row dragged onto another goes just before or after it: the order is then by hand. */
  onMove: (id: string, target: string, after: boolean) => void;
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
  const { api, tracks, genres, sort, deck, player, fits, onPlay, onSort, onLoad, onEdit } = props;
  const { t, language } = useI18n();
  const deckIds = usePlayer(player, (s) => `${s.decks[0].trackId} ${s.decks[1].trackId}`);
  const playing = usePlayer(player, (s) => `${s.decks[0].playing} ${s.decks[1].playing}`);
  const [id1, id2] = deckIds.split(" ");
  const [on1, on2] = playing.split(" ").map((value) => value === "true");
  const [editing, setEditing] = useState<string | null>(null);
  const cursor = props.cursor ?? null;

  // The knob may go past the rows in view: the row it is on comes into view.
  useEffect(() => {
    if (!cursor) return;
    document
      .querySelector(`tr[data-cursor]`)
      ?.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
  }, [cursor]);
  // Where a dragged row would go: before or after this one.
  const [dropAt, setDropAt] = useState<{ id: string; after: boolean } | null>(null);

  function rowOver(event: DragEvent<HTMLTableRowElement>, id: string) {
    if (!event.dataTransfer.types.includes(TRACK_DRAG)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    const { top, height } = event.currentTarget.getBoundingClientRect();
    const after = event.clientY > top + height / 2;
    if (dropAt?.id !== id || dropAt.after !== after) setDropAt({ id, after });
  }

  function rowDrop(event: DragEvent<HTMLTableRowElement>, id: string) {
    event.preventDefault();
    const dragged = event.dataTransfer.getData(TRACK_DRAG);
    const after = dropAt?.id === id ? dropAt.after : false;
    setDropAt(null);
    if (dragged && dragged !== id) props.onMove(dragged, id, after);
  }

  /** Alt and an arrow move the track one place, for those who do not drag. */
  function moveByKey(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    if (!event.altKey || (event.key !== "ArrowUp" && event.key !== "ArrowDown")) return;
    const target = tracks[event.key === "ArrowUp" ? index - 1 : index + 1];
    if (!target) return;
    event.preventDefault();
    props.onMove(tracks[index]!.id, target.id, event.key === "ArrowDown");
    const button = event.currentTarget;
    requestAnimationFrame(() => button.focus());
  }

  // Any row can be dragged to a deck, like a suggestion.
  function dragTrack(event: DragEvent<HTMLButtonElement>, track: Track) {
    player.stopPreview();
    event.dataTransfer.setData(TRACK_DRAG, track.id);
    // Copy onto a deck, move within the list.
    event.dataTransfer.effectAllowed = "copyMove";
    const cover = event.currentTarget.querySelector(".cover");
    if (cover && typeof event.dataTransfer.setDragImage === "function") {
      event.dataTransfer.setDragImage(cover, 22, 22);
    }
  }

  if (tracks.length === 0) {
    return (
      <div className="empty">
        <p>{t.library.noMatch}</p>
        <button type="button" className="button button-outline" onClick={props.onClearFilters}>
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
            <th scope="col" className="col-play">
              <span className="visually-hidden">{t.table.playColumn}</span>
            </th>
            {columns.map((column) => {
              const sorted = sort?.key === column.key;
              return (
                <th
                  key={column.key}
                  scope="col"
                  className={column.className}
                  aria-sort={
                    sorted ? (sort?.direction === "asc" ? "ascending" : "descending") : undefined
                  }
                >
                  <button
                    type="button"
                    className="sort"
                    onClick={() =>
                      onSort({
                        key: column.key,
                        direction: sorted && sort?.direction === "asc" ? "desc" : "asc",
                      })
                    }
                  >
                    {column.label}
                    <span className="sort-arrow" aria-hidden="true">
                      {sorted ? (sort?.direction === "asc" ? "▲" : "▼") : ""}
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
          {tracks.map((track, index) => {
            const loaded = track.id === deck?.id;
            const open = track.id === editing;
            const mixes =
              !loaded && deck?.key && track.key ? isCompatible(deck.key, track.key) : false;
            return (
              <Fragment key={track.id}>
                <tr
                  data-loaded={loaded || undefined}
                  data-cursor={track.id === cursor || undefined}
                  data-fits={fits?.get(track.id)}
                  data-drop={
                    dropAt?.id === track.id ? (dropAt.after ? "after" : "before") : undefined
                  }
                  onDragOver={(event) => rowOver(event, track.id)}
                  onDragLeave={(event) => {
                    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
                      setDropAt((at) => (at?.id === track.id ? null : at));
                    }
                  }}
                  onDrop={(event) => rowDrop(event, track.id)}
                >
                  <td className="col-play">
                    <span className="row-play">
                      {([0, 1] as const).map((index) => {
                        const here = (index === 0 ? id1 : id2) === track.id;
                        const pause = here && (index === 0 ? on1 : on2);
                        return (
                          <button
                            key={index}
                            type="button"
                            className="row-play-button"
                            data-deck={index + 1}
                            data-on={here || undefined}
                            aria-label={(pause ? t.table.pauseOn : t.table.playOn)(
                              track.title,
                              index + 1,
                            )}
                            aria-pressed={pause}
                            onClick={() => onPlay(track, index)}
                          >
                            <svg width="8" height="8" viewBox="0 0 8 8" aria-hidden="true">
                              {pause ? (
                                <path d="M1.5 1h1.8v6H1.5zM4.7 1h1.8v6H4.7z" />
                              ) : (
                                <path d="M1.5 0.8 7 4 1.5 7.2z" />
                              )}
                            </svg>
                          </button>
                        );
                      })}
                    </span>
                  </td>
                  <td className="col-track">
                    <button
                      type="button"
                      className="track"
                      aria-label={t.table.load(track.title)}
                      aria-current={loaded || undefined}
                      onClick={() => onLoad(track)}
                      draggable
                      onDragStart={(event) => dragTrack(event, track)}
                      onDragEnd={() => setDropAt(null)}
                      onKeyDown={(event) => moveByKey(event, index)}
                      aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
                    >
                      <Cover api={api} track={track} />
                      <span className="track-text">
                        <span className="track-title">
                          {fits?.get(track.id) === "near" && (
                            <span className="set-mark" data-fits="near" title={t.set.near}>
                              ~<span className="visually-hidden">{t.set.near}</span>
                            </span>
                          )}
                          {fits?.get(track.id) === "break" && (
                            <span className="set-mark" data-fits="break" title={t.set.break}>
                              //<span className="visually-hidden">{t.set.break}</span>
                            </span>
                          )}
                          {track.title}
                        </span>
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
                    {track.bpm === null ? (
                      <span className="missing">–</span>
                    ) : (
                      t.number(roundBpm(track.bpm))
                    )}
                    {track.bpm !== null &&
                      track.bpmDetected !== null &&
                      roundBpm(track.bpm) !== roundBpm(track.bpmDetected) && (
                        <Disagrees
                          text={t.table.disagrees(`${t.number(roundBpm(track.bpmDetected))} BPM`)}
                        />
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
                    <td colSpan={columns.length + 2}>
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
