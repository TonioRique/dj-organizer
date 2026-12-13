import { useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import { usePlayer, type DeckIndex, type Player } from "../audio/player";
import { useI18n } from "../i18n/I18n";
import { seededRandom, suggestionsFor, TRACK_DRAG } from "../lib/library";
import type { Api, Track } from "../lib/types";
import { Cover } from "./Cover";
import { Deck } from "./Deck";
import { PhaseView } from "./PhaseView";
import { Suggestions, type CardRects } from "./Suggestions";
import { followBeats } from "../audio/beats";

type Props = {
  api: Api;
  player: Player;
  tracks: Track[];
  /** The track on deck 1. */
  deck: Track | null;
  /** Deck 1 follows the library's choice, so a track for it goes through there. */
  onLoadDeck1: (track: Track) => void;
};

/**
 * idle: nothing moving. grow: the record slides out of the card and grows. fly: cover and
 * record travel to the deck. reveal: deck 2's parts come in the first time it opens. land:
 * the new title comes in on a deck that was already open. enter: a dropped track rises in
 * from below.
 */
type Phase = "idle" | "grow" | "fly" | "reveal" | "land" | "enter";

type Flight = { track: Track; from: CardRects; to: DeckIndex; first: boolean };

/** The first opening grows the record more, while the room for deck 2 opens. */
const GROW_FIRST_MS = 560;
const GROW_MS = 340;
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

const box = (r: DOMRect | DOMRectReadOnly) => ({
  left: `${r.left}px`,
  top: `${r.top}px`,
  width: `${r.width}px`,
  height: `${r.height}px`,
});

/** Partway, lifted above both ends: the record travels in an arc. */
const middle = (a: DOMRect, b: DOMRect, lift: number) => ({
  left: `${a.left * 0.4 + b.left * 0.6}px`,
  top: `${Math.min(a.top, b.top) - lift}px`,
  width: `${a.width * 0.4 + b.width * 0.6}px`,
  height: `${a.height * 0.4 + b.height * 0.6}px`,
  offset: 0.55,
});

/** Deck 1, and once a suggestion is picked, the mixer and deck 2 beside it. */
export function Stage({ api, player, tracks, deck, onLoadDeck1 }: Props) {
  const { t } = useI18n();
  const [phase, setPhase] = useState<Phase>("idle");
  // The deck the current animation is about.
  const [target, setTarget] = useState<DeckIndex>(1);
  const [flight, setFlight] = useState<Flight | null>(null);
  // Bumped to remount a deck, so a dropped track rises in afresh.
  const [keys, setKeys] = useState<[number, number]>([0, 0]);
  const [dragging, setDragging] = useState(false);
  const [over, setOver] = useState<DeckIndex | null>(null);
  const crossfader = usePlayer(player, (s) => s.crossfader);
  const reference = usePlayer(player, (s) => s.reference);
  const deck2Id = usePlayer(player, (s) => s.decks[1].trackId);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const landed = useRef(true);
  const cover1 = useRef<HTMLDivElement>(null);
  const jog1 = useRef<HTMLDivElement>(null);
  const cover2 = useRef<HTMLDivElement>(null);
  const jog2 = useRef<HTMLDivElement>(null);
  const flyingCover = useRef<HTMLDivElement>(null);
  const flyingDisc = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);

  const deck2 = tracks.find((track) => track.id === deck2Id) ?? null;
  const opened = deck2 !== null;
  // The suggestions follow the deck loaded last, to build the set one track after another.
  const followed = reference === 1 && deck2 ? deck2 : deck;
  // Every track that has been on a deck, in order: a set never plays one twice.
  const [played, setPlayed] = useState<string[]>([]);
  const onDecks = [deck?.id, deck2Id].filter((id): id is string => !!id);
  const fresh = onDecks.filter((id) => !played.includes(id));
  if (fresh.length > 0) setPlayed([...played, ...fresh]);
  // One seed for the session: each round is drawn anew, and the same again on a re-render.
  const [seed] = useState(() => Math.floor(Math.random() * 2 ** 32));
  const suggestions = useMemo(() => {
    // A track just loaded joins `played` before this render is shown, and this runs again.
    const all = played;
    const roundOf = (index: number, recent?: ReadonlySet<string>) => {
      const current = tracks.find((track) => track.id === all[index]) ?? null;
      const gone = new Set(all.slice(0, index + 1));
      const free = tracks.filter((track) => track === current || !gone.has(track.id));
      const random = seededRandom(seed + index * 7919);
      return suggestionsFor(free, current, { random, recent });
    };
    const index = followed ? all.indexOf(followed.id) : -1;
    if (index < 0) return suggestionsFor(tracks, followed);
    // What the last round offered and was not picked gives way to others.
    const before = index > 0 ? roundOf(index - 1) : [];
    return roundOf(index, new Set(before.map((s) => s.track.id)));
  }, [tracks, followed, played, seed]);

  // The rings, the covers and the phase follow the beat on every frame, past React.
  useEffect(() => {
    const element = stage.current;
    return element ? followBeats(player, element) : undefined;
  }, [player]);

  useEffect(() => {
    const pending = timers.current;
    return () => pending.forEach(clearTimeout);
  }, []);

  // Cards from the suggestions and rows from the library both carry a track: while one is
  // dragged anywhere on the page, the decks show they take it.
  useEffect(() => {
    const start = (event: globalThis.DragEvent) => {
      if (event.dataTransfer?.types.includes(TRACK_DRAG)) setDragging(true);
    };
    const end = () => {
      setDragging(false);
      setOver(null);
    };
    window.addEventListener("dragstart", start);
    window.addEventListener("dragend", end);
    window.addEventListener("drop", end);
    return () => {
      window.removeEventListener("dragstart", start);
      window.removeEventListener("dragend", end);
      window.removeEventListener("drop", end);
    };
  }, []);

  function later(action: () => void, ms: number) {
    timers.current.push(setTimeout(action, ms));
  }

  function settle(next: Phase) {
    setPhase(next);
    later(() => setPhase("idle"), REVEAL_MS);
  }

  function land(first: boolean) {
    // Called by the animation's end, or by the timer behind it: only the first one counts.
    if (landed.current) return;
    landed.current = true;
    setFlight(null);
    settle(first ? "reveal" : "land");
  }

  /** Cover and record fly from where they are now to the deck's cover and record. */
  function fly(from: CardRects, grown: DOMRect, to: DeckIndex, first: boolean) {
    const cover = flyingCover.current;
    const disc = flyingDisc.current;
    const coverTo = (to === 0 ? cover1 : cover2).current?.getBoundingClientRect();
    const discTo = (to === 0 ? jog1 : jog2).current?.getBoundingClientRect();
    if (!canAnimate(cover) || !canAnimate(disc) || !coverTo || !discTo) return land(first);
    setPhase("fly");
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
    ).onfinish = () => land(first);
  }

  /** The record slides out of the card, grows, and flies to the deck. */
  function flyFrom(from: CardRects, track: Track, to: DeckIndex, first: boolean) {
    const growMs = first ? GROW_FIRST_MS : GROW_MS;
    landed.current = false;
    // A tab in the background may never finish an animation: the deck shows up all the same.
    later(() => land(first), growMs + FLY_MS + 900);
    setTarget(to);
    setFlight({ track, from, to, first });
    setPhase("grow");
    requestAnimationFrame(() => {
      const disc = flyingDisc.current;
      const r = from.disc;
      const size = r.width * (first ? 1.9 : 1.5);
      const grown = new DOMRect(
        r.left + r.width / 2 - size / 2,
        r.top + r.height / 2 - size / 2,
        size,
        size,
      );
      if (!canAnimate(disc)) return land(first);
      disc.animate(
        [
          { ...box(r), transform: "rotate(0deg)" },
          { ...box(grown), transform: "rotate(220deg)" },
        ],
        { duration: growMs, easing: "cubic-bezier(.3,0,.2,1)", fill: "forwards" },
      );
      later(() => fly(from, grown, to, first), growMs + 60);
    });
  }

  /**
   * Puts the track on a deck. From a card click, its record flies there; from a drop, the
   * deck takes it where the hand let go, and the track rises in from below.
   */
  function loadOn(to: DeckIndex, track: Track, from: CardRects | null) {
    const first = to === 1 && !opened;
    if (to === 0) onLoadDeck1(track);
    else {
      player.stopPreview();
      player.decks[1].load(track, true);
    }
    if (prefersLessMotion()) return setPhase("idle");
    if (from) return flyFrom(from, track, to, first);
    if (first) return setPhase("idle");
    setTarget(to);
    setKeys(([one, two]) => (to === 0 ? [one + 1, two] : [one, two + 1]));
    settle("enter");
  }

  /** A click loads the track on the other deck than the one the suggestions follow. */
  function pick(track: Track, from: CardRects | null) {
    loadOn(reference === 1 && opened ? 0 : 1, track, from);
  }

  // While the record flies, the deck it goes to shows neither the old nor the new one yet:
  // all of it the first time, only its record, cover and title afterwards.
  const flying = phase === "grow" || phase === "fly";
  const firstFlight = flight?.first ?? false;
  const entranceOf = (index: DeckIndex) =>
    target !== index
      ? null
      : phase === "reveal"
        ? ("reveal" as const)
        : phase === "land"
          ? ("land" as const)
          : phase === "enter"
            ? ("enter" as const)
            : null;

  // Each deck takes a dragged card; deck 2's place takes it before deck 2 opens, too.
  const zoneOf = (event: DragEvent<HTMLElement>): DeckIndex =>
    event.currentTarget.dataset.zone === "2" ? 1 : 0;

  function dragOver(event: DragEvent<HTMLElement>) {
    if (!event.dataTransfer.types.includes(TRACK_DRAG)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
    const index = zoneOf(event);
    if (over !== index) setOver(index);
  }

  function dragLeave(event: DragEvent<HTMLElement>) {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(null);
  }

  function drop(event: DragEvent<HTMLElement>) {
    event.preventDefault();
    const index = zoneOf(event);
    const track = tracks.find((t) => t.id === event.dataTransfer.getData(TRACK_DRAG));
    setOver(null);
    setDragging(false);
    if (track) loadOn(index, track, null);
  }

  return (
    <div
      ref={stage}
      className="stage"
      // Alone when nothing mixes, not even nearly: the deck stands in the middle. Deck 2's
      // place shows up again while a track is dragged, to drop it there.
      data-layout={opened ? "two" : suggestions.length > 0 || dragging ? "one" : "solo"}
    >
      <div className="stage-decks">
        <div
          className="stage-deck"
          data-zone="1"
          data-drop={dragging || undefined}
          data-over={over === 0 || undefined}
          onDragOver={dragOver}
          onDragLeave={dragLeave}
          onDrop={drop}
        >
          <Deck
            key={keys[0]}
            api={api}
            player={player}
            index={0}
            track={deck}
            coverRef={cover1}
            jogRef={jog1}
            flying={flying && target === 0}
            entrance={entranceOf(0)}
          />
        </div>

        <div className="stage-mixer" data-pop={(phase === "reveal" && target === 1) || undefined}>
          {opened && (
            <div className="mixer">
              <PhaseView />
              {/* No label on screen: the slider between the decks speaks for itself. */}
              <div className="crossfader">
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
              </div>
            </div>
          )}
        </div>

        <div
          className="stage-side"
          data-zone="2"
          data-drop={dragging || undefined}
          data-over={over === 1 || undefined}
          onDragOver={dragOver}
          onDragLeave={dragLeave}
          onDrop={drop}
        >
          {opened ? (
            <Deck
              key={keys[1]}
              api={api}
              player={player}
              index={1}
              track={deck2}
              coverRef={cover2}
              jogRef={jog2}
              hidden={flying && target === 1 && firstFlight}
              flying={flying && target === 1 && !firstFlight}
              entrance={entranceOf(1)}
            />
          ) : (
            <Suggestions
              api={api}
              player={player}
              reference={0}
              track={followed}
              suggestions={suggestions}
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
          reference={reference}
          track={followed}
          suggestions={suggestions}
          compact={true}
          onPick={pick}
        />
      )}

      {flight && (
        <div className="flight" data-to={flight.to + 1} aria-hidden="true">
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
