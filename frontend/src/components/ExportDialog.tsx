import { useState } from "react";
import { useRequest } from "../hooks/useRequest";
import { useI18n } from "../i18n/I18n";
import { problemText } from "../i18n/text";
import type { Api, Drive, ExportPlan } from "../lib/types";
import { Dialog } from "./Dialog";

type Props = {
  api: Api;
  onConfirm: (serial: string) => void;
  onClose: () => void;
};

export function ExportDialog({ api, onConfirm, onClose }: Props) {
  const { t } = useI18n();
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

  async function pick() {
    if (await api.pickDrive?.()) {
      setChosen(null);
      setAttempt((n) => n + 1);
    }
  }

  return (
    <Dialog
      title={t.export.title}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="button button-outline" onClick={onClose}>
            {plan.data && toCopy === 0 ? t.dialog.close : t.dialog.cancel}
          </button>
          <button
            type="button"
            className="button button-ink"
            disabled={!drive || !plan.data?.fits || toCopy === 0}
            onClick={() => drive && onConfirm(drive.serial)}
          >
            {t.export.copy(toCopy)}
          </button>
        </>
      }
    >
      {drives.data && drives.data.length > 0 && (
        <fieldset className="drives">
          <legend className="field-label">{t.export.drive}</legend>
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
                {d.free < 0 ? d.label : `${d.label || t.export.unnamed} (${d.root.slice(0, 2)})`}
              </span>
              {d.free >= 0 && (
                <span className="drive-meta">{t.export.free(d.fileSystem, t.size(d.free))}</span>
              )}
            </label>
          ))}
        </fieldset>
      )}

      {error ? (
        <p className="dialog-lead warning" role="alert">
          {problemText(t, error)}
        </p>
      ) : drives.data?.length === 0 ? (
        <p className="dialog-lead">{api.pickDrive ? t.export.pickLead : t.export.noDrive}</p>
      ) : drive && plan.data ? (
        <PlanSummary drive={drive} plan={plan.data} />
      ) : (
        <p className="dialog-lead">{t.export.comparing}</p>
      )}

      {api.pickDrive && drives.data && (
        <div>
          <button type="button" className="button button-outline" onClick={() => void pick()}>
            {drives.data.length === 0 ? t.export.pick : t.export.change}
          </button>
        </div>
      )}
      {!api.pickDrive && (error || drives.data?.length === 0) && (
        <div>
          <button
            type="button"
            className="button button-outline"
            onClick={() => setAttempt((n) => n + 1)}
          >
            {t.export.checkAgain}
          </button>
        </div>
      )}
    </Dialog>
  );
}

function PlanSummary({ drive, plan }: { drive: Drive; plan: ExportPlan }) {
  const { t } = useI18n();
  const isNew = plan.copy.filter((item) => item.status === "new").length;
  const counts = [
    { status: "new", label: t.export.new, count: isNew },
    { status: "changed", label: t.export.changed, count: plan.copy.length - isNew },
    { status: "same", label: t.export.same, count: plan.same },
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
          {t.export.noSpace(t.size(plan.needed), t.size(plan.free))}
        </p>
      ) : plan.copy.length === 0 ? (
        <p className="dialog-lead">{t.export.nothing}</p>
      ) : (
        <p className="dialog-lead">
          {t.export.toCopy(t.size(plan.bytes))} <strong>{drive.dest}</strong>. {t.export.keeps}
        </p>
      )}
      {plan.extra > 0 && <p className="note">{t.export.extra(plan.extra)}</p>}
      {plan.tooBig.length > 0 && <p className="note">{t.export.tooBig(plan.tooBig.join(", "))}</p>}
      <p className="note">{t.export.rekordbox}</p>
    </>
  );
}
