import type { MouseEvent } from "react";
import { usePlayer, type Player } from "../audio/player";
import { useI18n } from "../i18n/I18n";
import { parseKey } from "../lib/camelot";
import type { Suggestion } from "../lib/library";
import type { Api, Track } from "../lib/types";
import { Cover } from "./Cover";
import { GenreBadge } from "./GenreBadge";

/** Where a card's cover and record are on screen, for the cover to fly from there. */
export type CardRects = { cover: DOMRect; disc: DOMRect };

type Props = {
  api: Api;
  player: Player;
  /** The track on deck 1: the suggestions follow it. */
  deck: Track | null;
  suggestions: Suggestion[];
  deck2Id: string | null;
  /** Below both decks: short cards in a row. */
  compact: boolean;
  onPick: (track: Track, from: CardRects | null) => void;
};

function rectsOf(event: MouseEvent<HTMLButtonElement>): CardRects | null {
  const cover = event.currentTarget.querySelector(".suggestion-cover");
  const disc = event.currentTarget.querySelector(".suggestion-disc");
  if (!cover || !disc) return null;
  return { cover: cover.getBoundingClientRect(), disc: disc.getBoundingClientRect() };
}

export function Suggestions({ api, player, deck, suggestions, deck2Id, compact, onPick }: Props) {
  const { t } = useI18n();
  const previewId = usePlayer(player, (s) => s.previewId);
  const audible = usePlayer(player, (s) => s.audible);
  const soundOn = usePlayer(player, (s) => s.soundOn);
  const preview = suggestions.find((s) => s.track.id === previewId)?.track ?? null;

  const status = (
    <div className="preview" aria-live="polite">
      {preview ? (
        <>
          <span className={audible ? "eq-bars on" : "eq-bars"} aria-hidden="true">
            <i />
            <i />
            <i />
            <i />
          </span>
          <span>
            {t.suggest.previewing(
              preview.title,
              `${preview.key}, ${t.number(preview.bpm ?? 0)} BPM`,
            )}
            {!soundOn && <span className="preview-muted"> {t.suggest.muted}.</span>}
          </span>
        </>
      ) : (
        <span>{t.suggest.hoverHint}</span>
      )}
    </div>
  );

  const list =
    !deck?.key || deck.bpm === null ? (
      <p className="suggest-none">{t.suggest.noKey}</p>
    ) : suggestions.length === 0 ? (
      <p className="suggest-none">{t.suggest.none}</p>
    ) : (
      <ul className="suggest-list">
        {suggestions.map(({ track, move, bpmDiff }) => {
          const onDeck2 = track.id === deck2Id;
          const minor = parseKey(track.key ?? "")?.mode === "A";
          const diff = `${bpmDiff > 0 ? "+" : bpmDiff < 0 ? "−" : ""}${t.number(
            Math.round(Math.abs(bpmDiff) * 10) / 10,
          )}%`;
          return (
            <li key={track.id}>
              <button
                type="button"
                className="suggestion"
                data-preview={previewId === track.id || undefined}
                data-on-deck={onDeck2 || undefined}
                aria-label={
                  onDeck2
                    ? t.suggest.alreadyOn2(track.title)
                    : t.suggest.loadTo2(track.title, track.key ?? "", t.number(track.bpm ?? 0))
                }
                onClick={(event) => !onDeck2 && onPick(track, rectsOf(event))}
                // The one on deck 2 is heard there: no preview on top of it.
                onMouseEnter={() => !onDeck2 && player.hover(track)}
                onMouseLeave={() => player.leave(track)}
                onFocus={() => !onDeck2 && player.hover(track)}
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
                    {onDeck2 && <span className="on-deck-badge">{t.suggest.onDeck2}</span>}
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
                      <span className="more">{t.suggest.why[move]}</span>
                    </span>
                    <span className="chip">
                      <strong>{t.number(track.bpm ?? 0)} BPM</strong> {diff}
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

  if (compact) {
    return (
      <section className="suggest suggest-strip" aria-label={t.suggest.title}>
        <div className="suggest-strip-head">
          <h3>{t.suggest.stripTitle(deck?.title ?? "")}</h3>
          <p>{t.suggest.stripLead}</p>
        </div>
        {status}
        {list}
      </section>
    );
  }
  return (
    <aside className="suggest" aria-label={t.suggest.title}>
      <h2>{t.suggest.title}</h2>
      <p className="suggest-lead">{t.suggest.toDeck2}</p>
      {list}
      {status}
    </aside>
  );
}
