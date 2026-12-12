import type { DragEvent, MouseEvent } from "react";
import { usePlayer, type DeckIndex, type Player } from "../audio/player";
import { useI18n } from "../i18n/I18n";
import { parseKey } from "../lib/camelot";
import { roundBpm, TRACK_DRAG, type Suggestion } from "../lib/library";
import type { Api, Track } from "../lib/types";
import { Cover } from "./Cover";
import { GenreBadge } from "./GenreBadge";

/** Where a card's cover and record are on screen, for the cover to fly from there. */
export type CardRects = { cover: DOMRect; disc: DOMRect };

type Props = {
  api: Api;
  player: Player;
  /** The deck loaded last, whose track the suggestions follow. */
  reference: DeckIndex;
  /** The track on that deck. */
  track: Track | null;
  suggestions: Suggestion[];
  /** What is on deck 1 and deck 2 now. */
  deckIds: [string | null, string | null];
  /** Below both decks: short cards in a row. */
  compact: boolean;
  /** A click: load it on the other deck than the one followed. */
  onPick: (track: Track, from: CardRects | null) => void;
};

function rectsOf(event: MouseEvent<HTMLButtonElement>): CardRects | null {
  const cover = event.currentTarget.querySelector(".suggestion-cover");
  const disc = event.currentTarget.querySelector(".suggestion-disc");
  if (!cover || !disc) return null;
  return { cover: cover.getBoundingClientRect(), disc: disc.getBoundingClientRect() };
}

export function Suggestions({
  api,
  player,
  reference,
  track: followed,
  suggestions,
  deckIds,
  compact,
  onPick,
}: Props) {
  const { t } = useI18n();
  const previewId = usePlayer(player, (s) => s.previewId);
  const soundOn = usePlayer(player, (s) => s.soundOn);
  const preview = suggestions.find((s) => s.track.id === previewId)?.track ?? null;
  const target = reference === 0 ? 2 : 1;

  // Only for screen readers: the spinning record on the card already shows it.
  const status = (
    <p className="visually-hidden" aria-live="polite">
      {preview ? t.suggest.previewing(preview.title) : ""}
      {preview && !soundOn ? `. ${t.suggest.muted}.` : ""}
    </p>
  );

  function dragStart(event: DragEvent<HTMLButtonElement>, track: Track) {
    player.stopPreview();
    event.dataTransfer.setData(TRACK_DRAG, track.id);
    event.dataTransfer.effectAllowed = "copy";
    // The little record is what travels under the pointer.
    const disc = event.currentTarget.querySelector(".suggestion-disc");
    if (disc && typeof event.dataTransfer.setDragImage === "function") {
      const { width, height } = disc.getBoundingClientRect();
      event.dataTransfer.setDragImage(disc, width / 2, height / 2);
    }
  }

  // Nothing that even almost mixes: the area goes away rather than explain why.
  if (suggestions.length === 0) return null;

  const list = (
    <ul className="suggest-list">
      {suggestions.map(({ track, move, bpmDiff, near, stretch }) => {
        const on = deckIds.indexOf(track.id);
        const onDeck = on === -1 ? null : on + 1;
        const minor = parseKey(track.key ?? "")?.mode === "A";
        const diff = `${bpmDiff > 0 ? "+" : bpmDiff < 0 ? "−" : ""}${t.number(
          Math.round(Math.abs(bpmDiff) * 10) / 10,
        )}%`;
        return (
          <li key={track.id}>
            <button
              type="button"
              className="suggestion"
              draggable={onDeck === null}
              data-preview={previewId === track.id || undefined}
              data-on-deck={onDeck ?? undefined}
              data-near={near || undefined}
              data-stretch={stretch ? true : undefined}
              aria-label={
                (stretch
                  ? `${t.suggest.stretch}, ${t.suggest.alike[stretch.alike]}: `
                  : near
                    ? `${t.suggest.near}: `
                    : "") +
                (onDeck !== null
                  ? t.suggest.alreadyOn(track.title, onDeck)
                  : t.suggest.loadTo(
                      track.title,
                      track.key ?? "",
                      t.number(roundBpm(track.bpm ?? 0)),
                      target,
                    ))
              }
              onClick={(event) => onDeck === null && onPick(track, rectsOf(event))}
              onDragStart={(event) => dragStart(event, track)}
              // One already on a deck is heard there: no preview on top of it.
              onMouseEnter={() => onDeck === null && player.hover(track)}
              onMouseLeave={() => player.leave(track)}
              onFocus={() => onDeck === null && player.hover(track)}
              onBlur={() => player.leave(track)}
            >
              <span className="suggestion-art">
                <span className="suggestion-disc" data-mode={minor ? "A" : "B"}>
                  <svg viewBox="0 0 340 340" aria-hidden="true">
                    <circle cx="170" cy="170" r="160" className="platter-vinyl" />
                    <circle cx="170" cy="170" r="136" className="platter-groove" />
                    <circle cx="170" cy="170" r="112" className="platter-groove" />
                    <circle cx="170" cy="170" r="88" className="platter-groove" />
                    <circle cx="170" cy="170" r="56" className="platter-label" />
                    <rect x="167" y="16" width="6" height="40" rx="3" fill="#fff0b3" />
                    <circle cx="170" cy="170" r="5" fill="#191b29" />
                  </svg>
                </span>
                <span className="suggestion-cover">
                  <Cover api={api} track={track} />
                </span>
              </span>
              <span className="suggestion-text">
                <span className="suggestion-head">
                  <span className="suggestion-title">{track.title}</span>
                  {stretch ? (
                    <span className="near-badge stretch-badge" title={t.suggest.stretchLabel}>
                      {t.suggest.stretch}
                    </span>
                  ) : (
                    near && (
                      <span className="near-badge" title={t.suggest.nearLabel}>
                        {t.suggest.near}
                      </span>
                    )
                  )}
                  {onDeck !== null && (
                    <span className="on-deck-badge">{t.suggest.onDeck(onDeck)}</span>
                  )}
                </span>
                <span className="suggestion-who more">
                  {track.artist && <span>{track.artist}</span>}
                  <GenreBadge genre={track.genre} />
                </span>
                <span className="suggestion-chips">
                  <span className="chip">
                    <span className="key-pill" data-mode={minor ? "A" : "B"}>
                      {track.key}
                    </span>
                    <span className="more">
                      {stretch ? t.suggest.alike[stretch.alike] : move && t.suggest.why[move]}
                    </span>
                  </span>
                  <span className="chip">
                    <strong>{t.number(roundBpm(track.bpm ?? 0))} BPM</strong> {diff}
                  </span>
                  {track.energy !== null && (
                    <span className="chip more">
                      {t.suggest.energy(track.energy)}
                      <span className="chip-meter" aria-hidden="true">
                        <span style={{ width: `${track.energy * 10}%` }} />
                      </span>
                    </span>
                  )}
                </span>
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );

  const following = (
    <span
      className="following"
      data-deck={reference + 1}
      title={t.suggest.followingLabel(reference + 1)}
      aria-label={t.suggest.followingLabel(reference + 1)}
    >
      {t.suggest.following(reference + 1)}
    </span>
  );

  if (compact) {
    return (
      <section className="suggest suggest-strip" aria-label={t.suggest.title}>
        <div className="suggest-strip-head">
          <h3>{t.suggest.stripTitle(followed?.title ?? "")}</h3>
          {following}
        </div>
        {status}
        {list}
      </section>
    );
  }
  return (
    <aside className="suggest" aria-label={t.suggest.title}>
      <div className="suggest-head">
        <h2>{t.suggest.title}</h2>
        {following}
      </div>
      {list}
      {status}
    </aside>
  );
}
