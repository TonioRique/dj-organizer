import { useRef, useState, type KeyboardEvent } from "react";
import { useI18n } from "../i18n/I18n";
import { ALL_KEYS, compatibleKeys, musicalName, parseKey, type CamelotKey } from "../lib/camelot";
import type { Track } from "../lib/types";

type Props = {
  counts: Map<string, number>;
  /** Key of the track on the deck: filled in tomato, its neighbours a shade darker. */
  deckKey: CamelotKey | null;
  /** Key of the track being previewed. */
  previewKey: CamelotKey | null;
  audible: boolean;
  /** The track a key stands for: hovering plays it, clicking puts it on the deck. */
  trackFor: (key: CamelotKey) => Track | null;
  onHover: (track: Track) => void;
  onLeave: (track: Track) => void;
  onPick: (track: Track) => void;
};

const CENTER = 200;
const RINGS = { B: { outer: 198, inner: 141 }, A: { outer: 139, inner: 82 } } as const;

function point(radius: number, degrees: number): [number, number] {
  const radians = ((degrees - 90) * Math.PI) / 180;
  return [CENTER + radius * Math.cos(radians), CENTER + radius * Math.sin(radians)];
}

function sector(outer: number, inner: number, from: number, to: number): string {
  const [x1, y1] = point(outer, from);
  const [x2, y2] = point(outer, to);
  const [x3, y3] = point(inner, to);
  const [x4, y4] = point(inner, from);
  const f = (n: number) => n.toFixed(1);
  return `M${f(x1)} ${f(y1)}A${outer} ${outer} 0 0 1 ${f(x2)} ${f(y2)}L${f(x3)} ${f(y3)}A${inner} ${inner} 0 0 0 ${f(x4)} ${f(y4)}Z`;
}

/** 12 sits at the top, like on the Camelot wheel DJs know. */
const angleOf = (number: number) => (number % 12) * 30;

export function CamelotWheel(props: Props) {
  const { counts, deckKey, previewKey, audible, trackFor, onHover, onLeave, onPick } = props;
  const { t, language } = useI18n();
  const [focusIndex, setFocusIndex] = useState(() =>
    Math.max(0, ALL_KEYS.indexOf(deckKey ?? "8A")),
  );
  const refs = useRef<(SVGGElement | null)[]>([]);
  const compatible = deckKey ? compatibleKeys(deckKey) : null;
  const hub = previewKey ?? deckKey;

  function move(index: number) {
    setFocusIndex(index);
    refs.current[index]?.focus();
  }

  function onKeyDown(event: KeyboardEvent, index: number) {
    const { number, mode } = parseKey(ALL_KEYS[index]!)!;
    const at = (n: number, m: "A" | "B") =>
      ALL_KEYS.indexOf(`${((n - 1 + 12) % 12) + 1}${m}` as CamelotKey);
    switch (event.key) {
      case "ArrowRight":
        move(at(number + 1, mode));
        break;
      case "ArrowLeft":
        move(at(number - 1, mode));
        break;
      case "ArrowUp":
        move(at(number, "B"));
        break;
      case "ArrowDown":
        move(at(number, "A"));
        break;
      case "Enter":
      case " ": {
        const track = trackFor(ALL_KEYS[index]!);
        if (track) onPick(track);
        break;
      }
      default:
        return;
    }
    event.preventDefault();
  }

  return (
    <svg className="wheel" viewBox="-4 -4 408 408" role="group" aria-label={t.wheel.label}>
      {ALL_KEYS.map((key, index) => {
        const { number, mode } = parseKey(key)!;
        const ring = RINGS[mode];
        const angle = angleOf(number);
        const track = trackFor(key);
        const state =
          previewKey === key
            ? "hover"
            : deckKey === key
              ? "loaded"
              : compatible?.has(key)
                ? "compatible"
                : "base";
        const [lx, ly] = point((ring.outer + ring.inner) / 2, angle);
        return (
          <g
            key={key}
            ref={(node) => {
              refs.current[index] = node;
            }}
            className="wheel-key"
            data-mode={mode}
            data-state={state}
            data-empty={track ? undefined : true}
            role="button"
            aria-disabled={track ? undefined : true}
            aria-label={t.wheel.key(
              key,
              musicalName(key, language)!,
              counts.get(key) ?? 0,
              track?.title ?? null,
            )}
            tabIndex={index === focusIndex ? 0 : -1}
            onFocus={() => {
              setFocusIndex(index);
              if (track) onHover(track);
            }}
            onBlur={() => track && onLeave(track)}
            onMouseEnter={() => track && onHover(track)}
            onMouseLeave={() => track && onLeave(track)}
            onClick={() => track && onPick(track)}
            onKeyDown={(event) => onKeyDown(event, index)}
          >
            <path
              className="wheel-key-fill"
              d={sector(ring.outer, ring.inner, angle - 15, angle + 15)}
            />
            <path
              className="wheel-key-glow"
              data-pulse={(state === "hover" && audible) || undefined}
              d={sector(ring.outer - 3, ring.outer - 8, angle - 13, angle + 13)}
            />
            <text x={lx} y={ly} className="wheel-key-name">
              {key}
            </text>
          </g>
        );
      })}
      <circle cx={CENTER} cy={CENTER} r={78} className="wheel-hub" />
      <text x={CENTER} y={CENTER} className="wheel-hub-key" aria-hidden="true">
        {hub ?? "–"}
      </text>
    </svg>
  );
}
