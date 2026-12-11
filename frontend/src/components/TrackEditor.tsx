import { useId, useState } from "react";
import { useI18n } from "../i18n/I18n";
import { ROLES, type Role, type Track, type TrackChanges } from "../lib/types";

type Props = {
  track: Track;
  genres: string[];
  onEdit: (id: string, changes: TrackChanges) => void;
  onClose: () => void;
};

/** What only the DJ knows about a track. Every change is saved on its own. */
export function TrackEditor({ track, genres, onEdit, onClose }: Props) {
  const { t } = useI18n();
  const listId = useId();
  const edit = (changes: TrackChanges) => onEdit(track.id, changes);

  return (
    <div className="editor" role="group" aria-label={t.table.edit(track.title)}>
      <label className="field">
        <span className="field-label">{t.editor.genre}</span>
        <SavedInput
          key={track.genre}
          value={track.genre}
          list={listId}
          onSave={(genre) => edit({ genre })}
        />
        <datalist id={listId}>
          {genres.map((genre) => (
            <option key={genre} value={genre} />
          ))}
        </datalist>
      </label>
      <label className="field">
        <span className="field-label">{t.editor.energy}</span>
        <select
          value={track.energyEstimated || track.energy === null ? "" : track.energy}
          onChange={(e) => edit({ energy: e.target.value ? Number(e.target.value) : null })}
        >
          <option value="">
            {track.energyEstimated && track.energy !== null
              ? t.editor.estimated(track.energy)
              : t.editor.useEstimate}
          </option>
          {Array.from({ length: 10 }, (_, index) => (
            <option key={index} value={index + 1}>
              {index + 1}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span className="field-label">{t.editor.role}</span>
        <select
          value={track.role ?? ""}
          onChange={(e) => edit({ role: (e.target.value || null) as Role | null })}
        >
          <option value="">{t.editor.noRole}</option>
          {ROLES.map((role) => (
            <option key={role} value={role}>
              {t.roles[role]}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span className="field-label">{t.editor.vibe}</span>
        <SavedInput
          key={track.vibe}
          value={track.vibe}
          placeholder={t.editor.vibePlaceholder}
          onSave={(vibe) => edit({ vibe })}
        />
      </label>
      <div className="editor-actions">
        {track.genreManual && (
          <button type="button" className="link-button" onClick={() => edit({ genre: "" })}>
            {t.editor.fileGenre}
          </button>
        )}
        <button type="button" className="link-button" onClick={onClose}>
          {t.editor.close}
        </button>
      </div>
      <p className="editor-path">{track.path}</p>
    </div>
  );
}

type SavedInputProps = {
  value: string;
  list?: string;
  placeholder?: string;
  onSave: (value: string) => void;
};

/** Saves when it loses focus or on Enter; Escape brings the saved value back. */
function SavedInput({ value, list, placeholder, onSave }: SavedInputProps) {
  const [draft, setDraft] = useState(value);
  return (
    <input
      type="text"
      value={draft}
      list={list}
      placeholder={placeholder}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        if (draft.trim() !== value) onSave(draft.trim());
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
        if (e.key === "Escape") setDraft(value);
      }}
    />
  );
}
