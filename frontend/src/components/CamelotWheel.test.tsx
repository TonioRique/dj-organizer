import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { sampleTracks } from "../demo/sample-library";
import { LanguageProvider } from "../i18n/I18n";
import type { Language } from "../lib/camelot";
import { trackForKey } from "../lib/library";
import { CamelotWheel } from "./CamelotWheel";

const tracks = sampleTracks().filter((t) => t.key === "8A" || t.key === "9A");
const deck = tracks.find((t) => t.title === "Low Orbit")!;

function setup(language: Language = "en") {
  const onHover = vi.fn();
  const onPick = vi.fn();
  render(
    <LanguageProvider initial={language}>
      <CamelotWheel
        counts={
          new Map([
            ["8A", tracks.filter((t) => t.key === "8A").length],
            ["9A", tracks.filter((t) => t.key === "9A").length],
          ])
        }
        deckKey="8A"
        previewKey={null}
        audible={false}
        trackFor={(key) => trackForKey(tracks, key, deck)}
        onHover={onHover}
        onLeave={vi.fn()}
        onPick={onPick}
      />
    </LanguageProvider>,
  );
  return { user: userEvent.setup(), onHover, onPick };
}

describe("CamelotWheel", () => {
  it("has one tab stop and moves around the wheel with the arrow keys", async () => {
    const { user } = setup();
    const keys = screen.getAllByRole("button");
    expect(keys).toHaveLength(24);
    expect(keys.filter((key) => key.getAttribute("tabindex") === "0")).toHaveLength(1);

    await user.tab();
    expect(document.activeElement).toHaveAccessibleName(/^8A, A minor, \d tracks?\. Hover/);
    await user.keyboard("{ArrowRight}");
    expect(document.activeElement).toHaveAccessibleName(/^9A, E minor/);
    await user.keyboard("{ArrowUp}");
    expect(document.activeElement).toHaveAccessibleName("9B, G major, 0 tracks");
    expect(document.activeElement).toHaveAttribute("aria-disabled", "true");
  });

  it("previews a key's track on focus and puts it on the deck with Enter", async () => {
    const { user, onHover, onPick } = setup();
    await user.tab();
    await user.keyboard("{ArrowRight}");
    const nineA = trackForKey(tracks, "9A", deck)!;
    expect(onHover).toHaveBeenLastCalledWith(nineA);
    await user.keyboard("{Enter}");
    expect(onPick).toHaveBeenCalledWith(nineA);
  });

  it("names the keys in Portuguese", () => {
    setup("pt");
    expect(screen.getByRole("button", { name: /^8A, Lá menor, \d faixas?/ })).toBeInTheDocument();
    expect(screen.getByRole("group", { name: /^Roda Camelot/ })).toBeInTheDocument();
  });
});
