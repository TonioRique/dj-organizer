import { describe, expect, it } from "vitest";
import { analyze, chroma, detectKey, SR } from "./dsp";

/** A kick on every beat over a held chord, `seconds` long, mono at SR. */
function track(bpm: number, notes: number[], seconds = 40): Float32Array {
  const y = new Float32Array(SR * seconds);
  const beat = (60 / bpm) * SR;
  for (let i = 0; i < y.length; i++) {
    const t = i / SR;
    let v = 0;
    for (const hz of notes) v += 0.12 * Math.sin(2 * Math.PI * hz * t);
    const since = (i % beat) / SR;
    v += 0.8 * Math.exp(-since * 30) * Math.sin(2 * Math.PI * 55 * since * (1 - since * 4));
    y[i] = v;
  }
  return y;
}

const A_MINOR = [110, 220, 261.63, 329.63, 440];
const G_MAJOR = [98, 196, 246.94, 293.66, 392];

describe("the website's analysis", () => {
  it("finds the tempo of a steady kick", () => {
    const result = analyze(track(124, A_MINOR), "Tech House", null);
    expect("error" in result).toBe(false);
    if ("error" in result) return;
    expect(result.bpm).toBe(124);
    expect(result.energy).toBeGreaterThanOrEqual(1);
    expect(result.energy).toBeLessThanOrEqual(10);
  });

  it("hears the key of a held chord, minor or major", () => {
    expect(detectKey(chroma(track(124, A_MINOR, 20)))).toBe("8A");
    expect(detectKey(chroma(track(124, G_MAJOR, 20)))).toBe("9B");
  });

  it("gives up on a file shorter than five seconds, and on silence", () => {
    expect(analyze(new Float32Array(SR * 2), null, null)).toEqual({
      error: "shorter than 5 seconds",
      code: "too_short",
    });
    const silent = analyze(new Float32Array(SR * 20), null, null);
    expect("error" in silent ? null : [silent.bpm, silent.key]).toEqual([null, null]);
  });
});
