import { describe, expect, it } from "vitest";
import { sampleTracks } from "../demo/sample-library";
import { MESSAGES } from "../i18n/messages";
import { EMPTY_FILTERS, filterTracks, sortTracks, trackForKey } from "./library";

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

describe("trackForKey", () => {
  it("picks the track in that key closest in tempo to the deck, never the deck itself", () => {
    const deck = tracks.find((t) => t.title === "Low Orbit")!;
    const pick = trackForKey(tracks, "8A", deck)!;
    expect(pick.key).toBe("8A");
    expect(pick.id).not.toBe(deck.id);
    for (const other of tracks.filter((t) => t.key === "8A" && t.id !== deck.id)) {
      expect(Math.abs(pick.bpm! - deck.bpm!)).toBeLessThanOrEqual(Math.abs(other.bpm! - deck.bpm!));
    }
    expect(trackForKey([], "12A", null)).toBeNull();
  });
});

describe("labels in both languages", () => {
  it("formats sizes and counts", () => {
    const { en, pt } = MESSAGES;
    expect(en.size(1536)).toBe("2 KB");
    expect(en.size(5 * 1024 ** 2)).toBe("5.0 MB");
    expect(en.size(13.9 * 1024 ** 3)).toBe("13.9 GB");
    expect(pt.size(13.9 * 1024 ** 3)).toBe("13,9 GB");
    expect([en.files(1), en.files(0)]).toEqual(["1 file", "0 files"]);
    expect([pt.tracks(1), pt.tracks(2)]).toEqual(["1 faixa", "2 faixas"]);
    expect(pt.number(123.5)).toBe("123,5");
  });
});
