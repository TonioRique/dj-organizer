import { useId, type CSSProperties, type Ref } from "react";
import { usePlayer, type Band, type DeckIndex, type Player } from "../audio/player";
import { useI18n } from "../i18n/I18n";
import { musicalName, parseKey } from "../lib/camelot";
import type { Api, Track } from "../lib/types";
import { Fader, Knob, PlayButton, TempoFader } from "./Controls";
import { Cover } from "./Cover";
import { GenreBadge } from "./GenreBadge";

const GROOVES = [148, 130, 112, 94, 76];
const CENTER = 170;
/** The ring around the record: four quarters, one lit for each beat. */
const QUARTERS = [
  "M184.5 4.6A166 166 0 0 1 335.4 155.5",
  "M335.4 184.5A166 166 0 0 1 184.5 335.4",
  "M155.5 335.4A166 166 0 0 1 4.6 184.5",
  "M4.6 155.5A166 166 0 0 1 155.5 4.6",
];

/** "124,3" into "124" and ",3"; a whole number keeps no tenth. */
function splitTenth(value: string): [string, string] {
  const match = /^(.*?)([.,]\d)?$/.exec(value);
  return [match?.[1] ?? value, match?.[2] ?? ""];
}

function clock(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

const delay = (ms: number) => ({ "--delay": `${ms}ms` }) as CSSProperties;

/**
 * The title's size, in hundredths of the deck's width: the longer the title, the smaller.
 * It shrinks to fit one line first, then two; the stylesheet keeps it readable.
 */
function titleSize(title: string): CSSProperties {
  const oneLine = Math.min(6, 120 / title.length);
  const twoLines = Math.min(4.4, 190 / title.length);
  return { "--title-size": `${Math.max(oneLine, twoLines).toFixed(2)}cqi` } as CSSProperties;
}

type Props = {
  api: Api;
  player: Player;
  index: DeckIndex;
  track: Track | null;
  /** Where a flying record lands: the cover and the record. */
  coverRef?: Ref<HTMLDivElement>;
  jogRef?: Ref<HTMLDivElement>;
  /** Kept in place but not shown, while a cover flies to it the first time. */
  hidden?: boolean;
  /** A record is flying here: the record, cover and words wait for it; the controls stay. */
  flying?: boolean;
  /**
   * "reveal": the parts come in one after the other; "land": the new words come in once
   * the record lands; "enter": the deck rises from below.
   */
  entrance?: "reveal" | "land" | "enter" | null;
};

export function Deck(props: Props) {
  const { api, player, index, track, coverRef, jogRef, hidden, flying, entrance } = props;
  const { t, language } = useI18n();
  const hintId = useId();
  const deck = player.decks[index];
  const n = index + 1;
  const playing = usePlayer(player, (s) => s.decks[index].playing);
  const grabbed = usePlayer(player, (s) => s.decks[index].grabbed);
  const status = usePlayer(player, (s) => s.decks[index].status);
  const error = usePlayer(player, (s) => s.decks[index].error);
  const noSound = usePlayer(player, (s) => s.noSound);
  const eq = usePlayer(player, (s) => s.decks[index].eq);
  const filter = usePlayer(player, (s) => s.decks[index].filter);
  const fader = usePlayer(player, (s) => s.decks[index].fader);
  const pitch = usePlayer(player, (s) => s.decks[index].pitch);
  const range = usePlayer(player, (s) => s.decks[index].range);
  const otherLoaded = usePlayer(player, (s) => s.decks[index === 0 ? 1 : 0].trackId !== null);
  const gridBpm = usePlayer(player, (s) => s.decks[index].grid?.bpm ?? null);
  // Whole seconds are enough for what the screen reader says, and redraw a lot less often.
  const second = usePlayer(player, (s) => Math.floor(s.decks[index].position));
  const length = usePlayer(player, (s) => s.decks[index].length);

  if (!track) {
    return (
      <section className="deck deck-empty" aria-label={t.deck.named(n)}>
        <p>{t.deck.empty}</p>
      </section>
    );
  }

  const mode = track.key ? parseKey(track.key)?.mode : null;
  const time = clock(second);
  const total = length ? clock(length) : "–:––";
  // A tenth of a BPM tells two decks apart that whole ones would not; ",0" is left out.
  const ownBpm = gridBpm ?? track.bpm;
  const playedBpm = ownBpm === null ? null : Math.round(ownBpm * (1 + pitch) * 10) / 10;
  const bpm = playedBpm === null ? "–" : t.number(playedBpm);
  const [whole, tenth] = splitTenth(bpm);
  const pitchTenths = Math.round(pitch * 1000) / 10;
  const pitchText =
    pitchTenths === 0 ? "0%" : `${pitchTenths > 0 ? "+" : "−"}${t.number(Math.abs(pitchTenths))}%`;
  const rangeText = range === 1 ? t.deck.wide : `±${Math.round(range * 100)}%`;

  return (
    <section
      className="deck"
      data-deck={n}
      aria-label={t.deck.named(n)}
      data-hidden={hidden || undefined}
      data-flying={flying || undefined}
      data-entrance={entrance ?? undefined}
    >
      <div className="deck-art">
        <div className="deck-jog" ref={jogRef}>
          <svg
            className="platter"
            viewBox="0 0 340 340"
            role="slider"
            tabIndex={0}
            aria-label={t.deck.jogOf(n, track.title, time, total)}
            aria-describedby={hintId}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={length ? Math.round((second / length) * 100) : 0}
            aria-valuetext={t.deck.of(time, total)}
            onPointerDown={(event) => deck.grab(event)}
            onPointerMove={(event) => deck.drag(event)}
            onPointerUp={() => deck.release()}
            onPointerCancel={() => deck.release()}
            onKeyDown={(event) => deck.key(event)}
            data-grabbed={grabbed || undefined}
          >
            {/* Static around the turning record: one quarter lights up on each beat. */}
            <g className="beat-ring" aria-hidden="true">
              {QUARTERS.map((d, k) => (
                <path
                  key={d}
                  d={d}
                  className={k === 0 ? "beat-quarter first" : "beat-quarter"}
                  style={{ "--on": `var(--k${n}-${k}, 0)` } as CSSProperties}
                />
              ))}
            </g>
            <g ref={(node) => deck.attachPlatter(node)}>
              <circle cx={CENTER} cy={CENTER} r={160} className="platter-vinyl" />
              {GROOVES.map((r) => (
                <circle key={r} cx={CENTER} cy={CENTER} r={r} className="platter-groove" />
              ))}
              <circle
                cx={CENTER}
                cy={CENTER}
                r={56}
                className="platter-label"
                data-mode={mode ?? undefined}
              />
              <rect x={167} y={16} width={6} height={40} rx={3} className="platter-marker" />
            </g>
            {/* The whole BPM stays put while the tenth beside it comes and goes. */}
            <g className="platter-tempo" aria-hidden="true">
              <text x={192} y={174} className="platter-bpm" textAnchor="end">
                {whole}
              </text>
              <text x={192} y={174} className="platter-tenth" textAnchor="start">
                {tenth}
              </text>
              <text
                x={CENTER}
                y={196}
                className="platter-pitch"
                data-moved={pitchTenths !== 0 || undefined}
              >
                {pitchText}
              </text>
            </g>
          </svg>
        </div>
        <div className="deck-cover" ref={coverRef}>
          <Cover api={api} track={track} large />
        </div>
      </div>

      <div className="deck-title reveal" style={delay(60)}>
        {/* Always whole: the end of a title tells an extended mix from a radio edit. */}
        <h2 style={titleSize(track.title)}>{track.title}</h2>
      </div>

      <div className="deck-play reveal" style={delay(220)}>
        <PlayButton
          playing={playing}
          label={playing ? t.deck.pauseDeck(n) : t.deck.playDeck(n)}
          disabled={status === "error"}
          onClick={() => deck.togglePlay()}
        />
        {/* Artist and genre beside the button, so it does not stand alone on its line. */}
        <div className="deck-info">
          <span className="deck-artist-name" title={track.artist || undefined}>
            {track.artist}
          </span>
          <span className="deck-meta">
            <GenreBadge genre={track.genre} />
            {track.key && (
              <span className="key-pill" data-mode={mode ?? undefined}>
                {track.key}
              </span>
            )}
            {(error || noSound) && (
              <span
                className="deck-note"
                role="alert"
                title={error ? t.deck.cannotPlay : t.deck.noSound}
              >
                {error ? t.deck.cannotPlay : t.deck.noSound}
              </span>
            )}
          </span>
        </div>
        {/* A touch on the jog's side: the beat a little back or forward, to line it up. */}
        <span className="nudge" role="group" aria-label={t.deck.nudgeOf(n)}>
          <button
            type="button"
            aria-label={t.deck.nudgeBack(n)}
            title={t.deck.nudgeBack(n)}
            onClick={() => deck.nudgeBeat(-1)}
          >
            <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
              <path d="M10 3 5 8l5 5" />
            </svg>
          </button>
          <button
            type="button"
            aria-label={t.deck.nudgeForward(n)}
            title={t.deck.nudgeForward(n)}
            onClick={() => deck.nudgeBeat(1)}
          >
            <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
              <path d="m6 3 5 5-5 5" />
            </svg>
          </button>
        </span>
      </div>

      <p id={hintId} className="visually-hidden">
        {track.key ? `${track.key}, ${musicalName(track.key, language)}, ` : ""}
        {t.deck.summary(bpm, track.energy === null ? "–" : String(track.energy))} {t.deck.hint}
      </p>
      <div className="channel reveal" style={delay(340)}>
        <div className="channel-knobs" role="group" aria-label={t.deck.equalizer}>
          {t.deck.bands.map((name, band) => (
            <Knob
              key={name}
              name={name}
              label={t.deck.bandOf(name, n)}
              value={eq[band as Band]}
              onChange={(value) => deck.setBand(band as Band, value)}
            />
          ))}
          <Knob
            filter
            name={t.deck.filter}
            label={t.deck.filterOf(n)}
            value={filter}
            min={-1}
            max={1}
            onChange={(value) => deck.setFilter(value)}
          />
        </div>
        <Fader
          name={t.deck.volume}
          label={t.deck.volumeOf(n)}
          value={fader}
          onChange={(value) => deck.setFader(value)}
        />
        <TempoFader
          name={t.deck.tempo}
          label={t.deck.tempoOf(n, pitchText, rangeText)}
          position={pitch / range}
          pitch={pitchText}
          range={rangeText}
          syncName={t.deck.sync}
          syncLabel={otherLoaded && track.bpm !== null ? t.deck.syncOf(n) : t.deck.cannotSync}
          canSync={true}
          onChange={(value) => deck.setTempoFader(value)}
          onSync={() => player.sync(index)}
          onRange={() => deck.cycleRange()}
        />
      </div>
    </section>
  );
}
