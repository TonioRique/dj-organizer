import { describe, expect, it } from "vitest";
import { sampleTracks } from "../demo/sample-library";
import { EMPTY_FILTERS, filterTracks, formatSize, plural, sortTracks } from "./library";

const tracks = sampleTracks();

describe("filterTracks", () => {
  it("returns everything with no filters", () => {
    expect(filterTracks(tracks, EMPTY_FILTERS)).toHaveLength(tracks.length);
  });

  it("searches title, artist, vibe and genre, ignoring accents and case", () => {
    const result = filterTracks(tracks, { ...EMPTY_FILTERS, query: "kemi ade" });
    expect(result.map((t) => t.title)).toEqual(["Overpass", "Signal Fire"]);
  });

  it("drops tracks with no BPM once a BPM range is set", () => {
    const result = filterTracks(tracks, { ...EMPTY_FILTERS, bpmMin: 120, bpmMax: 125 });
    expect(result.every((t) => t.bpm !== null && t.bpm >= 120 && t.bpm <= 125)).toBe(true);
    expect(result.some((t) => t.title === "Three A.M. Logic")).toBe(false);
  });

  it("keeps only keys that mix with the chosen one", () => {
    const result = filterTracks(tracks, { ...EMPTY_FILTERS, compatibleWith: "8A" });
    expect(new Set(result.map((t) => t.key))).toEqual(new Set(["7A", "8A", "9A", "8B"]));
  });

  it("drops tracks with no energy once an energy is asked for", () => {
    const unknown = tracks.map((track) => ({ ...track, energy: null }));
    expect(filterTracks(unknown, { ...EMPTY_FILTERS, energyMin: 3 })).toEqual([]);
  });

  it("combines filters", () => {
    const result = filterTracks(tracks, { ...EMPTY_FILTERS, genre: "Techno", energyMin: 9 });
    expect(result.map((t) => t.title).sort()).toEqual([
      "Fault Line",
      "Hard Reset",
      "Iron Lung",
      "Pressure Map",
    ]);
  });
});

describe("sortTracks", () => {
  it("sorts by BPM and keeps missing values last in both directions", () => {
    const up = sortTracks(tracks, { key: "bpm", direction: "asc" });
    const down = sortTracks(tracks, { key: "bpm", direction: "desc" });
    expect(up[0]?.bpm).toBe(88);
    expect(down[0]?.bpm).toBe(135);
    expect(up.at(-1)?.bpm).toBeNull();
    expect(down.at(-1)?.bpm).toBeNull();
  });

  it("sorts keys in wheel order, minor before major", () => {
    const keys = sortTracks(tracks, { key: "key", direction: "asc" })
      .map((t) => t.key)
      .filter(Boolean);
    expect(keys.slice(0, 3)).toEqual(["1A", "2A", "2B"]);
  });
});

describe("labels", () => {
  it("formats sizes and counts", () => {
    expect(formatSize(1536)).toBe("2 KB");
    expect(formatSize(5 * 1024 ** 2)).toBe("5.0 MB");
    expect(formatSize(13.9 * 1024 ** 3)).toBe("13.9 GB");
    expect([plural(1, "file"), plural(0, "file")]).toEqual(["1 file", "0 files"]);
  });
});
