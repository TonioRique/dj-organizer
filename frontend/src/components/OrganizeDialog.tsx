import { useRequest } from "../hooks/useRequest";
import { useI18n } from "../i18n/I18n";
import { problemText } from "../i18n/text";
import { fileNameOf, folderOf } from "../lib/library";
import type { Api, Move } from "../lib/types";
import { Dialog } from "./Dialog";

type Props = {
  api: Api;
  /** Receives the id of the plan on screen, so that exactly this plan is carried out. */
  onConfirm: (planId: string) => void;
  onClose: () => void;
};

export function OrganizeDialog({ api, onConfirm, onClose }: Props) {
  const { t } = useI18n();
  const { data: plan, error } = useRequest("plan", api.organizePlan);
  const moves = plan?.moves ?? [];
  const byFolder = new Map<string, Move[]>();
  for (const move of moves) {
    const folder = folderOf(move.to);
    byFolder.set(folder, [...(byFolder.get(folder) ?? []), move]);
  }

  return (
    <Dialog
      title={t.organize.title}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="button button-outline" onClick={onClose}>
            {plan && moves.length === 0 ? t.dialog.close : t.dialog.cancel}
          </button>
          <button
            type="button"
            className="button button-ink"
            onClick={() => plan && onConfirm(plan.planId)}
            disabled={moves.length === 0}
          >
            {t.organize.move(moves.length)}
          </button>
        </>
      }
    >
      {error ? (
        <p className="dialog-lead warning" role="alert">
          {problemText(t, error)}
        </p>
      ) : !plan ? (
        <p className="dialog-lead">{t.organize.working}</p>
      ) : moves.length === 0 ? (
        <p>{t.organize.nothing}</p>
      ) : (
        <>
          <p className="dialog-lead">{t.organize.lead}</p>
          <p className="note">{t.organize.rekordbox}</p>
          <ul className="move-groups">
            {[...byFolder].map(([folder, group]) => (
              <li key={folder}>
                <h3 className="move-folder">
                  {folder}/ <span className="move-count">{group.length}</span>
                </h3>
                <ul className="move-list">
                  {group.map((move) => (
                    <li key={move.trackId}>
                      {fileNameOf(move.to)}
                      <span className="move-from">
                        {t.organize.from(`${folderOf(move.from) || "."}/`)}
                      </span>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        </>
      )}
    </Dialog>
  );
}
