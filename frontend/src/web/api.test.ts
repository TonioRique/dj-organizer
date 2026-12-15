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
const notFound = () => new DOMException("not found", "NotFoundError");

class FakeFile {
  readonly kind = "file";
  parent: FakeFolder | null = null;
  modified = 1_700_000_000_000;
  constructor(
    public name: string,
    public body: string,
  ) {}
  async getFile() {
    return new File([this.body], this.name, { lastModified: this.modified });
  }
  async createWritable() {
    let text = "";
    return {
      write: async (data: Blob) => {
        text += await data.text();
      },
      close: async () => {
        this.body = text;
        this.modified = Date.now();
      },
    };
  }
  async move(target: FakeFolder, name: string) {
    this.parent!.entries.splice(this.parent!.entries.indexOf(this), 1);
    this.name = name;
    target.add(this);
  }
}
class FakeFolder {
  readonly kind = "directory";
  parent: FakeFolder | null = null;
  readonly entries: Entry[] = [];
  constructor(
    readonly name: string,
    entries: Entry[],
  ) {
    entries.forEach((entry) => this.add(entry));
  }
  add(entry: Entry) {
    entry.parent = this;
    this.entries.push(entry);
  }
  async *values() {
    yield* [...this.entries];
  }
  async getDirectoryHandle(name: string, options?: { create?: boolean }) {
    const found = this.entries.find((e) => e.name === name && e.kind === "directory");
    if (found) return found;
    if (!options?.create) throw notFound();
    const folder = new FakeFolder(name, []);
    this.add(folder);
    return folder;
  }
  async getFileHandle(name: string, options?: { create?: boolean }) {
    const found = this.entries.find((e) => e.name === name && e.kind === "file");
    if (found) return found;
    if (!options?.create) throw notFound();
    const file = new FakeFile(name, "");
    this.add(file);
    return file;
  }
  async resolve(other: Entry): Promise<string[] | null> {
    const path: string[] = [];
    for (let at: Entry | null = other; at; at = at.parent) {
      if (at === this) return path;
      path.unshift(at.name);
    }
    return null;
  }
  async requestPermission() {
    return "granted";
  }
  async removeEntry(name: string) {
    const index = this.entries.findIndex((e) => e.name === name);
    if (index < 0) throw notFound();
    this.entries.splice(index, 1);
  }
  async queryPermission() {
    return "granted";
  }
  async isSameEntry(other: unknown) {
    return other === this;
  }
  /** Every file under this folder, as paths. */
  tree(prefix = ""): string[] {
    return this.entries
      .flatMap((e) => (e.kind === "file" ? [prefix + e.name] : e.tree(`${prefix}${e.name}/`)))
      .sort();
  }
  folders(): string[] {
    return this.entries
      .filter((e) => e.kind === "directory")
      .map((e) => e.name)
      .sort();
  }
}

async function finished(api: Awaited<ReturnType<typeof open>>) {
  await vi.waitFor(async () => expect((await api.job()).status).not.toBe("running"));
  return api.job();
}

async function open(folder: FakeFolder) {
  vi.stubGlobal("showDirectoryPicker", async () => folder);
  const { createWebApi } = await import("./api");
  const api = createWebApi();
  await api.browse!("", "");
  await api.scan(folder.name);
  await vi.waitFor(async () => expect((await api.job()).status).toBe("done"));
  return api;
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

describe("organizing on the website", () => {
  it("moves each track to its genre's folder, reuses similar folders, and undoes it", async () => {
    const folder = new FakeFolder("Set", [
      new FakeFolder("Afro-House", [new FakeFile("Kept.mp3", "k")]),
      new FakeFolder("Downloads", [
        new FakeFile("Tech.mp3", "t"),
        new FakeFile("Tech.lrc", "lyrics"),
      ]),
      new FakeFolder("Techno", [new FakeFile("Tech.mp3", "already one")]),
      new FakeFile("Loose.mp3", "l"),
    ]);
    const api = await open(folder);
    const ids = Object.fromEntries((await api.library()).tracks.map((t) => [t.path, t.id]));
    await api.updateTrack(ids["Downloads/Tech.mp3"]!, { genre: "Techno" });
    await api.updateTrack(ids["Loose.mp3"]!, { genre: "Afro House" });

    const plan = await api.organizePlan();
    expect(plan.moves.map((m) => [m.from, m.to])).toEqual([
      ["Loose.mp3", "Afro-House/Loose.mp3"],
      ["Downloads/Tech.mp3", "Techno/Tech (2).mp3"],
    ]);
    await api.organize(plan.planId);
    const done = await finished(api);
    expect(done.status).toBe("done");
    expect(folder.tree()).toEqual([
      "Afro-House/Kept.mp3",
      "Afro-House/Loose.mp3",
      "Techno/Tech (2).lrc",
      "Techno/Tech (2).mp3",
      "Techno/Tech.mp3",
    ]);
    // The emptied folder goes; the library follows the files.
    expect(folder.folders()).toEqual(["Afro-House", "Techno"]);
    const after = await api.library();
    expect(after.tracks.every((t) => t.inPlace)).toBe(true);
    expect(after.undoable).toBe(2);

    await api.undoOrganize();
    expect((await finished(api)).status).toBe("done");
    expect(folder.tree()).toEqual([
      "Afro-House/Kept.mp3",
      "Downloads/Tech.lrc",
      "Downloads/Tech.mp3",
      "Loose.mp3",
      "Techno/Tech.mp3",
    ]);
    expect((await api.library()).undoable).toBe(0);
  });

  it("refuses a plan that changed since it was shown", async () => {
    const folder = new FakeFolder("Other", [new FakeFile("A.mp3", "a")]);
    const api = await open(folder);
    const [track] = (await api.library()).tracks;
    await api.updateTrack(track!.id, { genre: "House" });
    const plan = await api.organizePlan();
    await api.updateTrack(track!.id, { genre: "Techno" });
    await api.organize(plan.planId);
    const job = await finished(api);
    expect(job.status === "failed" && job.error.code).toBe("plan_changed");
    expect(folder.tree()).toEqual(["A.mp3"]);
  });
});

describe("exporting from the website", () => {
  it("copies what is new or changed to the picked drive, and never deletes", async () => {
    const music = new FakeFolder("Music", [
      new FakeFolder("House", [new FakeFile("A.mp3", "aaa"), new FakeFile("A.lrc", "words")]),
      new FakeFile("B.mp3", "bb"),
    ]);
    const usb = new FakeFolder("USB", [
      new FakeFolder("Music", [new FakeFile("Old only on the drive.mp3", "o")]),
    ]);
    const api = await open(music);
    expect(await api.drives()).toEqual([]);
    vi.stubGlobal("showDirectoryPicker", async () => usb);
    expect(await api.pickDrive!()).toBe(true);
    const [drive] = await api.drives();
    expect(drive).toMatchObject({ label: "USB", free: -1, dest: "USB/Music" });

    const first = await api.exportPlan(drive!.serial);
    expect(first.copy.map((c) => [c.path, c.status])).toEqual([
      ["B.mp3", "new"],
      ["House/A.lrc", "new"],
      ["House/A.mp3", "new"],
    ]);
    expect(first.extra).toBe(1);
    await api.export(drive!.serial);
    const done = await finished(api);
    expect(done.status === "done" && done.result).toMatchObject({ copied: 3, bytes: 10 });
    expect(usb.tree()).toEqual([
      "Music/B.mp3",
      "Music/House/A.lrc",
      "Music/House/A.mp3",
      "Music/Old only on the drive.mp3",
    ]);

    // Nothing new: the copies carry today's date, yet they are known to be the same.
    expect((await api.exportPlan(drive!.serial)).copy).toEqual([]);
    const b = music.entries.find((e) => e.name === "B.mp3") as FakeFile;
    b.body = "bbbb";
    b.modified += 60_000;
    expect((await api.exportPlan(drive!.serial)).copy).toEqual([
      { path: "B.mp3", size: 4, status: "changed" },
    ]);
  });

  it("refuses a drive folder inside the music folder", async () => {
    const inner = new FakeFolder("Copy", []);
    const music = new FakeFolder("Mine", [new FakeFile("A.mp3", "a"), inner]);
    const api = await open(music);
    vi.stubGlobal("showDirectoryPicker", async () => inner);
    await api.pickDrive!();
    await expect(api.exportPlan("picked")).rejects.toMatchObject({
      problem: { code: "copy_inside" },
    });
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
