import { describe, expect, it } from "vitest";
import { sampleTracks } from "../demo/sample-library";
import { MESSAGES } from "../i18n/messages";
import type { Track } from "./types";
import { EMPTY_FILTERS, filterTracks, sortTracks, suggestionsFor } from "./library";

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

describe("suggestionsFor", () => {
  const make = (id: string, key: string | null, bpm: number | null, energy: number | null) =>
    ({ ...tracks[0]!, id, title: id, key, bpm, energy }) as Track;
  const deck = make("deck", "8A", 124, 5);

  it("keeps the same key, one step around the wheel and the relative key, within 6% BPM", () => {
    const library = [
      deck,
      make("same", "8A", 125, 5),
      make("up", "9A", 122, 5),
      make("relative", "8B", 123, 5),
      make("far key", "10A", 124, 5),
      make("too fast", "8A", 132, 5),
      make("no bpm", "8A", null, 5),
    ];
    const ids = suggestionsFor(library, deck).map((s) => s.track.id);
    expect(ids).toEqual(["same", "relative", "up"]);
  });

  it("puts the same key first, then the closest energy, and shows at most three", () => {
    const library = [
      deck,
      make("down far energy", "7A", 124, 9),
      make("up close energy", "9A", 124, 4),
      make("same far energy", "8A", 124, 1),
      make("relative exact", "8B", 124, 5),
    ];
    const result = suggestionsFor(library, deck);
    expect(result.map((s) => s.track.id)).toEqual([
      "same far energy",
      "relative exact",
      "up close energy",
    ]);
    expect(result.map((s) => s.move)).toEqual(["same", "brighter", "up"]);
  });

  it("shows only what there is, and nothing for a deck without key or BPM", () => {
    expect(suggestionsFor([deck, make("one", "8A", 130, 5)], deck)).toHaveLength(1);
    expect(suggestionsFor([deck, make("one", "8A", 124, 5)], make("x", null, 124, 5))).toEqual([]);
  });

  it("gives the BPM difference in percent", () => {
    const [only] = suggestionsFor([deck, make("one", "8A", 130.2, 5)], deck);
    expect(only!.bpmDiff).toBeCloseTo(5, 5);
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
