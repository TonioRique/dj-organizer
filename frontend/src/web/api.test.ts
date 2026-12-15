import { describe, expect, it, vi } from "vitest";
import { autoGenre, normalizeGenre, safeFolder } from "./genres";
import { normalizeKey } from "./keys";

vi.mock("./store", () => {
  const data = new Map<string, unknown>();
  return {
    getItem: async (key: string) => data.get(key),
    setItem: async (key: string, value: unknown) => data.set(key, value),
  };
});

type Entry = FakeFile | FakeFolder;
class FakeFile {
  readonly kind = "file";
  constructor(
    readonly name: string,
    readonly body: string,
  ) {}
  async getFile() {
    return new File([this.body], this.name);
  }
}
class FakeFolder {
  readonly kind = "directory";
  constructor(
    readonly name: string,
    readonly entries: Entry[],
  ) {}
  async *values() {
    yield* this.entries;
  }
  async getDirectoryHandle(name: string) {
    return this.entries.find((e) => e.name === name && e.kind === "directory");
  }
  async getFileHandle(name: string) {
    return this.entries.find((e) => e.name === name && e.kind === "file");
  }
  async queryPermission() {
    return "granted";
  }
  async isSameEntry(other: unknown) {
    return other === this;
  }
}

describe("the website's library", () => {
  it("reads the picked folder: genre from the folder, artist from the name", async () => {
    const folder = new FakeFolder("Music", [
      new FakeFolder("Afro-House", [new FakeFile("Black Coffee - Drive.mp3", "x")]),
      new FakeFolder("Unsorted", [new FakeFile("01 - Song.flac", "yy")]),
      new FakeFolder(".hidden", [new FakeFile("secret.mp3", "z")]),
      new FakeFile("notes.txt", "not audio"),
    ]);
    vi.stubGlobal("showDirectoryPicker", async () => folder);
    const { createWebApi } = await import("./api");
    const api = createWebApi();
    expect(await api.browse!("", "")).toBe("Music");
    await api.scan("Music");
    await vi.waitFor(async () => expect((await api.job()).status).toBe("done"));

    const { root, tracks } = await api.library();
    expect(root).toBe("Music");
    expect(tracks.map((t) => [t.path, t.title, t.artist, t.genre, t.inPlace])).toEqual([
      ["Afro-House/Black Coffee - Drive.mp3", "Drive", "Black Coffee", "Afro House", true],
      ["Unsorted/01 - Song.flac", "Song", "", "Unknown Genre", false],
    ]);
    const blob = await api.file!(tracks[0]!);
    expect(await blob.text()).toBe("x");
  });
});

describe("genres and keys, as the desktop app reads them", () => {
  it("cleans genre tags into folder names", () => {
    expect(normalizeGenre("Melodic House & Techno")).toBe("Melodic House & Techno");
    expect(normalizeGenre("House / Tech House")).toBe("House");
    expect(normalizeGenre("Electronic")).toBe("Electronic");
    expect(normalizeGenre("")).toBe("Unknown Genre");
    expect(normalizeGenre("baile funk")).toBe("Funk");
    expect(autoGenre(null, "Downloads")).toBe("Unknown Genre");
    expect(autoGenre(null, "Techno")).toBe("Techno");
    expect(safeFolder("AC/DC: Rock")).toBe("AC-DC- Rock");
  });

  it("reads keys in any notation as Camelot", () => {
    expect(normalizeKey("08a")).toBe("8A");
    expect(normalizeKey("Am")).toBe("8A");
    expect(normalizeKey("F♯ minor")).toBe("11A");
    expect(normalizeKey("G#")).toBe("4B");
    expect(normalizeKey("13A")).toBeNull();
    expect(normalizeKey("nope")).toBeNull();
  });
});
