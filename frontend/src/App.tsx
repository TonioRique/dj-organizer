import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Player, usePlayer, type DeckIndex } from "./audio/player";
import { ExportDialog } from "./components/ExportDialog";
import { Filters } from "./components/Filters";
import { LibraryTable } from "./components/LibraryTable";
import { OrganizeDialog } from "./components/OrganizeDialog";
import { Stage } from "./components/Stage";
import { UNKNOWN_GENRE } from "./lib/genres";
import { useLibrary } from "./hooks/useLibrary";
import { Controller, useController } from "./midi/controller";
import { useI18n } from "./i18n/I18n";
import { fileProblemText } from "./i18n/text";
import type { Language } from "./lib/camelot";
import {
  EMPTY_FILTERS,
  filterTracks,
  genresOf,
  needsAnalysis,
  seededRandom,
  setOrder,
  sortTracks,
  fitsAlong,
  moveId,
  startTrack,
  type Filters as FilterState,
  type Sort,
} from "./lib/library";
import type { Api, Track } from "./lib/types";

type Props = { api: Api; footer?: ReactNode };

const LANGUAGES: Language[] = ["en", "pt"];
const FIRST_SORT: Sort = { key: "bpm", direction: "asc" };

export function App({ api, footer }: Props) {
  const { t, language, setLanguage } = useI18n();
  const { library, loaded, job, notice, run, cancel, updateTrack, fail } = useLibrary(api);
  const [player] = useState(() => new Player(api));
  const soundOn = usePlayer(player, (s) => s.soundOn);
  const volume = usePlayer(player, (s) => s.volume);
  const [controller] = useState(() => new Controller(player));
  const midi = useController(controller);
  // The row the controller's BROWSE knob is on.
  const [cursorId, setCursorId] = useState<string | null>(null);
  const [typedFolder, setTypedFolder] = useState<string | null>(null);
  const [browsing, setBrowsing] = useState(false);
  const [filters, setFilters] = useState<FilterState>(EMPTY_FILTERS);
  const [sort, setSort] = useState<Sort>(FIRST_SORT);
  const [deckId, setDeckId] = useState<string | null>(null);
  // A set order: the seed keeps it the same until "Another set", even when filters change.
  const [setPlan, setSetPlan] = useState<{ seed: number; startId: string | null } | null>(null);
  // An order arranged by hand, by dragging rows: it starts from the order shown then.
  const [manual, setManual] = useState<string[] | null>(null);
  const [dialog, setDialog] = useState<"organize" | "export" | null>(null);

  const { tracks, root } = library;
  const folder = typedFolder ?? root;
  const filtered = useMemo(() => filterTracks(tracks, filters), [tracks, filters]);
  const steps = useMemo(
    () =>
      setPlan &&
      setOrder(
        filtered,
        filtered.find((track) => track.id === setPlan.startId) ?? null,
        seededRandom(setPlan.seed),
      ),
    [filtered, setPlan],
  );
  const rows = useMemo(() => {
    if (manual) {
      // Tracks the hand order does not know yet (a new scan, a cleared filter) come last.
      const place = new Map(manual.map((id, i) => [id, i]));
      const known = filtered.filter((track) => place.has(track.id));
      known.sort((a, b) => place.get(a.id)! - place.get(b.id)!);
      return [
        ...known,
        ...sortTracks(
          filtered.filter((track) => !place.has(track.id)),
          sort,
        ),
      ];
    }
    return steps ? steps.map((step) => step.track) : sortTracks(filtered, sort);
  }, [manual, steps, filtered, sort]);
  // In a set, or an order made by hand, each track shows how it follows the one before.
  const arranged = manual !== null || setPlan !== null;
  const fits = useMemo(() => (arranged ? fitsAlong(rows) : null), [arranged, rows]);
  const genres = useMemo(() => genresOf(tracks), [tracks]);
  const knownGenres = useMemo(
    () => [...new Set([...genres, ...library.genres])].sort((a, b) => a.localeCompare(b)),
    [genres, library.genres],
  );
  // Until a track is picked, the deck shows one drawn at random among those that mix with
  // another, so each session starts somewhere else. Once drawn it stays: it does not follow
  // the filters, the sorting or a new analysis, so the deck never changes under the hand.
  const [chance] = useState(() => Math.random());
  const [startId, setStartId] = useState<string | null>(null);
  const drawn = useMemo(() => startTrack(tracks, chance), [tracks, chance]);
  if (startId === null && drawn) setStartId(drawn.id);
  const deck: Track | null = tracks.find((track) => track.id === (deckId ?? startId)) ?? drawn;
  const pending = useMemo(() => tracks.filter(needsAnalysis), [tracks]);
  // Closing the notice hides it for these tracks; it comes back when the list changes.
  const pendingKey = pending.map((track) => track.id).join(",");
  const [hiddenFor, setHiddenFor] = useState<string | null>(null);
  // Files right in the music folder, with a genre to go to: "Organize loose files" moves them.
  const loose = tracks.filter(
    (track) => !track.path.includes("/") && !track.inPlace && track.genre !== UNKNOWN_GENRE,
  ).length;
  const busy = job !== null || !loaded;
  const empty = busy || tracks.length === 0;

  useEffect(() => player.decks[0].load(deck), [player, deck]);
  useEffect(() => player.dispose, [player]);
  useEffect(() => controller.dispose, [controller]);
  useEffect(() => {
    controller.setHands({
      browse: (steps) => {
        if (rows.length === 0) return;
        const at = rows.findIndex((track) => track.id === (cursorId ?? deck?.id));
        const next = at < 0 ? 0 : Math.min(rows.length - 1, Math.max(0, at + steps));
        setCursorId(rows[next]!.id);
      },
      load: (index) => {
        const track = rows.find((row) => row.id === cursorId);
        if (!track) return;
        if (index === 0) load(track);
        else {
          player.stopPreview();
          player.decks[1].load(track, true);
        }
      },
    });
  });

  const controllerNote =
    midi.status === "unsupported"
      ? t.controller.unsupported
      : midi.status === "denied"
        ? t.controller.denied
        : midi.status === "none"
          ? t.controller.none
          : midi.status === "on" && midi.name
            ? t.controller.connected(midi.name)
            : null;

  function scan(path: string) {
    void run(() => api.scan(path)).then(() => setTypedFolder(null));
  }

  /** Picks the folder in the system dialog and reads it straight away. */
  async function browse() {
    if (!api.browse) return;
    setBrowsing(true);
    let chosen: string | null = null;
    try {
      chosen = await api.browse(folder, t.library.browseTitle);
    } catch (error) {
      fail(error);
    } finally {
      setBrowsing(false);
    }
    if (chosen) {
      setTypedFolder(chosen);
      scan(chosen);
    }
  }

  /** A new set order, starting from the track the suggestions follow. */
  function newSet() {
    setManual(null);
    const { reference, decks } = player.getState();
    setSetPlan({
      seed: Math.floor(Math.random() * 2 ** 32),
      startId: decks[reference].trackId ?? deck?.id ?? null,
    });
  }

  /** The small play buttons in the library: load the track on that deck and play it. */
  function playOn(track: Track, index: DeckIndex) {
    const deckPlayer = player.decks[index];
    if (player.getState().decks[index].trackId !== track.id) {
      if (index === 0) load(track);
      else {
        player.stopPreview();
        deckPlayer.load(track, true);
      }
      if (player.getState().decks[index].playing) return;
    }
    deckPlayer.togglePlay();
  }

  function load(track: Track) {
    setDeckId(track.id);
    player.stopPreview();
    player.decks[0].load(track, true);
    // "Only what mixes with the deck" follows the deck.
    setFilters((f) => (f.compatibleWith ? { ...f, compatibleWith: track.key } : f));
  }

  return (
    <div className="app">
      <header className="topbar">
        <p className="brand">DJ Organizer</p>
        <div className="topbar-tools">
          <div className="language" role="group" aria-label={t.language.label}>
            {LANGUAGES.map((code) => (
              <button
                key={code}
                type="button"
                lang={code === "pt" ? "pt-BR" : "en"}
                aria-pressed={language === code}
                aria-label={t.language[code]}
                onClick={() => setLanguage(code)}
              >
                {code.toUpperCase()}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="controller"
            aria-pressed={midi.status === "on"}
            aria-label={t.controller.connectLabel}
            title={controllerNote ?? t.controller.connectLabel}
            onClick={() => void controller.connect()}
          >
            <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
              <rect
                x="1.5"
                y="4"
                width="15"
                height="10"
                rx="2"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
              />
              <circle cx="6" cy="9" r="2.2" fill="currentColor" />
              <circle cx="12" cy="9" r="2.2" fill="currentColor" />
            </svg>
            {midi.status === "on" ? midi.name : t.controller.connect}
          </button>
          {controllerNote && midi.status !== "on" && (
            <span className="controller-note" role="status">
              {controllerNote}
            </span>
          )}
          <button
            type="button"
            className="sound"
            aria-pressed={soundOn}
            onClick={player.toggleSound}
          >
            <svg
              width="18"
              height="18"
              viewBox="0 0 18 18"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M3 7h3l4-3v10l-4-3H3z" />
              {soundOn ? <path d="M13 6.5a3.5 3.5 0 0 1 0 5" /> : <path d="M13 7l3 4m0-4l-3 4" />}
            </svg>
            {soundOn ? t.sound.on : t.sound.off}
          </button>
          <label className="volume">
            <span className="visually-hidden">{t.volume}</span>
            <svg width="16" height="16" viewBox="0 0 18 18" aria-hidden="true">
              <path d="M3 7h3l4-3v10l-4-3H3z" fill="currentColor" />
            </svg>
            <input
              type="range"
              min={0}
              max={100}
              step={1}
              value={Math.round(volume * 100)}
              aria-valuetext={`${Math.round(volume * 100)}%`}
              onChange={(event) => player.setVolume(Number(event.target.value) / 100)}
            />
          </label>
        </div>
      </header>

      <Stage api={api} player={player} tracks={tracks} deck={deck} onLoadDeck1={load} />

      <section className="library" aria-labelledby="library-title">
        <div className="library-head">
          <h2 id="library-title">{t.library.title}</h2>
        </div>

        <div className="toolbar">
          <form
            className="source"
            onSubmit={(event) => {
              event.preventDefault();
              if (folder.trim() !== "") scan(folder);
            }}
          >
            <label className="field-label" htmlFor="folder">
              {t.library.folder}
            </label>
            <input
              id="folder"
              className="source-path"
              value={folder}
              placeholder={t.library.folderPlaceholder}
              spellCheck={false}
              autoComplete="off"
              onChange={(event) => setTypedFolder(event.target.value)}
            />
            {api.browse && (
              <button
                type="button"
                className="button button-outline"
                disabled={busy || browsing}
                onClick={() => void browse()}
              >
                {t.library.browse}
              </button>
            )}
            {/* With Browse, the chosen folder is read at once, and Enter reads a typed one. */}
            {!api.browse && (
              <button
                type="submit"
                className="button button-outline"
                disabled={busy || folder.trim() === ""}
              >
                {t.library.scan}
              </button>
            )}
          </form>
          <nav className="actions" aria-label={t.library.actions}>
            {loose > 0 && (
              <button
                type="button"
                className="button button-outline"
                onClick={() => void run(api.organizeLoose)}
                disabled={busy}
                title={t.library.looseHint(loose)}
              >
                {t.library.loose}
                <span className="badge">{loose}</span>
              </button>
            )}
            <button
              type="button"
              className="button button-outline"
              onClick={() => setDialog("organize")}
              disabled={empty}
            >
              {t.library.organize}
            </button>
            <button
              type="button"
              className="button button-tomato"
              onClick={() => setDialog("export")}
              disabled={empty}
            >
              {t.library.export}
            </button>
          </nav>
        </div>

        <div className="status">
          {job?.kind ? (
            <>
              <progress
                max={Math.max(job.total, 1)}
                value={job.done}
                aria-label={t.library.job[job.kind]}
              />
              <span>{t.library.progress(t.library.job[job.kind], job.done, job.total)}</span>
              <span className="status-file">{job.current}</span>
              <button type="button" className="link-button" onClick={cancel}>
                {t.library.stop}
              </button>
            </>
          ) : null}
          <span role="status" data-error={notice.error || undefined}>
            {job ? "" : notice.text(t)}
          </span>
          {!job && notice.details && notice.details.length > 0 && (
            <details className="problems">
              <summary>{t.library.problems(notice.details.length)}</summary>
              <ul>
                {notice.details.map((detail) => (
                  <li key={`${detail.file} ${detail.code}`}>{fileProblemText(t, detail)}</li>
                ))}
              </ul>
            </details>
          )}
          {library.undoable > 0 && !busy && (
            <button
              type="button"
              className="link-button"
              onClick={() => void run(api.undoOrganize)}
              title={t.library.undoHint(library.undoable)}
            >
              {t.library.undo}
            </button>
          )}
        </div>

        {pending.length > 0 && !job && hiddenFor !== pendingKey && (
          <div className="pending" role="note">
            <button
              type="button"
              className="pending-close"
              aria-label={t.library.hidePending}
              title={t.library.hidePending}
              onClick={() => setHiddenFor(pendingKey)}
            >
              <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
                <path d="M1 1l10 10M11 1L1 11" stroke="currentColor" strokeWidth="2" />
              </svg>
            </button>
            <p>
              {t.library.pending(
                pending.length,
                [
                  ...pending.slice(0, 3).map((track) => track.title),
                  ...(pending.length > 3 ? [t.library.more(pending.length - 3)] : []),
                ].join(", "),
              )}{" "}
              <span className="pending-hint">{t.library.pendingHint}</span>
            </p>
            <div className="pending-actions">
              <button
                type="button"
                className="link-button"
                onClick={() => setFilters({ ...EMPTY_FILTERS, notAnalyzed: true })}
              >
                {t.library.showPending}
              </button>
              <button
                type="button"
                className="button button-ink"
                onClick={() => void run(api.analyze)}
                disabled={busy}
              >
                {t.library.analyzePending(pending.length)}
              </button>
            </div>
          </div>
        )}

        <Filters
          filters={filters}
          pending={pending.length}
          genres={genres}
          deckKey={deck?.key ?? null}
          shown={filtered.length}
          total={tracks.length}
          onChange={setFilters}
        />
        {tracks.length > 1 && (
          <div className="set-order">
            <button
              type="button"
              className="button button-outline"
              aria-pressed={arranged}
              onClick={newSet}
            >
              <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
                <path
                  d="M2 4h3.5l5 8H14M2 12h3.5l1.6-2.6M10.5 4H14m0 0-2-2m2 2-2 2m2 6-2-2m2 2-2 2"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
              {arranged ? t.set.again : t.set.order}
            </button>
            {arranged && (
              <button
                type="button"
                className="link-button"
                onClick={() => {
                  setSetPlan(null);
                  setManual(null);
                }}
              >
                {t.set.columns}
              </button>
            )}
          </div>
        )}
        {tracks.length === 0 ? (
          <div className="empty">
            <p>{root ? t.library.emptyFolder : t.library.empty}</p>
          </div>
        ) : (
          <LibraryTable
            api={api}
            tracks={rows}
            genres={knownGenres}
            sort={arranged ? null : sort}
            deck={deck}
            player={player}
            fits={fits}
            cursor={cursorId}
            onPlay={playOn}
            onMove={(id, target, after) => {
              // Moving keeps every track, also those hidden by the filters, in its place.
              const order = manual ?? rows.map((track) => track.id);
              const all = [
                ...order,
                ...tracks.map((tr) => tr.id).filter((x) => !order.includes(x)),
              ];
              setManual(moveId(all, id, target, after));
            }}
            onSort={(next) => {
              setManual(null);
              setSetPlan(null);
              setSort(next);
            }}
            onLoad={load}
            onEdit={updateTrack}
            onClearFilters={() => setFilters(EMPTY_FILTERS)}
          />
        )}
      </section>

      {footer && <footer className="footer">{footer}</footer>}

      {dialog === "organize" && (
        <OrganizeDialog
          api={api}
          onConfirm={(planId) => {
            setDialog(null);
            void run(() => api.organize(planId));
          }}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === "export" && (
        <ExportDialog
          api={api}
          onConfirm={(serial) => {
            setDialog(null);
            void run(() => api.export(serial));
          }}
          onClose={() => setDialog(null)}
        />
      )}
    </div>
  );
}
