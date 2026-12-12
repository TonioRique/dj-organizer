import { useState } from "react";
import { useI18n } from "../i18n/I18n";

/** Beat marks in each lane, a beat apart, around the line of now. */
const MARKS = Array.from({ length: 14 }, (_, i) => i - 5);
const MARK_GAP = 28;

/**
 * Above the crossfader: where deck 2's beat is against deck 1's. A click goes from the
 * phase bar to the pulses of both decks, side by side, then hides them both; a small
 * button brings the bar back. No words: green means in phase.
 */
export function PhaseView() {
  const { t } = useI18n();
  const [view, setView] = useState<0 | 1 | 2>(0);
  const label = t.mixer.phaseViews[view];
  return (
    <button
      type="button"
      className="phase-view"
      data-view={view}
      aria-label={label}
      title={label}
      onClick={() => setView((v) => ((v + 1) % 3) as 0 | 1 | 2)}
    >
      {view === 0 && (
        <span className="phase-bar" aria-hidden="true">
          <span className="phase-zone" />
          <span className="phase-mid" />
          <span className="phase-dot">
            <svg viewBox="0 0 16 16" width="12" height="12">
              <path d="m3.5 8.5 3 3 6-7" />
            </svg>
          </span>
        </span>
      )}
      {view === 1 && (
        <span className="phase-lanes" aria-hidden="true">
          {[1, 2].map((n) => (
            <span key={n} className="phase-lane" data-lane={n}>
              <span className="phase-marks">
                {MARKS.map((k) => (
                  <i key={k} style={{ top: `calc(50% - ${k * MARK_GAP}px)` }} />
                ))}
              </span>
              <span className="phase-now" />
            </span>
          ))}
        </span>
      )}
      {view === 2 && (
        <span className="phase-icon" aria-hidden="true">
          <svg viewBox="0 0 16 16" width="14" height="14">
            <path d="M2 8h12" />
            <circle cx="8" cy="8" r="2.5" />
          </svg>
        </span>
      )}
    </button>
  );
}
