import { useRequest } from "../hooks/useRequest";
import { fileNameOf, folderOf, plural } from "../lib/library";
import type { Api, Move } from "../lib/types";
import { Dialog } from "./Dialog";

type Props = {
  api: Api;
  /** Receives the id of the plan on screen, so that exactly this plan is carried out. */
  onConfirm: (planId: string) => void;
  onClose: () => void;
};

export function OrganizeDialog({ api, onConfirm, onClose }: Props) {
  const { data: plan, error } = useRequest("plan", api.organizePlan);
  const moves = plan?.moves ?? [];
  const byFolder = new Map<string, Move[]>();
  for (const move of moves) {
    const folder = folderOf(move.to);
    byFolder.set(folder, [...(byFolder.get(folder) ?? []), move]);
  }

  return (
    <Dialog
      title="Organize by genre"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="button" onClick={onClose}>
            {plan && moves.length === 0 ? "Close" : "Cancel"}
          </button>
          <button
            type="button"
            className="button button-primary"
            onClick={() => plan && onConfirm(plan.planId)}
            disabled={moves.length === 0}
          >
            Move {plural(moves.length, "file")}
          </button>
        </>
      }
    >
      {error ? (
        <p className="dialog-lead warning" role="alert">
          {error}
        </p>
      ) : !plan ? (
        <p className="dialog-lead">Working out the moves…</p>
      ) : moves.length === 0 ? (
        <p>Every track is already in its genre folder.</p>
      ) : (
        <>
          <p className="dialog-lead">
            Each track goes into a folder named after its genre. Nothing is overwritten or deleted,
            and you can undo this from the top bar.
          </p>
          <p className="note">
            Rekordbox and other DJ software remember where each file was. After the move, tracks you
            already imported show as missing there until you relocate them.
          </p>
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
                      <span className="move-from">from {folderOf(move.from) || "."}/</span>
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
