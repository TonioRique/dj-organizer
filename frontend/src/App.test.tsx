import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { App } from "./App";

beforeAll(() => {
  // jsdom has no canvas, no matchMedia and no modal dialogs.
  HTMLCanvasElement.prototype.getContext = vi.fn(() => null) as never;
  window.matchMedia = vi.fn(() => ({ matches: true })) as never;
});

function rows() {
  return within(screen.getByRole("region", { name: "Tracks" })).getAllByRole("row").slice(1);
}

describe("App", () => {
  it("filters the table with the search box and the wheel", async () => {
    const user = userEvent.setup();
    render(<App />);
    expect(rows()).toHaveLength(32);

    await user.type(screen.getByRole("searchbox"), "unit nine");
    expect(rows()).toHaveLength(4);
    expect(screen.getByText("of 32 tracks", { exact: false })).toHaveTextContent("4 of 32 tracks");

    await user.click(screen.getByRole("button", { name: "Clear filters" }));
    await user.click(screen.getByRole("button", { name: /^8A,/ }));
    expect(screen.getByRole("button", { name: /Stop showing only tracks that mix with 8A/ })).toBeInTheDocument();
    expect(rows().length).toBeLessThan(32);
  });

  it("detects missing BPM and key", async () => {
    const user = userEvent.setup();
    render(<App />);
    const detect = screen.getByRole("button", { name: /Detect BPM and key/ });
    expect(detect).toHaveTextContent("3");
    await user.click(detect);
    expect(screen.getByRole("status")).toHaveTextContent("Detected BPM and key for 3 tracks.");
    expect(screen.queryByText("needs analysis")).not.toBeInTheDocument();
  });

  it("organizes by genre and undoes it", async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole("button", { name: "Organize by genre" }));
    await user.click(screen.getByRole("button", { name: /^Move \d+ files$/ }));
    expect(screen.getByRole("status")).toHaveTextContent(/Moved \d+ files into 6 genre folders/);
    expect(screen.queryAllByText("Unsorted/")).toHaveLength(0);

    await user.click(screen.getByRole("button", { name: "Undo organize" }));
    expect(screen.getAllByText("Unsorted/").length).toBeGreaterThan(0);
  });

  it("copies only new and changed files to the drive", async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole("button", { name: "Export to USB" }));
    await user.click(screen.getByRole("button", { name: "Copy 31 files" }));
    expect(screen.getByRole("status")).toHaveTextContent(/Copied 31 files .* to DJ USB \(E:\)/);

    await user.click(screen.getByRole("button", { name: "Export to USB" }));
    expect(screen.getByText("This drive already has every track. Nothing to copy.")).toBeInTheDocument();
  });
});
