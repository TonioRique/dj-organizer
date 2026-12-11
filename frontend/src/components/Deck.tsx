import { usePlayer, type Player } from "../audio/player";
import { useI18n } from "../i18n/I18n";
import { genreLabel } from "../i18n/text";
import { musicalName, parseKey } from "../lib/camelot";
import type { Api, Track } from "../lib/types";
import { Cover } from "./Cover";

const GROOVES = [148, 136, 124, 112, 100, 88, 76];
const CENTER = 170;
const RIM = 166;

function clock(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

function arc(fraction: number): string {
  const degrees = Math.min(359.5, Math.max(0.5, fraction * 360));
  const point = (deg: number) => {
    const radians = ((deg - 90) * Math.PI) / 180;
    return `${(CENTER + RIM * Math.cos(radians)).toFixed(1)} ${(CENTER + RIM * Math.sin(radians)).toFixed(1)}`;
  };
  return `M${point(0)}A${RIM} ${RIM} 0 ${degrees > 180 ? 1 : 0} 1 ${point(degrees)}`;
}

type Props = { api: Api; player: Player; track: Track | null };

export function Deck({ api, player, track }: Props) {
  const { t, language } = useI18n();
  const playing = usePlayer(player, (s) => s.playing);
  const grabbed = usePlayer(player, (s) => s.grabbed);
  const status = usePlayer(player, (s) => s.status);
  const error = usePlayer(player, (s) => s.error);
  // Whole seconds are enough for the clock, and redraw this a lot less often.
  const second = usePlayer(player, (s) => Math.floor(s.position));
  const length = usePlayer(player, (s) => s.length);
  const fraction = usePlayer(player, (s) =>
    s.length ? Math.round((s.position / s.length) * 200) / 200 : 0,
  );

  if (!track) {
    return (
      <section className="deck deck-empty" aria-label={t.deck.label}>
        <p>{t.deck.empty}</p>
      </section>
    );
  }

  const mode = track.key ? parseKey(track.key)?.mode : null;
  const state = grabbed
    ? t.deck.status.scratch
    : status === "loading"
      ? t.deck.status.loading
      : playing
        ? t.deck.status.playing
        : t.deck.status.stopped;
  const time = clock(second);
  const total = length ? clock(length) : "–:––";
  const bpm = track.bpm === null ? "–" : t.number(track.bpm);

  return (
    <section className="deck" aria-label={t.deck.label}>
      <div className="deck-art">
        <svg
          className="platter"
          viewBox="0 0 340 340"
          role="slider"
          tabIndex={0}
          aria-label={t.deck.jog(track.title, time, total)}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(fraction * 100)}
          aria-valuetext={t.deck.of(time, total)}
          onPointerDown={(event) => player.grab(event)}
          onPointerMove={(event) => player.drag(event)}
          onPointerUp={() => player.release()}
          onPointerCancel={() => player.release()}
          onKeyDown={(event) => player.key(event)}
          data-grabbed={grabbed || undefined}
        >
          <path d={arc(fraction)} className="platter-progress" />
          <g ref={(node) => player.attachPlatter(node)}>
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
            <circle cx={CENTER} cy={CENTER} r={5} className="platter-spindle" />
          </g>
          <text x={CENTER} y={166} className="platter-key" aria-hidden="true">
            {track.key ?? "–"}
          </text>
          <text x={CENTER} y={188} className="platter-bpm" aria-hidden="true">
            {bpm} BPM
          </text>
        </svg>
        <Cover api={api} track={track} large />
      </div>

      <div className="deck-title">
        <p className="deck-status">{t.deck.onDeck(state)}</p>
        <h1>{track.title}</h1>
        <p className="deck-artist">
          {[track.artist, genreLabel(t, track.genre)].filter(Boolean).join(", ")}
        </p>
      </div>

      <div className="deck-controls">
        <button
          type="button"
          className="button button-ink"
          aria-pressed={playing}
          onClick={() => player.togglePlay()}
          disabled={status === "error"}
        >
          <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
            <path
              d={playing ? "M4.5 3h2.5v10H4.5zM9 3h2.5v10H9z" : "M5 3v10l8-5z"}
              fill="currentColor"
            />
          </svg>
          {playing ? t.deck.pause : t.deck.play}
        </button>
        <button type="button" className="button button-outline" onClick={() => player.cue()}>
          {t.deck.cue}
        </button>
        <p className="deck-clock">
          {time} <span>{t.deck.ofTotal(total)}</span>
        </p>
      </div>

      {error ? (
        <p className="deck-note" role="alert">
          {error === "format" ? t.deck.cannotPlay : t.deck.noSound}
        </p>
      ) : (
        <p className="deck-note">
          {track.key ? `${track.key}, ${musicalName(track.key, language)}, ` : ""}
          {t.deck.summary(bpm, track.energy === null ? "–" : String(track.energy))} {t.deck.hint}
        </p>
      )}
    </section>
  );
}
