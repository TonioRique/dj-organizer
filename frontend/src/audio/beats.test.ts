import { describe, expect, it } from "vitest";
import { phaseOf, pulseOf } from "./beats";

describe("the phase between the decks", () => {
  it("is in phase only while both play at the same tempo, under 20 ms apart", () => {
    expect(phaseOf([10, 31.02], [124, 124], [true, true])).toMatchObject({ phase: "in" });
    expect(phaseOf([10, 31.02], [124, 124], [true, false]).phase).toBe("out");
    expect(phaseOf([10, 31.02], [124, 126], [true, true]).phase).toBe("out");
    expect(phaseOf([10, 31.1], [124, 124], [true, true]).phase).toBe("out");
  });

  it("says how far deck 2 is ahead (above 0) or behind, within half a beat", () => {
    expect(phaseOf([4, 7.25], [120, 120], [true, true]).offset).toBeCloseTo(0.25);
    expect(phaseOf([4, 6.8], [120, 120], [true, true]).offset).toBeCloseTo(-0.2);
  });

  it("has nothing to say without both grids", () => {
    expect(phaseOf([null, 3], [120, 120], [true, true]).phase).toBe("none");
  });

  it("lights fully on the beat and fades fast after it", () => {
    expect(pulseOf(8, 120)).toBe(1);
    expect(pulseOf(8.5, 120)).toBeLessThan(0.1);
  });
});
