import { useEffect, useMemo, useRef, useState } from "react";
import { usePlayer, type Player } from "../audio/player";
import { useI18n } from "../i18n/I18n";
import { suggestionsFor } from "../lib/library";
import type { Api, Track } from "../lib/types";
import { Cover } from "./Cover";
import { Deck } from "./Deck";
import { Suggestions, type CardRects } from "./Suggestions";

type Props = {
  api: Api;
  player: Player;
  tracks: Track[];
  /** The track on deck 1. */
  deck: Track | null;
};

/**
 * idle: nothing moving. grow: the record grows out of the card while the room for deck 2
 * opens. fly: cover and record travel to deck 2. reveal: deck 2's parts come in. enter:
 * another track rises into deck 2 from below.
 */
type Phase = "idle" | "grow" | "fly" | "reveal" | "enter";

type Flight = { track: Track; from: CardRects };

const GROW_MS = 560;
const FLY_MS = 820;
const REVEAL_MS = 1200;

function prefersLessMotion(): boolean {
  return typeof window === "undefined" || !window.matchMedia
    ? true
    : window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function canAnimate(element: Element | null): element is HTMLElement {
  return !!element && typeof (element as HTMLElement).animate === "function";
}

/** Deck 1, and once a suggestion is picked, the mixer and deck 2 beside it. */
export function Stage({ api, player, tracks, deck }: Props) {
  const { t } = useI18n();
  const [deck2Id, setDeck2Id] = useState<string | null>(null);
  const [phase, setPhase] = useState<Phase>("idle");
  const [flight, setFlight] = useState<Flight | null>(null);
  const [entering, setEntering] = useState(0);
  const crossfader = usePlayer(player, (s) => s.crossfader);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const landed = useRef(true);
  const coverTarget = useRef<HTMLDivElement>(null);
  const jogTarget = useRef<HTMLDivElement>(null);
  const flyingCover = useRef<HTMLDivElement>(null);
  const flyingDisc = useRef<HTMLDivElement>(null);

  const deck2 = tracks.find((track) => track.id === deck2Id) ?? null;
  const opened = deck2 !== null;
  const suggestions = useMemo(() => suggestionsFor(tracks, deck), [tracks, deck]);

  useEffect(() => {
    const pending = timers.current;
    return () => pending.forEach(clearTimeout);
  }, []);

  function later(action: () => void, ms: number) {
    timers.current.push(setTimeout(action, ms));
  }

  function land() {
    // Called by the animation's end, or by the timer behind it: only the first one counts.
    if (landed.current) return;
    landed.current = true;
    setFlight(null);
    setPhase("reveal");
    later(() => setPhase("idle"), REVEAL_MS);
  }

  /** Cover and record fly from where they are now to deck 2's cover and record. */
  function fly(from: CardRects, grown: DOMRect) {
    const cover = flyingCover.current;
    const disc = flyingDisc.current;
    const coverTo = coverTarget.current?.getBoundingClientRect();
    const discTo = jogTarget.current?.getBoundingClientRect();
    if (!canAnimate(cover) || !canAnimate(disc) || !coverTo || !discTo) return land();
    setPhase("fly");
    const box = (r: DOMRect | DOMRectReadOnly) => ({
      left: `${r.left}px`,
      top: `${r.top}px`,
      width: `${r.width}px`,
      height: `${r.height}px`,
    });
    const middle = (a: DOMRect, b: DOMRect, lift: number) => ({
      left: `${a.left * 0.4 + b.left * 0.6}px`,
      top: `${Math.min(a.top, b.top) - lift}px`,
      width: `${a.width * 0.4 + b.width * 0.6}px`,
      height: `${a.height * 0.4 + b.height * 0.6}px`,
      offset: 0.55,
    });
    const options = { duration: FLY_MS, easing: "cubic-bezier(.45,0,.2,1)", fill: "forwards" };
    cover.animate(
      [box(from.cover), middle(from.cover, coverTo, 24), box(coverTo)],
      options as KeyframeAnimationOptions,
    );
    disc.animate(
      [
        { ...box(grown), transform: "rotate(220deg)" },
        { ...middle(grown, discTo, 14), transform: "rotate(520deg)" },
        { ...box(discTo), transform: "rotate(760deg)" },
      ],
      { ...options, duration: FLY_MS + 80 } as KeyframeAnimationOptions,
    ).onfinish = () => land();
  }

  function pick(track: Track, from: CardRects | null) {
    player.stopPreview();
    player.decks[1].load(track, true);
    const first = !opened;
    setDeck2Id(track.id);
    if (prefersLessMotion() || !from) {
      setPhase("idle");
      return;
    }
    if (!first) {
      // The next ones rise into deck 2 from below.
      setEntering((n) => n + 1);
      setPhase("enter");
      later(() => setPhase("idle"), REVEAL_MS);
      return;
    }
    // The first time, the record grows where it is while the room for deck 2 opens.
    landed.current = false;
    // A tab in the background may never finish an animation: deck 2 shows up all the same.
    later(land, GROW_MS + FLY_MS + 900);
    setFlight({ track, from });
    setPhase("grow");
    requestAnimationFrame(() => {
      const disc = flyingDisc.current;
      const r = from.disc;
      const size = r.width * 1.9;
      const grown = new DOMRect(
        r.left + r.width / 2 - size / 2,
        r.top + r.height / 2 - size / 2,
        size,
        size,
      );
      if (!canAnimate(disc)) return land();
      disc.animate(
        [
          {
            left: `${r.left}px`,
            top: `${r.top}px`,
            width: `${r.width}px`,
            height: `${r.height}px`,
            transform: "rotate(0deg)",
          },
          {
            left: `${grown.left}px`,
            top: `${grown.top}px`,
            width: `${size}px`,
            height: `${size}px`,
            transform: "rotate(220deg)",
          },
        ],
        { duration: GROW_MS, easing: "cubic-bezier(.3,0,.2,1)", fill: "forwards" },
      );
      later(() => fly(from, grown), GROW_MS + 80);
    });
  }

  const hidden = phase === "grow" || phase === "fly";

  return (
    <div className="stage" data-layout={opened ? "two" : "one"}>
      <div className="stage-decks">
        <div className="stage-deck">
          <Deck api={api} player={player} index={0} track={deck} />
        </div>

        <div className="stage-mixer" data-pop={phase === "reveal" || undefined}>
          {opened && (
            <div className="mixer">
              <label className="crossfader">
                <span>{t.mixer.crossfader}</span>
                <span className="crossfader-track">
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={1}
                    value={Math.round(crossfader * 100)}
                    aria-label={t.mixer.crossfaderLabel}
                    onChange={(event) => player.setCrossfader(Number(event.target.value) / 100)}
                    onDoubleClick={() => player.setCrossfader(0.5)}
                  />
                </span>
              </label>
              <p className="mixer-ends" aria-hidden="true">
                <span>{t.deck.named(1)}</span>
                <span>{t.deck.named(2)}</span>
              </p>
              <p className="mixer-note">{t.mixer.note}</p>
            </div>
          )}
        </div>

        <div className="stage-side">
          {opened ? (
            <Deck
              key={entering}
              api={api}
              player={player}
              index={1}
              track={deck2}
              coverRef={coverTarget}
              jogRef={jogTarget}
              hidden={hidden}
              entrance={phase === "reveal" ? "reveal" : phase === "enter" ? "enter" : null}
            />
          ) : (
            <Suggestions
              api={api}
              player={player}
              deck={deck}
              suggestions={suggestions}
              deck2Id={deck2Id}
              compact={false}
              onPick={pick}
            />
          )}
        </div>
      </div>

      {opened && (
        <Suggestions
          api={api}
          player={player}
          deck={deck}
          suggestions={suggestions}
          deck2Id={deck2Id}
          compact
          onPick={pick}
        />
      )}

      {flight && (
        <div className="flight" aria-hidden="true">
          <div
            className="flight-disc"
            ref={flyingDisc}
            style={{
              left: flight.from.disc.left,
              top: flight.from.disc.top,
              width: flight.from.disc.width,
              height: flight.from.disc.height,
            }}
          >
            <svg viewBox="0 0 340 340">
              <circle cx="170" cy="170" r="160" className="platter-vinyl" />
              <circle cx="170" cy="170" r="136" className="platter-groove" />
              <circle cx="170" cy="170" r="112" className="platter-groove" />
              <circle cx="170" cy="170" r="88" className="platter-groove" />
              <circle cx="170" cy="170" r="56" className="platter-label" />
              <rect x="167" y="16" width="6" height="40" rx="3" fill="#fff0b3" />
            </svg>
          </div>
          <div
            className="flight-cover"
            ref={flyingCover}
            style={{
              left: flight.from.cover.left,
              top: flight.from.cover.top,
              width: flight.from.cover.width,
              height: flight.from.cover.height,
            }}
          >
            <Cover api={api} track={flight.track} />
          </div>
        </div>
      )}
    </div>
  );
}
