import type { Player } from "./player";

/** Two decks this close are in phase: the ear hears one beat. */
export const IN_PHASE_MS = 20;
/** Two tempos this close count as the same. */
const SAME_TEMPO = 0.05;
/** How fast the light of a beat fades, in seconds. */
const FADE = 0.085;

export type Phase = "none" | "out" | "in";

/**
 * Where deck 2's beat is against deck 1's, as a part of a beat from -0.5 to 0.5, and
 * whether they are in phase: both playing, at the same tempo, under 20 ms apart.
 */
export function phaseOf(
  beats: [number | null, number | null],
  tempos: [number | null, number | null],
  playing: [boolean, boolean],
): { phase: Phase; offset: number } {
  const [b1, b2] = beats;
  const [t1, t2] = tempos;
  if (b1 === null || b2 === null || !t1 || !t2) return { phase: "none", offset: 0 };
  const d = b2 - b1;
  const offset = d - Math.round(d);
  const ms = (Math.abs(offset) * 60000) / t1;
  const together = playing[0] && playing[1] && Math.abs(t1 - t2) <= SAME_TEMPO;
  return { phase: together && ms < IN_PHASE_MS ? "in" : "out", offset };
}

/** How bright a beat is, `beat` beats in: full on it, fading fast after. */
export function pulseOf(beat: number, tempo: number): number {
  const since = ((beat - Math.floor(beat)) * 60) / tempo;
  return Math.exp(-since / FADE);
}

function lessMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
  );
}

/**
 * Writes the beat of both decks on `element` as CSS variables, on every frame: --p1 and
 * --p2 (the pulse, 0 to 1), --k1-0 to --k2-3 (the lit quarter of each ring), --bb1 and
 * --bb2 (the beat within four, for the pulses), --off and --zone (for the phase bar), and
 * data-phase. Returns what stops it.
 */
export function followBeats(player: Player, element: HTMLElement): () => void {
  if (typeof requestAnimationFrame === "undefined") return () => undefined;
  const style = element.style;
  let frame = 0;
  const tick = () => {
    frame = requestAnimationFrame(tick);
    const state = player.getState();
    const still = lessMotion();
    const beats: [number | null, number | null] = [player.decks[0].beat(), player.decks[1].beat()];
    const tempos: [number | null, number | null] = [
      player.decks[0].tempo(),
      player.decks[1].tempo(),
    ];
    const playing: [boolean, boolean] = [state.decks[0].playing, state.decks[1].playing];
    for (const i of [0, 1] as const) {
      const n = i + 1;
      const beat = beats[i];
      const tempo = tempos[i];
      const on = beat !== null && tempo !== null && playing[i];
      const pulse = on && !still ? pulseOf(beat, tempo) : 0;
      style.setProperty(`--p${n}`, pulse.toFixed(3));
      const quarter = beat === null ? -1 : ((Math.floor(beat) % 4) + 4) % 4;
      for (let k = 0; k < 4; k++) {
        style.setProperty(`--k${n}-${k}`, on && quarter === k ? "1" : "0");
      }
      style.setProperty(`--bb${n}`, beat === null ? "0" : (((beat % 4) + 4) % 4).toFixed(4));
    }
    const { phase, offset } = phaseOf(beats, tempos, playing);
    element.dataset.phase = phase;
    style.setProperty("--off", Math.max(-0.5, Math.min(0.5, offset)).toFixed(4));
    const zone = ((tempos[0] ?? 120) * IN_PHASE_MS) / 60000;
    style.setProperty("--zone", `${(zone * 100).toFixed(2)}%`);
  };
  frame = requestAnimationFrame(tick);
  return () => cancelAnimationFrame(frame);
}
