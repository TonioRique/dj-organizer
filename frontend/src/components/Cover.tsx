import { useEffect, useState } from "react";
import { useI18n } from "../i18n/I18n";
import type { Api, Track } from "../lib/types";

function initials(title: string): string {
  return title
    .split(/\s+/)
    .filter((word) => /[\p{L}\p{N}]/u.test(word))
    .slice(0, 2)
    .map((word) => [...word.replace(/^[^\p{L}\p{N}]+/u, "")][0] ?? "")
    .join("")
    .toUpperCase();
}

type Props = {
  api: Api;
  track: Track;
  /** The big cover on the deck says why there is no picture; the small ones only show initials. */
  large?: boolean;
};

/** The picture embedded in the file, or the track's initials when it has none. */
/** The website reads the picture from the file itself, once the cover is on screen. */
function useCoverBlob(api: Api, track: Track): string | null {
  const [found, setFound] = useState<{ id: string; url: string } | null>(null);
  useEffect(() => {
    if (!api.cover) return;
    let url: string | null = null;
    let live = true;
    api.cover(track).then(
      (blob) => {
        if (!live || !blob) return;
        url = URL.createObjectURL(blob);
        setFound({ id: track.id, url });
      },
      () => undefined,
    );
    return () => {
      live = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [api, track]);
  return found?.id === track.id ? found.url : null;
}

export function Cover({ api, track, large = false }: Props) {
  const { t } = useI18n();
  const blobUrl = useCoverBlob(api, track);
  const url = api.cover ? blobUrl : api.coverUrl(track);
  const [failed, setFailed] = useState<string | null>(null);
  const showPicture = url !== null && failed !== url;

  return (
    <span className={large ? "cover cover-large" : "cover"}>
      {showPicture ? (
        <img
          src={url}
          alt={large ? t.deck.cover(track.title) : ""}
          loading={large ? "eager" : "lazy"}
          decoding="async"
          onError={() => setFailed(url)}
        />
      ) : (
        <span className="cover-initials" aria-hidden={!large || undefined}>
          <span className="cover-letters">{initials(track.title)}</span>
          {large && <span className="cover-note">{t.deck.noCover}</span>}
        </span>
      )}
    </span>
  );
}
