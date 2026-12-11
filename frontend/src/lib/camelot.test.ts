import { describe, expect, it } from "vitest";
import {
  ALL_KEYS,
  compatibleKeys,
  isCompatible,
  moveBetween,
  musicalName,
  parseKey,
} from "./camelot";

describe("parseKey", () => {
  it("reads keys in either case and with spaces around them", () => {
    expect(parseKey("8a")).toEqual({ number: 8, mode: "A" });
    expect(parseKey(" 12B ")).toEqual({ number: 12, mode: "B" });
  });

  it("rejects anything outside the wheel", () => {
    for (const value of ["0A", "13B", "8C", "A8", "", "8"]) expect(parseKey(value)).toBeNull();
  });
});

describe("compatibleKeys", () => {
  it("returns the key, its two neighbours and its relative", () => {
    expect([...compatibleKeys("8A")]).toEqual([
      ["8A", "same"],
      ["7A", "adjacent"],
      ["9A", "adjacent"],
      ["8B", "relative"],
    ]);
  });

  it("wraps around between 12 and 1", () => {
    expect([...compatibleKeys("12B").keys()]).toEqual(["12B", "11B", "1B", "12A"]);
    expect([...compatibleKeys("1A").keys()]).toEqual(["1A", "12A", "2A", "1B"]);
  });

  it("is symmetric for every pair on the wheel", () => {
    for (const a of ALL_KEYS) {
      for (const b of ALL_KEYS) expect(isCompatible(a, b)).toBe(isCompatible(b, a));
    }
  });
});

describe("naming", () => {
  it("names every key in English and in Portuguese", () => {
    expect(ALL_KEYS).toHaveLength(24);
    for (const key of ALL_KEYS) expect(musicalName(key)).toBeTruthy();
    expect(musicalName("8A")).toBe("A minor");
    expect(musicalName("8B")).toBe("C major");
    expect(musicalName("1A")).toBe("A♭ minor");
    expect(musicalName("8A", "pt")).toBe("Lá menor");
    expect(musicalName("8B", "pt")).toBe("Dó maior");
    expect(musicalName("9Z")).toBeUndefined();
  });

  it("says what a move on the wheel does to the mood", () => {
    expect(moveBetween("8A", "9A")).toBe("up");
    expect(moveBetween("1A", "12A")).toBe("down");
    expect(moveBetween("8A", "8B")).toBe("brighter");
    expect(moveBetween("8B", "8A")).toBe("darker");
    expect(moveBetween("8A", "8A")).toBe("same");
    expect(moveBetween("8A", "3A")).toBeNull();
  });
});
