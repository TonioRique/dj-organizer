import { describe, expect, it } from "vitest";
import { sampleDrives, sampleTracks } from "../data/sample-library";
import {
  applyExport,
  applyMoves,
  detectFor,
  EMPTY_FILTERS,
  filterTracks,
  planExport,
  planOrganize,
  reverseMoves,
  sortTracks,
} from "./library";
import type { Drive, Track } from "./types";

const tracks = sampleTracks();

function drive(overrides: Partial<Drive> = {}): Drive {
  return { id: "d", label: "USB", letter: "E:", fileSystem: "FAT32", freeKb: 1_000_000, files: {}, ...overrides };
}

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

  it("combines filters", () => {
    const result = filterTracks(tracks, { ...EMPTY_FILTERS, genre: "Techno", energyMin: 9 });
    expect(result.map((t) => t.title).sort()).toEqual(["Fault Line", "Hard Reset", "Iron Lung", "Pressure Map"]);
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

describe("organizing by genre", () => {
  it("moves only the files that are not in their genre folder yet", () => {
    const moves = planOrganize(tracks);
    const alreadySorted = tracks.filter((t) => t.path.startsWith(`${t.genre}/`));
    expect(moves).toHaveLength(tracks.length - alreadySorted.length);
    expect(moves.every((m) => !m.from.startsWith(m.to.split("/")[0] + "/"))).toBe(true);
  });

  it("can be undone exactly", () => {
    const moves = planOrganize(tracks);
    const organized = applyMoves(tracks, moves);
    expect(planOrganize(organized)).toEqual([]);
    expect(applyMoves(organized, reverseMoves(moves))).toEqual(tracks);
  });
});

describe("exporting to a drive", () => {
  const sample: Track[] = tracks.slice(0, 3);

  it("marks files as new, changed or the same", () => {
    const [a, b, c] = sample as [Track, Track, Track];
    const plan = planExport(sample, drive({ files: { [a.path]: a.sizeKb, [b.path]: b.sizeKb - 100 } }));
    const status = Object.fromEntries(plan.items.map((i) => [i.path, i.status]));
    expect(status).toEqual({ [a.path]: "same", [b.path]: "changed", [c.path]: "new" });
    expect(plan.toCopyKb).toBe(100 + c.sizeKb);
  });

  it("says when the files do not fit", () => {
    expect(planExport(sample, drive({ freeKb: 10 })).fitsOnDrive).toBe(false);
  });

  it("never removes files that are only on the drive", () => {
    const before = drive({ files: { "Old/kept.mp3": 5000 } });
    const after = applyExport(before, planExport(sample, before));
    expect(after.files["Old/kept.mp3"]).toBe(5000);
    expect(planExport(sample, after).items.every((i) => i.status === "same")).toBe(true);
  });

  it("knows about the sample drives", () => {
    const [usb] = sampleDrives();
    const plan = planExport(tracks, usb!);
    expect(plan.items.filter((i) => i.status === "same")).toHaveLength(1);
    expect(plan.items.filter((i) => i.status === "changed")).toHaveLength(1);
  });
});

describe("detectFor", () => {
  it("fills only what is missing and gives the same answer every time", () => {
    const missing = tracks.find((t) => t.bpm === null && t.key === null)!;
    const first = detectFor(missing);
    expect(first.bpm).not.toBeNull();
    expect(first.key).toMatch(/^(1[0-2]|[1-9])[AB]$/);
    expect(detectFor(missing)).toEqual(first);
    const complete = tracks.find((t) => t.bpm !== null && t.key !== null)!;
    expect(detectFor(complete)).toEqual({ bpm: complete.bpm, key: complete.key });
  });
});
