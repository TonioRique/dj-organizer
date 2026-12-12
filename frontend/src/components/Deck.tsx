import { useId, type CSSProperties, type Ref } from "react";
import { usePlayer, type Band, type DeckIndex, type Player } from "../audio/player";
import { useI18n } from "../i18n/I18n";
import { musicalName, parseKey } from "../lib/camelot";
import { roundBpm } from "../lib/library";
import type { Api, Track } from "../lib/types";
import { Fader, Knob, PlayButton, TempoFader } from "./Controls";
import { Cover } from "./Cover";
import { GenreBadge } from "./GenreBadge";

const GROOVES = [148, 130, 112, 94, 76];
const CENTER = 170;

function clock(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

const delay = (ms: number) => ({ "--delay": `${ms}ms` }) as CSSProperties;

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
  // With the tempo moved, a tenth of a BPM tells two decks apart that whole ones would not.
  const playedBpm = track.bpm === null ? null : track.bpm * (1 + pitch);
  const bpm =
    playedBpm === null
      ? "–"
      : pitch === 0
        ? t.number(roundBpm(playedBpm))
        : t.number(Math.round(playedBpm * 10) / 10);
  const pitchText = `${pitch > 0 ? "+" : pitch < 0 ? "−" : "±"}${t.number(Math.abs(Math.round(pitch * 1000) / 10))}%`;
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
            <text x={CENTER} y={166} className="platter-key" aria-hidden="true">
              {track.key ?? "–"}
            </text>
            <text x={CENTER} y={188} className="platter-bpm" aria-hidden="true">
              {bpm} BPM
            </text>
          </svg>
        </div>
        <div className="deck-cover" ref={coverRef}>
          <Cover api={api} track={track} large />
        </div>
      </div>

      <div className="deck-title reveal" style={delay(60)}>
        {/* One line each, cut short when long: the deck keeps its size whatever the track. */}
        <h2 title={track.title}>{track.title}</h2>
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
