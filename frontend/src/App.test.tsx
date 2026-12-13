import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "./api/http";
import { App } from "./App";
import { createDemoApi, resetDemo } from "./demo/api";
import { LanguageProvider } from "./i18n/I18n";
import type { Api, Job } from "./lib/types";

beforeEach(() => {
  resetDemo();
  localStorage.clear();
});

async function open(overrides: Partial<Api> = {}) {
  const user = userEvent.setup();
  render(
    <LanguageProvider>
      <App api={{ ...createDemoApi(0), ...overrides }} />
    </LanguageProvider>,
  );
  await waitFor(() => expect(status()).not.toHaveTextContent(/Loading|Carregando/));
  return user;
}

const status = () => screen.getByRole("status");
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const table = () => within(screen.getByRole("region", { name: /^(Tracks|Faixas)$/ }));
const rows = () => table().getAllByRole("row").slice(1);
const deck = (n = 1) => within(screen.getByRole("region", { name: `Deck ${n}` }));

describe("language", () => {
  it("starts in English and switches every text to Portuguese, and back", async () => {
    const user = await open();
    expect(document.documentElement.lang).toBe("en");
    expect(screen.getByRole("heading", { name: "Library" })).toBeInTheDocument();
    expect(status()).toHaveTextContent("32 tracks in the library.");
    expect(button("English")).toHaveAttribute("aria-pressed", "true");

    await user.click(button("Português"));
    expect(document.documentElement.lang).toBe("pt-BR");
    expect(screen.getByRole("heading", { name: "Biblioteca" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Combina com esta" })).toBeInTheDocument();
    expect(status()).toHaveTextContent("32 faixas na biblioteca.");
    expect(button("Ligar som das prévias")).toBeInTheDocument();
    expect(button("Exportar para USB")).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Tom" })).toBeInTheDocument();
    expect(localStorage.getItem("dj-organizer:language")).toBe("pt");

    await user.click(button("English"));
    expect(screen.getByRole("heading", { name: "Library" })).toBeInTheDocument();
  });

  it("remembers the choice", async () => {
    localStorage.setItem("dj-organizer:language", "pt");
    await open();
    expect(screen.getByRole("heading", { name: "Biblioteca" })).toBeInTheDocument();
  });

  it("words the backend's problems in the language on screen", async () => {
    const failed: Job = {
      id: 1,
      kind: "scan",
      status: "failed",
      done: 0,
      total: 0,
      current: "",
      result: null,
      error: {
        code: "folder_not_found",
        message: "Folder not found: D:\\Nope",
        params: { folder: "D:\\Nope" },
      },
    };
    const user = await open({ scan: async () => failed });
    await user.click(button("Português"));
    await user.click(button("Ler pasta"));
    await waitFor(() => expect(status()).toHaveTextContent("Pasta não encontrada: D:\\Nope"));
    await user.click(button("English"));
    expect(status()).toHaveTextContent("Folder not found: D:\\Nope");
  });
});

describe("deck", () => {
  it("starts on a track that mixes, and loads the one picked in the table", async () => {
    const user = await open();
    expect(deck().getByRole("heading", { level: 2 }).textContent).not.toBe("");
    expect(screen.getByRole("complementary", { name: "Mixes with this one" })).toBeInTheDocument();

    await user.click(button("Load Low Orbit on the deck"));
    expect(deck().getByRole("heading", { level: 2 })).toHaveTextContent("Low Orbit");
    expect(deck().getByText(/8A, A minor, 124 BPM, energy 5 of 10/)).toBeInTheDocument();
    expect(deck().getByRole("slider", { name: /Jog wheel of deck 1, Low Orbit/ })).toBeTruthy();
    expect(button("Load Low Orbit on the deck")).toHaveAttribute("aria-current", "true");
  });

  it("has the equalizer, the filter and the fader on the deck", async () => {
    await open();
    for (const name of ["Low of deck 1", "Mid of deck 1", "High of deck 1", "Volume of deck 1"]) {
      expect(deck().getByRole("slider", { name })).toBeInTheDocument();
    }
    expect(deck().getByRole("slider", { name: /^Filter of deck 1/ })).toHaveValue("50");
    expect(button("Play deck 1")).toHaveAttribute("aria-pressed", "false");
  });

  it("suggests at most three tracks that mix with deck 1, and says why", async () => {
    const user = await open();
    await user.click(button("Load Low Orbit on the deck"));
    const suggestions = within(screen.getByRole("complementary", { name: "Mixes with this one" }));
    const all = suggestions.getAllByRole("button", { name: /load it on deck 2, or drag it/ });
    expect(all.length).toBeGreaterThan(0);
    expect(all.length).toBeLessThanOrEqual(3);
    // One of the deck's genre may be added, marked as almost or forced.
    const picks = all.filter(
      (pick) => !/^(almost|a stretch)/.test(pick.getAttribute("aria-label")!),
    );
    for (const pick of picks) {
      const key = within(pick).getByText(/^\d+[AB]$/).textContent;
      expect(["7A", "8A", "9A", "8B"]).toContain(key);
    }
    expect(suggestions.getAllByText(/same key|neighbour [+−]1|relative key/).length).toBe(
      picks.length,
    );
    expect(suggestions.getByLabelText("Following deck 1, the one loaded last")).toBeTruthy();
    // No how-to texts: the cards speak for themselves.
    expect(suggestions.queryByText(/hover/i)).not.toBeInTheDocument();
  });

  it("follows the deck loaded last, and a click loads the other one", async () => {
    const user = await open();
    await user.click(button("Load Low Orbit on the deck"));
    expect(screen.queryByRole("region", { name: "Deck 2" })).not.toBeInTheDocument();
    const aside = within(screen.getByRole("complementary", { name: "Mixes with this one" }));
    const first = aside.getAllByRole("button", { name: /load it on deck 2/ })[0]!;
    const firstTitle = first.getAttribute("aria-label")!.split(",")[0]!;
    await user.click(first);

    expect(deck(2).getByRole("heading", { level: 2 })).toHaveTextContent(firstTitle);
    expect(deck().getByRole("heading", { level: 2 })).toHaveTextContent("Low Orbit");
    expect(
      screen.getByRole("slider", { name: "Crossfader between deck 1 and deck 2" }),
    ).toHaveValue("50");

    // Now the list follows deck 2, and a click goes to deck 1.
    const strip = () => within(screen.getByRole("region", { name: "Mixes with this one" }));
    expect(strip().getByRole("heading", { name: `Mixes with ${firstTitle}` })).toBeTruthy();
    expect(strip().getByLabelText("Following deck 2, the one loaded last")).toBeTruthy();
    const next = strip().getAllByRole("button", { name: /load it on deck 1/ })[0]!;
    const nextTitle = next.getAttribute("aria-label")!.split(",")[0]!;
    await user.click(next);

    expect(deck().getByRole("heading", { level: 2 })).toHaveTextContent(nextTitle);
    expect(deck(2).getByRole("heading", { level: 2 })).toHaveTextContent(firstTitle);
    expect(strip().getByLabelText("Following deck 1, the one loaded last")).toBeTruthy();
    expect(strip().getAllByRole("button", { name: /load it on deck 2/ }).length).toBeGreaterThan(0);
  });

  it("never suggests a track that is already on a deck", async () => {
    const user = await open();
    await user.click(button("Load Low Orbit on the deck"));
    const aside = within(screen.getByRole("complementary", { name: "Mixes with this one" }));
    const first = aside.getAllByRole("button", { name: /load it on deck 2/ })[0]!;
    const firstTitle = first.getAttribute("aria-label")!.split(",")[0]!;
    await user.click(first);
    // The list now follows deck 2: neither Low Orbit on deck 1 nor deck 2's own track is in it.
    const strip = within(screen.getByRole("region", { name: "Mixes with this one" }));
    const titles = strip
      .getAllByRole("button", { name: /load it on deck/ })
      .map((card) => card.getAttribute("aria-label")!.replace(/^(almost|a stretch)[^:]*: /, ""))
      .map((label) => label.split(",")[0]);
    expect(titles).not.toContain("Low Orbit");
    expect(titles).not.toContain(firstTitle);
  });

  it("never suggests again a track that has left the decks", async () => {
    const user = await open();
    await user.click(button("Load Low Orbit on the deck"));
    const titlesOf = () =>
      within(screen.getByRole("region", { name: "Mixes with this one" }))
        .getAllByRole("button", { name: /load it on deck/ })
        .map((card) => card.getAttribute("aria-label")!.replace(/^(almost|a stretch)[^:]*: /, ""))
        .map((label) => label.split(",")[0]!);
    const aside = within(screen.getByRole("complementary", { name: "Mixes with this one" }));
    await user.click(aside.getAllByRole("button", { name: /load it on deck 2/ })[0]!);
    const heard = ["Low Orbit", deck(2).getByRole("heading", { level: 2 }).textContent!];
    // Three more tracks, each from the list: Low Orbit and the rest leave the decks for good.
    for (let round = 0; round < 3; round += 1) {
      const titles = titlesOf();
      for (const title of heard) expect(titles).not.toContain(title);
      const strip = within(screen.getByRole("region", { name: "Mixes with this one" }));
      const next = strip.getAllByRole("button", { name: /load it on deck/ })[0]!;
      heard.push(
        next
          .getAttribute("aria-label")!
          .replace(/^(almost|a stretch)[^:]*: /, "")
          .split(",")[0]!,
      );
      await user.click(next);
    }
  });

  it("loads a dragged card on the deck it is dropped on", async () => {
    const user = await open();
    await user.click(button("Load Low Orbit on the deck"));
    const aside = within(screen.getByRole("complementary", { name: "Mixes with this one" }));
    const card = aside.getAllByRole("button", { name: /or drag it/ })[0]!;
    const title = card.getAttribute("aria-label")!.split(",")[0]!;
    const data: Record<string, string> = {};
    const dataTransfer = {
      setData: (type: string, value: string) => (data[type] = value),
      getData: (type: string) => data[type] ?? "",
      get types() {
        return Object.keys(data);
      },
      effectAllowed: "",
      dropEffect: "",
    };
    const zone = screen.getByRole("region", { name: "Deck 1" }).closest("[data-zone]")!;
    fireEvent.dragStart(card, { dataTransfer });
    await waitFor(() => expect(zone).toHaveAttribute("data-drop"));
    fireEvent.dragOver(zone, { dataTransfer });
    fireEvent.drop(zone, { dataTransfer });

    // Dropped on deck 1 rather than the deck a click would use.
    expect(deck().getByRole("heading", { level: 2 })).toHaveTextContent(title);
    expect(screen.queryByRole("region", { name: "Deck 2" })).not.toBeInTheDocument();
    expect(zone).not.toHaveAttribute("data-drop");
  });

  it("still offers the closest tracks, marked as forced, when nothing mixes", async () => {
    const api = createDemoApi(0);
    const library = vi.fn(async () => {
      const data = await api.library();
      const [one, two] = data.tracks.filter((track) => track.key && track.bpm !== null);
      return {
        ...data,
        tracks: [
          { ...one!, key: "8A" as const, bpm: 124 },
          { ...two!, key: "2B" as const, bpm: 90 },
        ],
      };
    });
    await open({ ...api, library });
    const aside = within(screen.getByRole("complementary", { name: "Mixes with this one" }));
    expect(aside.getByRole("button", { name: /^a stretch, / })).toBeInTheDocument();
    expect(aside.getByText("a stretch")).toBeInTheDocument();
    expect(document.querySelector(".stage")).toHaveAttribute("data-layout", "one");
  });

  it("plays a library track on either deck with its small buttons, and pauses it", async () => {
    const user = await open();
    await user.click(button("Play Low Orbit on deck 2"));
    expect(deck(2).getByRole("heading", { level: 2 })).toHaveTextContent("Low Orbit");
    const pause = button("Pause Low Orbit on deck 2");
    expect(pause).toHaveAttribute("aria-pressed", "true");
    await user.click(pause);
    expect(button("Play Low Orbit on deck 2")).toHaveAttribute("aria-pressed", "false");

    await user.click(button("Play Overpass on deck 1"));
    expect(deck().getByRole("heading", { level: 2 })).toHaveTextContent("Overpass");
    expect(button("Pause Overpass on deck 1")).toBeInTheDocument();
  });

  it("drags a library track to deck 2", async () => {
    await open();
    const data: Record<string, string> = {};
    const dataTransfer = {
      setData: (type: string, value: string) => (data[type] = value),
      getData: (type: string) => data[type] ?? "",
      get types() {
        return Object.keys(data);
      },
      effectAllowed: "",
      dropEffect: "",
    };
    fireEvent.dragStart(button("Load Low Orbit on the deck"), { dataTransfer });
    const zone = document.querySelector('[data-zone="2"]')!;
    fireEvent.dragOver(zone, { dataTransfer });
    fireEvent.drop(zone, { dataTransfer });
    expect(deck(2).getByRole("heading", { level: 2 })).toHaveTextContent("Low Orbit");
  });

  it("reorders the library by dragging a row onto another, or with Alt and an arrow", async () => {
    const user = await open();
    const titles = () =>
      screen
        .getAllByRole("button", { name: /^Load .* on the deck$/ })
        .map((row) => row.getAttribute("aria-label")!.replace(/^Load | on the deck$/g, ""));
    const before = titles();
    const [first, second, third] = before;
    const data: Record<string, string> = {};
    const dataTransfer = {
      setData: (type: string, value: string) => (data[type] = value),
      getData: (type: string) => data[type] ?? "",
      get types() {
        return Object.keys(data);
      },
      effectAllowed: "",
      dropEffect: "",
    };
    // The third row dropped on the top half of the first one goes before it.
    fireEvent.dragStart(button(`Load ${third} on the deck`), { dataTransfer });
    const target = button(`Load ${first} on the deck`).closest("tr")!;
    fireEvent.dragOver(target, { dataTransfer, clientY: -1000 });
    expect(target).toHaveAttribute("data-drop", "before");
    fireEvent.drop(target, { dataTransfer });
    expect(titles().slice(0, 3)).toEqual([third, first, second]);
    expect(titles()).toHaveLength(before.length);
    // The order is now by hand: "Back to the columns" undoes it.
    expect(screen.getByRole("button", { name: "Another set" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    button(`Load ${first} on the deck`).focus();
    await user.keyboard("{Alt>}{ArrowDown}{/Alt}");
    expect(titles().slice(0, 3)).toEqual([third, second, first]);

    await user.click(screen.getByRole("button", { name: "Back to the columns" }));
    expect(titles()).toEqual(before);
  });

  it("shows the genre in its own colour", async () => {
    const user = await open();
    await user.click(button("Load Low Orbit on the deck"));
    const badge = deck().getByText(/^House$/i);
    expect(badge).toHaveClass("genre-badge");
    expect(badge).toHaveStyle({ background: "#fff0b3" });
  });

  it("orders the library as a set that starts from the deck, and goes back to columns", async () => {
    const user = await open();
    await user.click(button("Load Low Orbit on the deck"));
    await user.click(button("Set order"));
    expect(button("Another set")).toHaveAttribute("aria-pressed", "true");
    expect(within(rows()[0]!).getByText("Low Orbit")).toBeInTheDocument();
    expect(rows()).toHaveLength(32);
    await user.click(button("Another set"));
    expect(within(rows()[0]!).getByText("Low Orbit")).toBeInTheDocument();

    await user.click(button("Back to the columns"));
    expect(button("Set order")).toHaveAttribute("aria-pressed", "false");
  });

  it("filters to what mixes with the deck", async () => {
    const user = await open();
    await user.click(button("Load Low Orbit on the deck"));
    await user.click(screen.getByRole("checkbox", { name: /mixes with the deck \(8A\)/ }));
    const keys = rows().map((row) => within(row).queryByText(/^\d+[AB]$/)?.textContent);
    expect(rows().length).toBeLessThan(32);
    for (const key of keys) expect(["7A", "8A", "9A", "8B"]).toContain(key);
  });
});

describe("library", () => {
  it("filters the table with the search box", async () => {
    const user = await open();
    expect(rows()).toHaveLength(32);
    await user.type(screen.getByRole("searchbox"), "unit nine");
    expect(rows()).toHaveLength(4);
    await user.click(button("Clear filters"));
    expect(rows()).toHaveLength(32);
  });

  it("asks for a folder the first time and scans the one that was typed", async () => {
    const scan = vi.fn(createDemoApi(0).scan);
    const user = await open({
      scan,
      library: async () => ({ root: "", tracks: [], genres: [], undoable: 0 }),
    });
    expect(status()).toHaveTextContent("Type the path of your music folder");
    expect(button("Scan")).toBeDisabled();
    expect(button("Organize by genre")).toBeDisabled();

    await user.type(screen.getByLabelText("Music folder"), "D:\\Sets{Enter}");
    expect(scan).toHaveBeenCalledWith("D:\\Sets");
  });

  it("edits a track and goes back to the genre of the file", async () => {
    const user = await open();
    await user.click(button("Edit Low Orbit"));
    const editor = within(screen.getByRole("group", { name: "Edit Low Orbit" }));

    await user.selectOptions(editor.getByLabelText("Energy"), "9");
    const row = button("Load Low Orbit on the deck").closest("tr")!;
    expect(await within(row).findByLabelText("Energy 9 of 10")).toBeInTheDocument();

    await user.clear(editor.getByLabelText("Genre"));
    await user.type(editor.getByLabelText("Genre"), "Techno{Enter}");
    await user.click(await editor.findByRole("button", { name: "Use the genre from the file" }));
    await waitFor(() => expect(editor.getByLabelText("Genre")).toHaveValue("House"));
  });

  it("suggests the tracks not analyzed yet, shows them and analyzes only those", async () => {
    const api = createDemoApi(0);
    const analyze = vi.fn(api.analyze);
    const user = await open({ ...api, analyze });
    const note = within(screen.getByRole("note"));
    expect(note.getByText(/3 tracks have not been analyzed yet:/)).toHaveTextContent(
      /Static Bloom|Three A\.M\. Logic|Orchard Lights/,
    );

    await user.click(note.getByRole("button", { name: "Show them" }));
    expect(rows()).toHaveLength(3);
    expect(screen.getByRole("checkbox", { name: "Only tracks not analyzed yet" })).toBeChecked();

    await user.click(note.getByRole("button", { name: "Analyze 3 tracks" }));
    await waitFor(() => expect(status()).toHaveTextContent("Analyzed 3 tracks."));
    expect(analyze).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("note")).not.toBeInTheDocument();
    expect(screen.queryByText("needs analysis")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Analyze/ })).not.toBeInTheDocument();
  });

  it("closes the notice, and leaves out tracks whose analysis failed", async () => {
    const api = createDemoApi(0);
    const library = vi.fn(async () => {
      const data = await api.library();
      const [failed] = data.tracks.filter((track) => track.bpm === null);
      return {
        ...data,
        tracks: data.tracks.map((track) =>
          track.id === failed!.id ? { ...track, analysisError: "needs_ffmpeg" } : track,
        ),
      };
    });
    const user = await open({ ...api, library });
    const note = within(screen.getByRole("note"));
    expect(note.getByText(/2 tracks have not been analyzed yet/)).toBeInTheDocument();
    const failed = table().getByText("could not be analyzed");
    expect(failed).toHaveAttribute("title", "this format needs ffmpeg, which is not installed");

    await user.click(note.getByRole("button", { name: "Hide this notice" }));
    expect(screen.queryByRole("note")).not.toBeInTheDocument();
  });

  it("reads the folder picked in the system's folder picker straight away", async () => {
    const browse = vi.fn(async () => "E:\\Sets\\House");
    const api = createDemoApi(0);
    const scan = vi.fn(api.scan);
    const user = await open({ ...api, browse, scan });
    await user.click(button("Browse…"));
    expect(browse).toHaveBeenCalledWith(expect.any(String), "Choose the music folder");
    // The chosen folder is read at once: there is no separate Scan button.
    await waitFor(() => expect(scan).toHaveBeenCalledWith("E:\\Sets\\House"));
    expect(screen.queryByRole("button", { name: "Scan" })).not.toBeInTheDocument();
  });

  it("has no Browse button in the demo, which cannot open a picker", async () => {
    await open();
    expect(screen.queryByRole("button", { name: "Browse…" })).not.toBeInTheDocument();
  });

  it("moves the loose files at once and says where each went", async () => {
    const api = createDemoApi(0);
    const library = vi.fn(async () => {
      const data = await api.library();
      const [loose] = data.tracks.filter((track) => track.genre === "Techno");
      return {
        ...data,
        tracks: data.tracks.map((track) =>
          track.id === loose!.id ? { ...track, path: "Baby.mp3", inPlace: false } : track,
        ),
      };
    });
    const organizeLoose = vi.fn(async (): Promise<Job> => ({
      id: 9,
      done: 1,
      total: 1,
      current: "",
      status: "done",
      kind: "organize",
      error: null,
      result: { moved: 1, errors: [], moves: [{ file: "Baby.mp3", folder: "Techno" }] },
    }));
    const user = await open({ ...api, library, organizeLoose });
    await user.click(button(/Organize loose files/));
    expect(organizeLoose).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(status()).toHaveTextContent("Moved: Baby.mp3 → Techno."));
  });

  it("sets the volume and remembers it", async () => {
    const user = await open();
    const slider = screen.getByRole("slider", { name: "Volume" });
    expect(slider).toHaveValue("50");
    await user.click(button("Português"));
    fireEvent.change(slider, { target: { value: "48" } });
    expect(slider).toHaveValue("48");
    expect(localStorage.getItem("dj-organizer:volume")).toBe("0.48");
  });
});

describe("organize", () => {
  it("shows the moves, carries them out and undoes them", async () => {
    const user = await open();
    await user.click(button("Organize by genre"));
    expect(screen.getByText(/show as missing there until you relocate them/)).toBeInTheDocument();
    await user.click(button(/^Move \d+ files$/));
    await waitFor(() => expect(status()).toHaveTextContent(/Moved \d+ files/));
    expect(screen.queryAllByText("Unsorted/")).toHaveLength(0);

    await user.click(button("Undo organize"));
    await waitFor(() => expect(screen.getAllByText("Unsorted/").length).toBeGreaterThan(0));
  });

  it("lists the files that could not be moved, in the language on screen", async () => {
    const job: Job = {
      id: 1,
      kind: "organize",
      status: "done",
      done: 2,
      total: 2,
      current: "",
      error: null,
      result: {
        moved: 1,
        errors: [
          { file: "one.mp3", code: "os", message: "in use" },
          { file: "two.mp3", code: "gone", message: "no longer where it was moved to" },
        ],
      },
    };
    const user = await open({ organize: async () => job });
    await user.click(button("Organize by genre"));
    await user.click(button(/^Move \d+ files$/));
    expect(await screen.findByText("2 problems")).toBeInTheDocument();
    expect(screen.getByText("one.mp3: in use")).toBeInTheDocument();

    await user.click(button("Português"));
    expect(screen.getByText("2 problemas")).toBeInTheDocument();
    expect(screen.getByText("two.mp3: não está mais onde foi colocado")).toBeInTheDocument();
  });
});

describe("export", () => {
  it("copies only new and changed files to the drive", async () => {
    const user = await open();
    await user.click(button("Export to USB"));
    await user.click(await screen.findByRole("button", { name: "Copy 31 files" }));
    await waitFor(() => expect(status()).toHaveTextContent(/Copied 31 files .* to E:\\DJ Library/));

    await user.click(button("Export to USB"));
    expect(await screen.findByText(/already has every track/)).toBeInTheDocument();
  });

  it("does not start a copy that does not fit", async () => {
    const user = await open();
    await user.click(button("Export to USB"));
    await user.click(await screen.findByRole("radio", { name: /BACKUP/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/Pick another drive/);
    expect(button(/^Copy/)).toBeDisabled();
  });

  it("looks again for a drive that was not connected", async () => {
    const drives = vi.fn(createDemoApi(0).drives).mockResolvedValueOnce([]);
    const user = await open({ drives });
    await user.click(button("Export to USB"));
    await screen.findByText(/No USB drive found/);
    await user.click(button("Check again"));
    expect(await screen.findByRole("radio", { name: /DJ USB/ })).toBeChecked();
  });
});

describe("tasks", () => {
  it("shows progress, can be stopped and picks up a task after a reload", async () => {
    const running: Job = {
      id: 1,
      kind: "export",
      status: "running",
      done: 3,
      total: 10,
      current: "three.mp3",
      result: null,
      error: null,
    };
    let job: Job = running;
    const cancel = vi.fn(async () => (job = { ...running, status: "cancelled" }));
    const user = await open({ job: async () => job, cancel });

    expect(screen.getByText("Copying files, 3 of 10")).toBeInTheDocument();
    expect(button("Scan")).toBeDisabled();
    await user.click(button("Stop"));
    await waitFor(() => expect(status()).toHaveTextContent("Stopped after 3 of 10."));
    expect(button("Scan")).toBeEnabled();
  });

  it("says when the backend is gone, in either language", async () => {
    const offline = new ApiError({ code: "offline", message: "Cannot reach", params: {} });
    const user = await open({ library: () => Promise.reject(offline) });
    expect(status()).toHaveTextContent("Cannot reach DJ Organizer.");
    await user.click(button("Português"));
    expect(status()).toHaveTextContent("Não foi possível falar com o DJ Organizer.");
  });
});
