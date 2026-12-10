import { describe, expect, it } from "vitest";
import { ALL_KEYS, compatibleKeys, isCompatible, keyColor, musicalName, parseKey } from "./camelot";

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

describe("naming and color", () => {
  it("names every key and gives minor keys a darker shade", () => {
    expect(ALL_KEYS).toHaveLength(24);
    for (const key of ALL_KEYS) expect(musicalName(key)).toBeTruthy();
    expect(musicalName("8A")).toBe("A minor");
    expect(musicalName("8B")).toBe("C major");
    expect(keyColor("8A")).toContain("0.74");
    expect(keyColor("8B")).toContain("0.84");
  });
});
