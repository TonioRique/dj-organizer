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
const deck = () => within(screen.getByRole("region", { name: "Deck" }));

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
  it("starts with the slowest track and loads the one picked in the table", async () => {
    const user = await open();
    expect(deck().getByRole("heading", { level: 1 })).toHaveTextContent("Corner Store Sunday");

    await user.click(button("Load Low Orbit on the deck"));
    expect(deck().getByRole("heading", { level: 1 })).toHaveTextContent("Low Orbit");
    expect(deck().getByText(/8A, A minor, 124 BPM, energy 5 of 10/)).toBeInTheDocument();
    expect(button("Load Low Orbit on the deck")).toHaveAttribute("aria-current", "true");
  });

  it("suggests tracks in neighbouring keys and loads one", async () => {
    const user = await open();
    await user.click(button("Load Low Orbit on the deck"));
    const suggestions = within(screen.getByRole("complementary", { name: "Mixes with this one" }));
    const picks = suggestions.getAllByRole("button", { name: /Hover to listen\.$/ });
    expect(picks.length).toBeGreaterThan(0);
    expect(suggestions.getByText("Same key in major: brightens the mood")).toBeInTheDocument();

    await user.click(picks[0]!);
    expect(deck().getByRole("heading", { level: 1 })).not.toHaveTextContent("Low Orbit");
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

  it("fills the folder from the system's folder picker", async () => {
    const browse = vi.fn(async () => "E:\\Sets\\House");
    const user = await open({ browse });
    await user.click(button("Browse…"));
    expect(browse).toHaveBeenCalledWith(expect.any(String), "Choose the music folder");
    expect(screen.getByLabelText("Music folder")).toHaveValue("E:\\Sets\\House");
  });

  it("has no Browse button in the demo, which cannot open a picker", async () => {
    await open();
    expect(screen.queryByRole("button", { name: "Browse…" })).not.toBeInTheDocument();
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
