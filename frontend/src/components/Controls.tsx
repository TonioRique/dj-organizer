import { useId, useRef } from "react";

/**
 * The deck's play button, as on a DDJ-FLX4: round and dark, with a ▶❚❚ that blinks green
 * while the deck waits and stays lit green while it plays.
 */
export function PlayButton({
  playing,
  label,
  disabled,
  onClick,
}: {
  playing: boolean;
  label: string;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={playing ? "play-button on" : "play-button"}
      aria-pressed={playing}
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
    >
      <svg viewBox="0 0 48 48" width="46" height="46" aria-hidden="true">
        <circle cx="24" cy="24" r="21" fill="#191b29" />
        <circle cx="24" cy="24" r="21" fill="none" stroke="#2b2d40" strokeWidth="2" />
        <g className="play-icon">
          <path d="M14.5 18.5v11l8.5-5.5z" />
          <rect x="25.5" y="18.5" width="3" height="11" rx="0.8" />
          <rect x="30.5" y="18.5" width="3" height="11" rx="0.8" />
        </g>
      </svg>
    </button>
  );
}

/**
 * A rotary knob. Underneath it is a plain range input, so the keyboard and screen readers
 * work as with any slider; a double click puts it back in the middle.
 */
export function Knob({
  label,
  name,
  value,
  min = 0,
  max = 1,
  filter = false,
  onChange,
}: {
  label: string;
  /** The words under the knob. */
  name: string;
  value: number;
  min?: number;
  max?: number;
  filter?: boolean;
  onChange: (value: number) => void;
}) {
  const fraction = (value - min) / (max - min);
  const degrees = Math.round((-135 + fraction * 270) * 10) / 10;
  return (
    <label
      className={filter ? "knob knob-filter" : "knob"}
      onDoubleClick={() => onChange((min + max) / 2)}
    >
      <svg viewBox="0 0 44 44" width="38" height="38" aria-hidden="true">
        <circle cx="22" cy="22" r="20" className="knob-ring" />
        <circle cx="22" cy="22" r="14" fill="#191b29" />
        <line
          x1="22"
          y1="22"
          x2="22"
          y2="11"
          className="knob-tip"
          strokeWidth="3"
          strokeLinecap="round"
          transform={`rotate(${degrees} 22 22)`}
        />
      </svg>
      <input
        type="range"
        min={0}
        max={100}
        step={1}
        value={Math.round(fraction * 100)}
        aria-label={label}
        onChange={(event) => onChange(min + (Number(event.target.value) / 100) * (max - min))}
      />
      <span>{name}</span>
    </label>
  );
}

/** A channel fader, standing up as on a mixer. */
export function Fader({
  label,
  name,
  value,
  onChange,
}: {
  label: string;
  name: string;
  value: number;
  onChange: (value: number) => void;
}) {
  const id = useId();
  return (
    <div className="fader">
      <span className="fader-track">
        <input
          id={id}
          type="range"
          min={0}
          max={100}
          step={1}
          value={Math.round(value * 100)}
          aria-label={label}
          aria-orientation="vertical"
          onChange={(event) => onChange(Number(event.target.value) / 100)}
        />
      </span>
      <label htmlFor={id}>{name}</label>
    </div>
  );
}

/** Two clicks this close together are a double click: the first one waits to see. */
const DOUBLE_MS = 260;

/**
 * The deck's tempo fader, as on a CDJ: down plays faster. Beside it the pitch, the range and
 * SYNC, which matches the other deck's tempo; a double click on SYNC changes the range.
 */
export function TempoFader({
  label,
  name,
  position,
  pitch,
  range,
  syncLabel,
  syncName,
  canSync,
  onChange,
  onSync,
  onRange,
}: {
  label: string;
  name: string;
  /** -1 (top) to 1 (bottom). */
  position: number;
  pitch: string;
  range: string;
  syncLabel: string;
  syncName: string;
  canSync: boolean;
  onChange: (position: number) => void;
  onSync: () => void;
  onRange: () => void;
}) {
  const id = useId();
  const pending = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  function click() {
    if (pending.current !== undefined) {
      clearTimeout(pending.current);
      pending.current = undefined;
      onRange();
      return;
    }
    pending.current = setTimeout(() => {
      pending.current = undefined;
      onSync();
    }, DOUBLE_MS);
  }

  return (
    <div className="tempo">
      <div className="fader">
        <span className="fader-track tempo-track">
          <input
            id={id}
            type="range"
            min={-100}
            max={100}
            step={1}
            value={Math.round(position * 100)}
            aria-label={label}
            aria-orientation="vertical"
            aria-valuetext={pitch}
            onChange={(event) => onChange(Number(event.target.value) / 100)}
            onDoubleClick={() => onChange(0)}
          />
        </span>
        <label htmlFor={id}>{name}</label>
      </div>
      <div className="tempo-side">
        {/* The slider already says it to screen readers. */}
        <span className="tempo-pitch" aria-hidden="true">
          {pitch}
        </span>
        <span className="tempo-range" aria-hidden="true">
          {range}
        </span>
        <button
          type="button"
          className="sync-button"
          aria-label={syncLabel}
          title={syncLabel}
          disabled={!canSync}
          onClick={click}
        >
          {syncName}
        </button>
      </div>
    </div>
  );
}
