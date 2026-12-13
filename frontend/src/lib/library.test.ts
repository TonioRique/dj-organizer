import { describe, expect, it } from "vitest";
import { sampleTracks } from "../demo/sample-library";
import { MESSAGES } from "../i18n/messages";
import type { Track } from "./types";
import {
  EMPTY_FILTERS,
  filterTracks,
  seededRandom,
  setOrder,
  fitsAlong,
  moveId,
  startTrack,
  sortTracks,
  suggestionsFor,
} from "./library";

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

  it("shows only what there is, and only forced ones for a deck without key or BPM", () => {
    expect(suggestionsFor([deck, make("one", "8A", 130, 5)], deck)).toHaveLength(1);
    const [forced] = suggestionsFor([deck, make("one", "8A", 124, 5)], make("x", null, 124, 5));
    expect(forced!.stretch).toBeDefined();
  });

  it("gives the BPM difference in percent", () => {
    const [only] = suggestionsFor([deck, make("one", "8A", 130.2, 5)], deck);
    expect(only!.bpmDiff).toBeCloseTo(5, 5);
    expect(only!.near).toBe(false);
  });

  it("offers the closest almost-matches, best first, only when nothing mixes cleanly", () => {
    const library = [
      deck,
      make("two steps", "10A", 125, 5),
      make("same key, 8% faster", "8A", 134, 5),
      make("diagonal", "9B", 124, 5),
      make("neighbour, 9% slower", "7A", 113, 5),
      make("three steps", "11A", 124, 5),
      make("too far in BPM", "8A", 140, 5),
    ];
    const result = suggestionsFor(library, deck);
    expect(result.map((s) => s.track.id)).toEqual([
      "same key, 8% faster",
      "neighbour, 9% slower",
      "diagonal",
    ]);
    expect(result.every((s) => s.near)).toBe(true);
    expect(result.map((s) => s.move)).toEqual(["same", "down", "diagonal"]);

    // One clean match hides all the almost ones.
    const clean = suggestionsFor([...library, make("clean", "8A", 124, 5)], deck);
    expect(clean.map((s) => s.track.id)).toEqual(["clean"]);
  });

  it("forces the two closest tracks when not even an almost-match exists, and says why", () => {
    const library = [
      deck,
      { ...make("other genre, same energy", "2A", 124, 5), genre: "Techno" },
      { ...make("same genre", "2A", 150, 9), genre: deck.genre },
      { ...make("far off", "3B", 170, 1), genre: "Techno" },
    ];
    const result = suggestionsFor(library, deck);
    expect(result).toHaveLength(2);
    expect(result.every((s) => s.near && s.stretch)).toBe(true);
    expect(result.map((s) => s.track.id)).not.toContain("far off");
    expect(result.find((s) => s.track.id === "same genre")!.stretch!.alike).toBe("genre");
  });

  it("always keeps one of the deck's genre when the library has one", () => {
    const house = { ...deck, genre: "Afro House" };
    const library = [
      house,
      { ...make("tech one", "8A", 124, 5), genre: "Tech House" },
      { ...make("tech two", "8A", 125, 5), genre: "Tech House" },
      { ...make("melodic", "9A", 124, 5), genre: "Melodic House" },
      { ...make("afro, far key", "2B", 122, 5), genre: "Afro House" },
    ];
    const result = suggestionsFor(library, house);
    expect(result).toHaveLength(3);
    const afro = result.find((s) => s.track.genre === "Afro House");
    expect(afro).toMatchObject({ track: { id: "afro, far key" }, stretch: { alike: "genre" } });
  });

  it("puts the same genre first among the clean matches", () => {
    const house = { ...deck, genre: "Afro House" };
    const library = [
      house,
      { ...make("same key, other genre", "8A", 124, 5), genre: "Tech House" },
      { ...make("neighbour, same genre", "9A", 126, 7), genre: "Afro House" },
    ];
    expect(suggestionsFor(library, house)[0]!.track.id).toBe("neighbour, same genre");
  });

  it("draws among the best few, shown best first, and leaves the last round's aside", () => {
    const library = [
      deck,
      ...["a", "b", "c", "d", "e", "f"].map((id, i) => make(id, "8A", 124 + i * 0.5, 5)),
    ];
    const plain = suggestionsFor(library, deck).map((s) => s.track.id);
    expect(plain).toEqual(["a", "b", "c"]);

    const seen = new Set<string>();
    for (let seed = 0; seed < 40; seed += 1) {
      const ids = suggestionsFor(library, deck, { random: seededRandom(seed) }).map(
        (s) => s.track.id,
      );
      expect(ids).toHaveLength(3);
      // Shown in their ranked order, and the best is never far.
      expect([...ids].sort()).toEqual(ids);
      expect(["a", "b", "c"]).toContain(ids[0]);
      ids.forEach((id) => seen.add(id));
    }
    // Not always the same three.
    expect(seen.size).toBeGreaterThan(3);

    const recent = new Set(plain);
    const repeats = (variety: { recent?: Set<string> }) => {
      let count = 0;
      for (let seed = 0; seed < 40; seed += 1) {
        const ids = suggestionsFor(library, deck, { random: seededRandom(seed), ...variety });
        count += ids.filter((s) => recent.has(s.track.id)).length;
      }
      return count;
    };
    expect(repeats({ recent })).toBeLessThan(repeats({}) / 2);
  });

  it("falls to the almost ones, drawn the same way, when the clean ones run out", () => {
    const library = [deck, make("near", "10A", 124, 5), make("nearer", "8A", 133, 5)];
    const result = suggestionsFor(library, deck, { random: seededRandom(3) });
    expect(result.length).toBeGreaterThan(0);
    expect(result.every((s) => s.near)).toBe(true);
  });
});

describe("moveId", () => {
  it("puts the id just before or after the target, and leaves the rest in order", () => {
    expect(moveId(["a", "b", "c", "d"], "d", "b", false)).toEqual(["a", "d", "b", "c"]);
    expect(moveId(["a", "b", "c", "d"], "a", "c", true)).toEqual(["b", "c", "a", "d"]);
    expect(moveId(["a", "b"], "a", "a", true)).toEqual(["a", "b"]);
    expect(moveId(["a", "b"], "a", "x", true)).toEqual(["a", "b"]);
  });
});

describe("fitsAlong", () => {
  const make = (id: string, key: string | null, bpm: number | null) =>
    ({ ...tracks[0]!, id, title: id, key, bpm }) as Track;

  it("marks how each track follows the one before it", () => {
    const fits = fitsAlong([
      make("one", "8A", 124),
      make("clean", "9A", 125),
      make("near", "11A", 126),
      make("break", "3B", 90),
    ]);
    expect([...fits]).toEqual([
      ["clean", "clean"],
      ["near", "near"],
      ["break", "break"],
    ]);
  });
});

describe("startTrack", () => {
  it("draws among the tracks that mix cleanly with another, and changes with the draw", () => {
    const mixes = (track: Track) => suggestionsFor(tracks, track).some((s) => !s.near);
    const drawn = new Set([0, 0.2, 0.4, 0.6, 0.8, 0.99].map((c) => startTrack(tracks, c)!.id));
    expect(drawn.size).toBeGreaterThan(1);
    for (const id of drawn) expect(mixes(tracks.find((t) => t.id === id)!)).toBe(true);
    expect(startTrack(tracks, 0.5)).toBe(startTrack(tracks, 0.5));
  });
});

describe("setOrder", () => {
  const make = (id: string, key: string | null, bpm: number | null) =>
    ({ ...tracks[0]!, id, title: id, key, bpm }) as Track;

  it("puts every track in once, starting from the one asked for, unanalyzed ones last", () => {
    const steps = setOrder(tracks, tracks[3]!, seededRandom(1));
    expect(steps).toHaveLength(tracks.length);
    expect(new Set(steps.map((s) => s.track.id)).size).toBe(tracks.length);
    expect(steps[0]!.track.id).toBe(tracks[3]!.id);
    const firstMissing = steps.findIndex((s) => !s.track.key || s.track.bpm === null);
    if (firstMissing !== -1) {
      expect(steps.slice(firstMissing).every((s) => !s.track.key || s.track.bpm === null)).toBe(
        true,
      );
    }
  });

  it("chains tracks that mix, and marks where the chain has to break", () => {
    const library = [
      make("a", "8A", 124),
      make("b", "9A", 125),
      make("c", "10A", 126),
      make("island", "3B", 90),
    ];
    const steps = setOrder(library, library[0]!, () => 0);
    expect(steps.map((s) => s.track.id)).toEqual(["a", "b", "c", "island"]);
    expect(steps.map((s) => s.fits)).toEqual(["clean", "clean", "clean", "break"]);
  });

  it("is the same for one seed and varies between seeds", () => {
    const order = (seed: number) =>
      setOrder(tracks, tracks[0]!, seededRandom(seed))
        .map((s) => s.track.id)
        .join();
    expect(order(7)).toBe(order(7));
    const others = new Set([1, 2, 3, 4, 5, 6].map(order));
    expect(others.size).toBeGreaterThan(1);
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
