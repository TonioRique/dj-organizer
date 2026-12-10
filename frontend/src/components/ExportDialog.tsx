import { useState } from "react";
import { formatSize, planExport, type ExportStatus } from "../lib/library";
import type { Drive, Track } from "../lib/types";
import { Dialog } from "./Dialog";

type Props = {
  open: boolean;
  tracks: Track[];
  drives: Drive[];
  progress: number | null;
  onCopy: (driveId: string) => void;
  onClose: () => void;
};

const STATUS_LABEL: Record<ExportStatus, string> = {
  new: "New on the drive",
  changed: "Changed since the last copy",
  same: "Already there",
};

export function ExportDialog({ open, tracks, drives, progress, onCopy, onClose }: Props) {
  const [driveId, setDriveId] = useState(drives[0]?.id ?? "");
  const drive = drives.find((d) => d.id === driveId) ?? drives[0];
  if (!drive) return null;

  const plan = planExport(tracks, drive);
  const count = (status: ExportStatus) => plan.items.filter((item) => item.status === status).length;
  const toCopy = count("new") + count("changed");
  const copying = progress !== null;

  return (
    <Dialog
      open={open}
      title="Export to USB"
      onClose={copying ? () => undefined : onClose}
      footer={
        <>
          <button type="button" className="button" onClick={onClose} disabled={copying}>
            {toCopy === 0 ? "Close" : "Cancel"}
          </button>
          <button
            type="button"
            className="button button-primary"
            disabled={copying || toCopy === 0 || !plan.fitsOnDrive}
            onClick={() => onCopy(drive.id)}
          >
            {copying ? "Copying…" : `Copy ${toCopy} ${toCopy === 1 ? "file" : "files"}`}
          </button>
        </>
      }
    >
      <fieldset className="drives" disabled={copying}>
        <legend className="field-label">Drive</legend>
        {drives.map((d) => (
          <label key={d.id} className="drive">
            <input type="radio" name="drive" value={d.id} checked={d.id === drive.id} onChange={() => setDriveId(d.id)} />
            <span className="drive-name">
              {d.label} ({d.letter})
            </span>
            <span className="drive-meta">
              {d.fileSystem}, {formatSize(d.freeKb)} free
            </span>
          </label>
        ))}
      </fieldset>

      <dl className="export-summary">
        {(["new", "changed", "same"] as const).map((status) => (
          <div key={status} data-status={status}>
            <dt>{STATUS_LABEL[status]}</dt>
            <dd>{count(status)}</dd>
          </div>
        ))}
      </dl>

      {copying ? (
        <div className="progress-block">
          <progress max={1} value={progress} aria-label="Copying files" />
          <p>
            {Math.round(progress * toCopy)} of {toCopy} files copied
          </p>
        </div>
      ) : toCopy === 0 ? (
        <p className="dialog-lead">This drive already has every track. Nothing to copy.</p>
      ) : plan.fitsOnDrive ? (
        <p className="dialog-lead">
          {formatSize(plan.toCopyKb)} to copy. Files that are only on the drive stay where they are; nothing on it is
          deleted.
        </p>
      ) : (
        <p className="dialog-lead warning" role="alert">
          {drive.label} has {formatSize(drive.freeKb)} free and this copy needs {formatSize(plan.toCopyKb)}. Pick
          another drive or free some space on it.
        </p>
      )}
    </Dialog>
  );
}
