import { describe, expect, it } from "vitest";
import { beatAt, findGrid } from "./grid";

const RATE = 8000;

/** Kicks: a short low thump on each beat, and an off-beat hat that must not win. */
function track(bpm: number, first: number, seconds: number, rate = RATE): Float32Array {
  const RATE = rate;
  const data = new Float32Array(RATE * seconds);
  const beat = 60 / bpm;
  for (let at = first; at < seconds; at += beat) {
    const start = Math.round(at * RATE);
    for (let i = 0; i < RATE * 0.12 && start + i < data.length; i++) {
      data[start + i] = Math.sin((2 * Math.PI * 55 * i) / RATE) * Math.exp(-i / (RATE * 0.04));
    }
    const hat = Math.round((at + beat / 2) * RATE);
    for (let i = 0; i < RATE * 0.02 && hat + i < data.length; i++) {
      data[hat + i] = (i % 2 ? 0.3 : -0.3) * Math.exp(-i / (RATE * 0.005));
    }
  }
  return data;
}

describe("the beat grid", () => {
  it("finds where the kicks fall, from the analysis' BPM", () => {
    const grid = findGrid([track(124, 0.31, 40)], RATE, 124)!;
    expect(grid.bpm).toBeCloseTo(124, 0);
    const period = 60 / 124;
    const off = (((grid.first - 0.31) % period) + period) % period;
    // Within 15 ms of a kick, whichever beat of the grid it is.
    expect(Math.min(off, period - off)).toBeLessThan(0.015);
  });

  it("corrects a BPM a little off, so the grid does not drift", () => {
    const grid = findGrid([track(125.5, 0.1, 60)], RATE, 125)!;
    expect(grid.bpm).toBeCloseTo(125.5, 1);
    // A minute in, the grid still lands on the kicks.
    const beat = beatAt(grid, 0.1 + (60 / 125.5) * 110);
    expect(Math.abs(beat - Math.round(beat))).toBeLessThan(0.05);
  });

  it("keeps the tempo at 44.1 kHz, where frames do not divide a second evenly", () => {
    const grid = findGrid([track(125, 0.2, 40, 44100)], 44100, 125)!;
    expect(Math.abs(grid.bpm - 125)).toBeLessThan(0.05);
  });

  it("finds nothing in silence, or without a BPM", () => {
    expect(findGrid([new Float32Array(RATE * 20)], RATE, 124)).toBeNull();
    expect(findGrid([track(124, 0, 20)], RATE, 0)).toBeNull();
  });
});
