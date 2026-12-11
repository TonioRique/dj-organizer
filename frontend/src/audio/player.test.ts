import { describe, expect, it } from "vitest";
import { createDemoApi } from "../demo/api";
import { sampleTracks } from "../demo/sample-library";
import { Player } from "./player";

const [first, second, third] = sampleTracks();

describe("Player", () => {
  it("previews on hover while the deck is stopped", () => {
    const player = new Player(createDemoApi(0));
    player.load(first!);
    player.hover(second!);
    expect(player.getState().previewId).toBe(second!.id);
    player.leave(second!);
    expect(player.getState().previewId).toBeNull();
  });

  it("does not preview on hover while the deck plays, and a click keeps it playing", () => {
    const player = new Player(createDemoApi(0));
    player.load(first!);
    player.togglePlay();
    expect(player.getState().playing).toBe(true);

    player.hover(second!);
    expect(player.getState().previewId).toBeNull();

    player.load(third!, true);
    expect(player.getState()).toMatchObject({ deckId: third!.id, playing: true });
    player.dispose();
  });
});
