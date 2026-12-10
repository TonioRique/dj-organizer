import { useMemo, useState } from "react";
import { BpmEnergyPlot } from "./components/BpmEnergyPlot";
import { CamelotWheel } from "./components/CamelotWheel";
import { ExportDialog } from "./components/ExportDialog";
import { Filters } from "./components/Filters";
import { LibraryTable } from "./components/LibraryTable";
import { OrganizeDialog } from "./components/OrganizeDialog";
import { useProgress } from "./hooks/useProgress";
import { musicalName } from "./lib/camelot";
import {
  countByKey,
  EMPTY_FILTERS,
  filterTracks,
  formatSize,
  genresOf,
  planExport,
  planOrganize,
  sortTracks,
  type Filters as FilterState,
  type Sort,
} from "./lib/library";
import { MUSIC_FOLDER, useLibrary } from "./lib/store";

type Job = "scan" | "detect" | "export";

export function App() {
  const [state, dispatch] = useLibrary();
  const [filters, setFilters] = useState<FilterState>(EMPTY_FILTERS);
  const [sort, setSort] = useState<Sort>({ key: "bpm", direction: "asc" });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [dialog, setDialog] = useState<"organize" | "export" | null>(null);
  const [job, setJob] = useState<Job | null>(null);
  const [message, setMessage] = useState(`${state.tracks.length} tracks in ${MUSIC_FOLDER}`);
  const { progress, run } = useProgress();

  const { tracks } = state;
  const filtered = useMemo(() => filterTracks(tracks, filters), [tracks, filters]);
  const rows = useMemo(() => sortTracks(filtered, sort), [filtered, sort]);
  const visible = useMemo(() => new Set(filtered.map((t) => t.id)), [filtered]);
  const counts = useMemo(() => countByKey(tracks), [tracks]);
  const genres = useMemo(() => genresOf(tracks), [tracks]);
  const moves = useMemo(() => planOrganize(tracks), [tracks]);
  const missing = tracks.filter((t) => t.bpm === null || t.key === null);
  const selected = tracks.find((t) => t.id === selectedId) ?? null;
  const busy = job !== null;

  function scan() {
    setJob("scan");
    setMessage(`Scanning ${MUSIC_FOLDER}…`);
    run(tracks.length, () => {
      setJob(null);
      setMessage(
        `Found ${tracks.length} tracks. ${missing.length ? `${missing.length} still need BPM or key.` : "Every track has BPM and key."}`,
      );
    });
  }

  function detect() {
    const ids = missing.map((t) => t.id);
    setJob("detect");
    setMessage(`Reading the audio of ${ids.length} ${ids.length === 1 ? "track" : "tracks"}…`);
    run(ids.length * 6, () => {
      dispatch({ type: "detected", ids });
      setJob(null);
      setMessage(`Detected BPM and key for ${ids.length} ${ids.length === 1 ? "track" : "tracks"}.`);
    });
  }

  function organize() {
    const count = moves.length;
    dispatch({ type: "organized", moves });
    setDialog(null);
    setMessage(`Moved ${count} ${count === 1 ? "file" : "files"} into ${genres.length} genre folders.`);
  }

  function undoOrganize() {
    const count = state.lastMoves?.length ?? 0;
    dispatch({ type: "undo-organize" });
    setMessage(`Put ${count} ${count === 1 ? "file" : "files"} back where they were.`);
  }

  function copyTo(driveId: string) {
    const drive = state.drives.find((d) => d.id === driveId);
    if (!drive) return;
    const plan = planExport(tracks, drive);
    const files = plan.items.filter((i) => i.status !== "same").length;
    setJob("export");
    setMessage(`Copying ${files} files to ${drive.label}…`);
    run(files, () => {
      dispatch({ type: "exported", driveId, plan });
      setJob(null);
      setDialog(null);
      setMessage(`Copied ${files} ${files === 1 ? "file" : "files"} (${formatSize(plan.toCopyKb)}) to ${drive.label} (${drive.letter}).`);
    });
  }

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <h1>DJ Organizer</h1>
          <p className="brand-sub">Library prep for the next set</p>
        </div>
        <div className="source">
          <span className="field-label">
            Music folder
          </span>
          <span className="source-path">
            {MUSIC_FOLDER}
          </span>
        </div>
        <nav className="actions" aria-label="Library actions">
          <button type="button" className="button" onClick={scan} disabled={busy}>
            Scan
          </button>
          <button type="button" className="button" onClick={detect} disabled={busy || missing.length === 0}>
            Detect BPM and key{missing.length > 0 && <span className="badge">{missing.length}</span>}
          </button>
          <button type="button" className="button" onClick={() => setDialog("organize")} disabled={busy}>
            Organize by genre
          </button>
          <button type="button" className="button button-primary" onClick={() => setDialog("export")} disabled={busy}>
            Export to USB
          </button>
        </nav>
        <div className="status" role="status">
          {job && job !== "export" && progress !== null ? (
            <progress max={1} value={progress} aria-label={message} />
          ) : null}
          <span>{message}</span>
          {state.lastMoves && !busy && (
            <button type="button" className="link-button" onClick={undoOrganize}>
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
                {selected?.key ? `Selected: ${selected.key}, ${musicalName(selected.key)}` : "Camelot notation"}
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
            <BpmEnergyPlot tracks={tracks} visible={visible} selectedId={selectedId} onSelect={setSelectedId} />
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
          <LibraryTable
            tracks={rows}
            sort={sort}
            selectedId={selectedId}
            onSort={setSort}
            onSelect={(id) => setSelectedId((current) => (current === id ? null : id))}
            onClearFilters={() => setFilters(EMPTY_FILTERS)}
          />
        </section>
      </main>

      <footer className="footer">
        <p>
          Demo with fictional tracks. Changes stay in this browser.{" "}
          <button
            type="button"
            className="link-button"
            onClick={() => {
              dispatch({ type: "reset" });
              setFilters(EMPTY_FILTERS);
              setSelectedId(null);
              setMessage("Demo library restored.");
            }}
          >
            Restore the demo library
          </button>
        </p>
      </footer>

      <OrganizeDialog
        open={dialog === "organize"}
        moves={moves}
        onConfirm={organize}
        onClose={() => setDialog(null)}
      />
      <ExportDialog
        open={dialog === "export"}
        tracks={tracks}
        drives={state.drives}
        progress={job === "export" ? progress : null}
        onCopy={copyTo}
        onClose={() => setDialog(null)}
      />
    </div>
  );
}
