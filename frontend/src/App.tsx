import { useMemo, useState, type ReactNode } from "react";
import { BpmEnergyPlot } from "./components/BpmEnergyPlot";
import { CamelotWheel } from "./components/CamelotWheel";
import { ExportDialog } from "./components/ExportDialog";
import { Filters } from "./components/Filters";
import { LibraryTable } from "./components/LibraryTable";
import { OrganizeDialog } from "./components/OrganizeDialog";
import { useLibrary } from "./hooks/useLibrary";
import { musicalName } from "./lib/camelot";
import {
  countByKey,
  EMPTY_FILTERS,
  filterTracks,
  genresOf,
  needsAnalysis,
  plural,
  sortTracks,
  type Filters as FilterState,
  type Sort,
} from "./lib/library";
import type { Api, JobKind } from "./lib/types";

const JOB_LABEL: Record<JobKind, string> = {
  scan: "Reading tags",
  analyze: "Listening to the audio",
  organize: "Moving files",
  undo: "Putting files back",
  export: "Copying files",
};

type Props = { api: Api; footer?: ReactNode };

export function App({ api, footer }: Props) {
  const { library, loaded, job, notice, run, cancel, updateTrack } = useLibrary(api);
  const [typedFolder, setTypedFolder] = useState<string | null>(null);
  const [filters, setFilters] = useState<FilterState>(EMPTY_FILTERS);
  const [sort, setSort] = useState<Sort>({ key: "bpm", direction: "asc" });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [dialog, setDialog] = useState<"organize" | "export" | null>(null);

  const { tracks, root } = library;
  const folder = typedFolder ?? root;
  const filtered = useMemo(() => filterTracks(tracks, filters), [tracks, filters]);
  const rows = useMemo(() => sortTracks(filtered, sort), [filtered, sort]);
  const visible = useMemo(() => new Set(filtered.map((t) => t.id)), [filtered]);
  const counts = useMemo(() => countByKey(tracks), [tracks]);
  const genres = useMemo(() => genresOf(tracks), [tracks]);
  const knownGenres = useMemo(
    () => [...new Set([...genres, ...library.genres])].sort((a, b) => a.localeCompare(b)),
    [genres, library.genres],
  );
  const missing = tracks.filter(needsAnalysis).length;
  const selected = tracks.find((t) => t.id === selectedId) ?? null;
  const busy = job !== null || !loaded;
  const empty = busy || tracks.length === 0;

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <h1>DJ Organizer</h1>
          <p className="brand-sub">Library prep for the next set</p>
        </div>
        <form
          className="source"
          onSubmit={(event) => {
            event.preventDefault();
            void run(() => api.scan(folder)).then(() => setTypedFolder(null));
          }}
        >
          <label className="field-label" htmlFor="folder">
            Music folder
          </label>
          <input
            id="folder"
            className="source-path"
            value={folder}
            placeholder="D:\Music"
            spellCheck={false}
            autoComplete="off"
            onChange={(event) => setTypedFolder(event.target.value)}
          />
          <button type="submit" className="button" disabled={busy || folder.trim() === ""}>
            Scan
          </button>
        </form>
        <nav className="actions" aria-label="Library actions">
          <button
            type="button"
            className="button"
            onClick={() => void run(api.analyze)}
            disabled={busy || missing === 0}
            title="Detects the BPM, key and energy that the files do not have"
          >
            Analyze audio
            {missing > 0 && <span className="badge">{missing}</span>}
          </button>
          <button
            type="button"
            className="button"
            onClick={() => setDialog("organize")}
            disabled={empty}
          >
            Organize by genre
          </button>
          <button
            type="button"
            className="button button-primary"
            onClick={() => setDialog("export")}
            disabled={empty}
          >
            Export to USB
          </button>
        </nav>
        <div className="status">
          {job?.kind ? (
            <>
              <progress
                max={Math.max(job.total, 1)}
                value={job.done}
                aria-label={JOB_LABEL[job.kind]}
              />
              <span>
                {JOB_LABEL[job.kind]}, {job.done} of {job.total}
              </span>
              <span className="status-file">{job.current}</span>
              <button type="button" className="link-button" onClick={cancel}>
                Stop
              </button>
            </>
          ) : null}
          <span role="status" data-error={notice.error || undefined}>
            {job ? "" : notice.text}
          </span>
          {!job && notice.details && notice.details.length > 0 && (
            <details className="problems">
              <summary>{plural(notice.details.length, "problem")}</summary>
              <ul>
                {notice.details.map((detail) => (
                  <li key={detail}>{detail}</li>
                ))}
              </ul>
            </details>
          )}
          {library.undoable > 0 && !busy && (
            <button
              type="button"
              className="link-button"
              onClick={() => void run(api.undoOrganize)}
              title={`Puts ${plural(library.undoable, "file")} back where they were`}
            >
              Undo organize
            </button>
          )}
        </div>
      </header>

      <main className="workspace">
        <aside className="deck" aria-label="Harmonic mixing">
          <section className="panel">
            <h2 className="panel-title">
              <span>Harmonic key</span>
              <span className="panel-meta">
                {selected?.key
                  ? `Selected: ${selected.key}, ${musicalName(selected.key)}`
                  : "Camelot notation"}
              </span>
            </h2>
            <CamelotWheel
              counts={counts}
              selected={filters.compatibleWith}
              current={selected?.key ?? null}
              onSelect={(key) => setFilters((f) => ({ ...f, compatibleWith: key }))}
            />
            {selected?.key && filters.compatibleWith !== selected.key && (
              <button
                type="button"
                className="button button-wide"
                onClick={() => setFilters((f) => ({ ...f, compatibleWith: selected.key }))}
              >
                Show what mixes with {selected.title}
              </button>
            )}
          </section>
          <section className="panel">
            <BpmEnergyPlot
              tracks={tracks}
              visible={visible}
              selectedId={selectedId}
              onSelect={setSelectedId}
            />
          </section>
        </aside>

        <section className="library" aria-label="Library">
          <Filters
            filters={filters}
            genres={genres}
            shown={filtered.length}
            total={tracks.length}
            onChange={setFilters}
          />
          {tracks.length === 0 ? (
            <div className="empty">
              <p>
                {root
                  ? "There are no audio files in this folder."
                  : "Your tracks appear here after the first scan. Scanning only reads files, it changes nothing."}
              </p>
            </div>
          ) : (
            <LibraryTable
              tracks={rows}
              genres={knownGenres}
              sort={sort}
              selectedId={selectedId}
              onSort={setSort}
              onSelect={(id) => setSelectedId((current) => (current === id ? null : id))}
              onEdit={updateTrack}
              onClearFilters={() => setFilters(EMPTY_FILTERS)}
            />
          )}
        </section>
      </main>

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
