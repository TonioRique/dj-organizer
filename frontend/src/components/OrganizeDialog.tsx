import { fileNameOf, folderOf, type Move } from "../lib/library";
import { Dialog } from "./Dialog";

type Props = {
  open: boolean;
  moves: Move[];
  onConfirm: () => void;
  onClose: () => void;
};

export function OrganizeDialog({ open, moves, onConfirm, onClose }: Props) {
  const byFolder = new Map<string, Move[]>();
  for (const move of moves) {
    const folder = folderOf(move.to);
    byFolder.set(folder, [...(byFolder.get(folder) ?? []), move]);
  }

  return (
    <Dialog
      open={open}
      title="Organize by genre"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="button" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="button button-primary" onClick={onConfirm} disabled={moves.length === 0}>
            Move {moves.length} {moves.length === 1 ? "file" : "files"}
          </button>
        </>
      }
    >
      {moves.length === 0 ? (
        <p>Every track is already in its genre folder.</p>
      ) : (
        <>
          <p className="dialog-lead">
            Each track goes into a folder named after its genre. Nothing is renamed or deleted, and you can undo
            this from the top bar.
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
                      <span className="move-from">from {folderOf(move.from)}/</span>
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
