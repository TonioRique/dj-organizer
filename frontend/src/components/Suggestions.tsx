import { usePlayer, type Player } from "../audio/player";
import { useI18n } from "../i18n/I18n";
import { compatibleKeys, moveBetween, musicalName, type CamelotKey } from "../lib/camelot";
import { trackForKey } from "../lib/library";
import type { Api, Track } from "../lib/types";
import { CamelotWheel } from "./CamelotWheel";
import { Cover } from "./Cover";

type Props = {
  api: Api;
  player: Player;
  tracks: Track[];
  counts: Map<string, number>;
  deck: Track | null;
  onLoad: (track: Track) => void;
};

/** What mixes with the track on the deck, and the wheel to look further. */
export function Suggestions({ api, player, tracks, counts, deck, onLoad }: Props) {
  const { t, language } = useI18n();
  const previewId = usePlayer(player, (s) => s.previewId);
  const audible = usePlayer(player, (s) => s.audible);
  const soundOn = usePlayer(player, (s) => s.soundOn);
  const preview = previewId ? (tracks.find((track) => track.id === previewId) ?? null) : null;
  const trackFor = (key: CamelotKey) => trackForKey(tracks, key, deck);

  const deckKey = deck?.key ?? null;
  const suggestions = deckKey
    ? [...compatibleKeys(deckKey).keys()]
        .filter((key) => key !== deckKey)
        .map((key) => trackFor(key))
        .filter((track): track is Track => track !== null)
    : [];

  return (
    <aside className="suggest" aria-label={t.suggest.title}>
      <h2>{t.suggest.title}</h2>
      <p className="suggest-lead">{t.suggest.lead}</p>
      {deck && !deckKey ? (
        <p className="suggest-none">{t.suggest.noKey}</p>
      ) : deck && suggestions.length === 0 ? (
        <p className="suggest-none">{t.suggest.none}</p>
      ) : (
        <ul className="suggest-list">
          {suggestions.map((track) => (
            <li key={track.id}>
              <button
                type="button"
                className="suggestion"
                aria-label={t.suggest.load(track.title)}
                onClick={() => onLoad(track)}
                onMouseEnter={() => player.hover(track)}
                onMouseLeave={() => player.leave(track)}
                onFocus={() => player.hover(track)}
                onBlur={() => player.leave(track)}
              >
                <Cover api={api} track={track} />
                <span className="suggestion-text">
                  <span className="suggestion-title">{track.title}</span>
                  <span className="suggestion-meta">
                    {track.key}
                    {track.bpm !== null && `, ${t.number(track.bpm)} BPM`}
                  </span>
                  <span className="suggestion-move">
                    {t.suggest.move[moveBetween(deckKey!, track.key!) ?? "same"]}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="preview" aria-live="polite">
        {preview ? (
          <>
            <span className="eq" data-on={audible || undefined} aria-hidden="true">
              <i />
              <i />
              <i />
              <i />
            </span>
            <span>
              <strong>{preview.title}</strong>
              {preview.key && `, ${musicalName(preview.key, language)}`}
            </span>
            {!soundOn && <span className="preview-muted">{t.suggest.muted}</span>}
          </>
        ) : (
          <span className="preview-idle">{t.suggest.idle}</span>
        )}
      </div>

      <div className="suggest-wheel">
        <CamelotWheel
          counts={counts}
          deckKey={deckKey}
          previewKey={preview?.key ?? null}
          audible={audible}
          trackFor={trackFor}
          onHover={player.hover}
          onLeave={player.leave}
          onPick={onLoad}
        />
        <p>{t.wheel.hint}</p>
      </div>
    </aside>
  );
}
