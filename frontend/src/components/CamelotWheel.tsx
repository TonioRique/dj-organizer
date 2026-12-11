import { useId, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import {
  ALL_KEYS,
  compatibleKeys,
  keyColor,
  musicalName,
  parseKey,
  type CamelotKey,
} from "../lib/camelot";

type Props = {
  counts: Map<string, number>;
  /** The key the library is filtered by. */
  selected: CamelotKey | null;
  /** Key of the track that is selected in the table, marked on the rim. */
  current: CamelotKey | null;
  onSelect: (key: CamelotKey | null) => void;
};

const CENTER = 200;
const RINGS = { B: { outer: 192, inner: 140 }, A: { outer: 138, inner: 86 } } as const;

function point(radius: number, degrees: number): [number, number] {
  const radians = ((degrees - 90) * Math.PI) / 180;
  return [CENTER + radius * Math.cos(radians), CENTER + radius * Math.sin(radians)];
}

function sector(outer: number, inner: number, from: number, to: number): string {
  const [x1, y1] = point(outer, from);
  const [x2, y2] = point(outer, to);
  const [x3, y3] = point(inner, to);
  const [x4, y4] = point(inner, from);
  return `M${x1} ${y1} A${outer} ${outer} 0 0 1 ${x2} ${y2} L${x3} ${y3} A${inner} ${inner} 0 0 0 ${x4} ${y4}Z`;
}

/** 12 sits at the top, like on the Camelot wheel DJs know. */
const angleOf = (number: number) => (number % 12) * 30;

export function CamelotWheel({ counts, selected, current, onSelect }: Props) {
  const hintId = useId();
  const [focusIndex, setFocusIndex] = useState(() =>
    Math.max(0, ALL_KEYS.indexOf(selected ?? "8A")),
  );
  const refs = useRef<(SVGGElement | null)[]>([]);
  const compatible = selected ? compatibleKeys(selected) : null;
  const total = [...counts.values()].reduce((sum, n) => sum + n, 0);
  const matching = compatible
    ? [...compatible.keys()].reduce((sum, key) => sum + (counts.get(key) ?? 0), 0)
    : 0;

  function move(index: number) {
    setFocusIndex(index);
    refs.current[index]?.focus();
  }

  function onKeyDown(event: KeyboardEvent, index: number) {
    const key = ALL_KEYS[index]!;
    const { number, mode } = parseKey(key)!;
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
      case "Home":
        move(at(1, mode));
        break;
      case "End":
        move(at(12, mode));
        break;
      case "Enter":
      case " ":
        onSelect(selected === key ? null : key);
        break;
      case "Escape":
        if (!selected) return;
        onSelect(null);
        break;
      default:
        return;
    }
    event.preventDefault();
  }

  return (
    <figure className="wheel">
      <svg
        viewBox="0 0 400 400"
        role="group"
        aria-label="Camelot wheel. Pick a key to list the tracks that mix with it."
        aria-describedby={hintId}
      >
        {ALL_KEYS.map((key, index) => {
          const { number, mode } = parseKey(key)!;
          const ring = RINGS[mode];
          const angle = angleOf(number);
          const count = counts.get(key) ?? 0;
          const relation = compatible?.get(key);
          const dimmed = compatible !== null && relation === undefined;
          const [lx, ly] = point((ring.outer + ring.inner) / 2, angle);
          const label = `${key}, ${musicalName(key)}, ${count} ${count === 1 ? "track" : "tracks"}${
            relation && relation !== "same" ? `, mixes with ${selected}` : ""
          }`;
          return (
            <g
              key={key}
              ref={(node) => {
                refs.current[index] = node;
              }}
              className="wheel-key"
              data-empty={count === 0 || undefined}
              data-dimmed={dimmed || undefined}
              data-selected={selected === key || undefined}
              role="button"
              aria-pressed={selected === key}
              aria-label={label}
              tabIndex={index === focusIndex ? 0 : -1}
              onFocus={() => setFocusIndex(index)}
              onClick={() => onSelect(selected === key ? null : key)}
              onKeyDown={(event) => onKeyDown(event, index)}
              style={{ "--key-color": keyColor(key) } as CSSProperties}
            >
              <path
                className="wheel-key-fill"
                d={sector(ring.outer, ring.inner, angle - 15, angle + 15)}
              />
              <path
                className="wheel-key-ring"
                d={sector(ring.outer - 3, ring.inner + 3, angle - 13, angle + 13)}
              />
              <text x={lx} y={ly - 4} className="wheel-key-name">
                {key}
              </text>
              <text x={lx} y={ly + 13} className="wheel-key-count">
                {count || "·"}
              </text>
            </g>
          );
        })}
        {current && <CurrentMarker number={parseKey(current)!.number} />}
        <circle cx={CENTER} cy={CENTER} r={80} className="wheel-hub" />
        <text x={CENTER} y={CENTER - 8} className="wheel-hub-key">
          {selected ?? total}
        </text>
        <text x={CENTER} y={CENTER + 20} className="wheel-hub-caption">
          {selected ? musicalName(selected) : "tracks with a key"}
        </text>
        {selected && (
          <text x={CENTER} y={CENTER + 40} className="wheel-hub-caption">
            {matching} {matching === 1 ? "track mixes" : "tracks mix"}
          </text>
        )}
      </svg>
      <figcaption id={hintId} className="hint">
        Arrow keys move around the wheel, up and down switch between major and minor, Enter picks a
        key.
      </figcaption>
    </figure>
  );
}

function CurrentMarker({ number }: { number: number }) {
  const angle = angleOf(number);
  const [x1, y1] = point(199, angle - 4);
  const [x2, y2] = point(199, angle + 4);
  const [x3, y3] = point(193, angle);
  return (
    <polygon
      className="wheel-current"
      points={`${x1},${y1} ${x2},${y2} ${x3},${y3}`}
      aria-hidden="true"
    />
  );
}
