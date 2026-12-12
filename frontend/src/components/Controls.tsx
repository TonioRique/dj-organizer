import { useId } from "react";

/** The record player on the play button: the needle drops and the platter turns while it plays. */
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
      <svg viewBox="0 0 60 60" width="44" height="44" aria-hidden="true">
        <g className="play-platter">
          <g className="play-strobe">
            {Array.from({ length: 24 }, (_, i) => {
              const angle = (i / 24) * 2 * Math.PI;
              return (
                <circle
                  key={i}
                  cx={(30 + 27.5 * Math.cos(angle)).toFixed(2)}
                  cy={(30 + 27.5 * Math.sin(angle)).toFixed(2)}
                  r="1.4"
                />
              );
            })}
          </g>
          <circle cx="30" cy="30" r="24.5" fill="#191b29" />
          <circle cx="30" cy="30" r="20.5" fill="none" stroke="#2b2d40" />
          <circle cx="30" cy="30" r="16.5" fill="none" stroke="#2b2d40" />
          <circle cx="30" cy="30" r="9.5" fill="#c8350f" />
          <rect x="29" y="21.5" width="2" height="3" rx="1" fill="#fff0b3" />
        </g>
        <g transform="translate(25.6 25.6) scale(0.55)">
          <path
            d={playing ? "M3 2h3.5v12H3zM9.5 2H13v12H9.5z" : "M3 1.5v13l11-6.5z"}
            fill="#fff0b3"
          />
        </g>
        <g className="play-arm">
          <circle cx="54" cy="6" r="3.2" fill="#a993ee" />
          <path
            d="M54 6 L50 25 L42 33"
            fill="none"
            stroke="#a993ee"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <rect
            x="38.5"
            y="31"
            width="6"
            height="4"
            rx="1"
            transform="rotate(-45 41.5 33)"
            fill="#ffe68a"
          />
        </g>
      </svg>
      <span className="play-light" aria-hidden="true" />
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
      <svg viewBox="0 0 44 44" width="44" height="44" aria-hidden="true">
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
