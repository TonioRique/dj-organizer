import { useState } from "react";
import { useRequest } from "../hooks/useRequest";
import { formatSize, plural } from "../lib/library";
import type { Api, Drive, ExportPlan } from "../lib/types";
import { Dialog } from "./Dialog";

type Props = {
  api: Api;
  onConfirm: (serial: string) => void;
  onClose: () => void;
};

export function ExportDialog({ api, onConfirm, onClose }: Props) {
  const [attempt, setAttempt] = useState(0);
  const [chosen, setChosen] = useState<string | null>(null);
  const drives = useRequest(`drives ${attempt}`, api.drives);
  // The drive used last time comes first.
  const drive = drives.data?.find((d) => d.serial === chosen) ?? drives.data?.[0];
  const plan = useRequest<ExportPlan | null>(`plan ${attempt} ${drive?.serial}`, async () =>
    drive ? api.exportPlan(drive.serial) : null,
  );
  const toCopy = plan.data?.copy.length ?? 0;
  const error = drives.error ?? plan.error;

  return (
    <Dialog
      title="Export to USB"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="button" onClick={onClose}>
            {plan.data && toCopy === 0 ? "Close" : "Cancel"}
          </button>
          <button
            type="button"
            className="button button-primary"
            disabled={!drive || !plan.data?.fits || toCopy === 0}
            onClick={() => drive && onConfirm(drive.serial)}
          >
            Copy {plural(toCopy, "file")}
          </button>
        </>
      }
    >
      {drives.data && drives.data.length > 0 && (
        <fieldset className="drives">
          <legend className="field-label">Drive</legend>
          {drives.data.map((d) => (
            <label key={d.serial} className="drive">
              <input
                type="radio"
                name="drive"
                value={d.serial}
                checked={d.serial === drive?.serial}
                onChange={() => setChosen(d.serial)}
              />
              <span className="drive-name">
                {d.label || "Unnamed drive"} ({d.root.slice(0, 2)})
              </span>
              <span className="drive-meta">
                {d.fileSystem}, {formatSize(d.free)} free
              </span>
            </label>
          ))}
        </fieldset>
      )}

      {error ? (
        <p className="dialog-lead warning" role="alert">
          {error}
        </p>
      ) : drives.data?.length === 0 ? (
        <p className="dialog-lead">No USB drive found. Connect one and check again.</p>
      ) : drive && plan.data ? (
        <PlanSummary drive={drive} plan={plan.data} />
      ) : (
        <p className="dialog-lead">Comparing your library with the drive…</p>
      )}

      {(error || drives.data?.length === 0) && (
        <div>
          <button type="button" className="button" onClick={() => setAttempt((n) => n + 1)}>
            Check again
          </button>
        </div>
      )}
    </Dialog>
  );
}

function PlanSummary({ drive, plan }: { drive: Drive; plan: ExportPlan }) {
  const isNew = plan.copy.filter((item) => item.status === "new").length;
  const counts = [
    { status: "new", label: "New on the drive", count: isNew },
    { status: "changed", label: "Changed since the last copy", count: plan.copy.length - isNew },
    { status: "same", label: "Already there", count: plan.same },
  ];
  return (
    <>
      <dl className="export-summary">
        {counts.map(({ status, label, count }) => (
          <div key={status} data-status={status}>
            <dt>{label}</dt>
            <dd>{count}</dd>
          </div>
        ))}
      </dl>
      {!plan.fits ? (
        <p className="dialog-lead warning" role="alert">
          This copy needs {formatSize(plan.needed)} and the drive has {formatSize(plan.free)} free.
          Pick another drive or free some space on it.
        </p>
      ) : plan.copy.length === 0 ? (
        <p className="dialog-lead">This drive already has every track. Nothing to copy.</p>
      ) : (
        <p className="dialog-lead">
          {formatSize(plan.bytes)} to copy into <strong>{drive.dest}</strong>. Nothing on the drive
          is deleted.
        </p>
      )}
      {plan.extra > 0 && (
        <p className="note">
          {plural(plan.extra, "track")} on the drive {plan.extra === 1 ? "is" : "are"} not in the
          library, or {plan.extra === 1 ? "is" : "are"} in another folder there. Files you organized
          after the last export appear twice until you delete the old copies.
        </p>
      )}
      {plan.tooBig.length > 0 && (
        <p className="note">
          Skipped, because FAT32 does not take files over 4 GB: {plan.tooBig.join(", ")}
        </p>
      )}
      <p className="note">
        This copies the music files. Rekordbox playlists, beat grids and hot cues are not included;
        for those, export the drive from Rekordbox.
      </p>
    </>
  );
}
