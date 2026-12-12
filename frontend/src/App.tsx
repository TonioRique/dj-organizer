import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Player, usePlayer } from "./audio/player";
import { ExportDialog } from "./components/ExportDialog";
import { Filters } from "./components/Filters";
import { LibraryTable } from "./components/LibraryTable";
import { OrganizeDialog } from "./components/OrganizeDialog";
import { Stage } from "./components/Stage";
import { UNKNOWN_GENRE } from "./lib/genres";
import { useLibrary } from "./hooks/useLibrary";
import { useI18n } from "./i18n/I18n";
import { fileProblemText } from "./i18n/text";
import type { Language } from "./lib/camelot";
import {
  EMPTY_FILTERS,
  filterTracks,
  genresOf,
  needsAnalysis,
  sortTracks,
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
  const [typedFolder, setTypedFolder] = useState<string | null>(null);
  const [browsing, setBrowsing] = useState(false);
  const [filters, setFilters] = useState<FilterState>(EMPTY_FILTERS);
  const [sort, setSort] = useState<Sort>(FIRST_SORT);
  const [deckId, setDeckId] = useState<string | null>(null);
  const [dialog, setDialog] = useState<"organize" | "export" | null>(null);

  const { tracks, root } = library;
  const folder = typedFolder ?? root;
  const filtered = useMemo(() => filterTracks(tracks, filters), [tracks, filters]);
  const rows = useMemo(() => sortTracks(filtered, sort), [filtered, sort]);
  const genres = useMemo(() => genresOf(tracks), [tracks]);
  const knownGenres = useMemo(
    () => [...new Set([...genres, ...library.genres])].sort((a, b) => a.localeCompare(b)),
    [genres, library.genres],
  );
  // Until a track is picked, the deck shows the first one by tempo. It does not follow the
  // filters or the sorting, so the deck never changes under the hand.
  const firstTrack = useMemo(() => sortTracks(tracks, FIRST_SORT)[0] ?? null, [tracks]);
  const deck: Track | null = tracks.find((track) => track.id === deckId) ?? firstTrack;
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

      <Stage api={api} player={player} tracks={tracks} deck={deck} />

      <section className="library" aria-labelledby="library-title">
        <div className="library-head">
          <h2 id="library-title">{t.library.title}</h2>
          <p>{t.library.hint}</p>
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
        {tracks.length === 0 ? (
          <div className="empty">
            <p>{root ? t.library.emptyFolder : t.library.empty}</p>
          </div>
        ) : (
          <LibraryTable
            api={api}
            tracks={rows}
            genres={knownGenres}
            sort={sort}
            deck={deck}
            onSort={setSort}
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
