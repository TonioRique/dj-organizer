import { describe, expect, it, vi } from "vitest";
import { Player } from "../audio/player";
import { createDemoApi } from "../demo/api";
import { sampleTracks } from "../demo/sample-library";
import { Controller } from "./controller";

const [first, second] = sampleTracks();

/** The tempo fader of deck 1 at a position from -1 (top) to 1 (bottom). */
function tempo(controller: Controller, position: number) {
  const full = Math.round((1 - position) * 0x2000);
  const clamped = Math.min(0x3fff, Math.max(0, full));
  controller.receive([0xb0, 0x00, clamped >> 7]);
  controller.receive([0xb0, 0x20, clamped & 0x7f]);
}

describe("the controller", () => {
  it("plays, mixes and browses from the controller's messages", () => {
    const player = new Player(createDemoApi(0));
    const controller = new Controller(player);
    const browse = vi.fn();
    const load = vi.fn();
    controller.setHands({ browse, load });
    player.decks[0].load(first!);
    player.decks[1].load(second!);

    controller.receive([0x90, 0x0b, 0x7f]);
    expect(player.getState().decks[0].playing).toBe(true);
    controller.receive([0xb1, 0x13, 0x00]);
    controller.receive([0xb1, 0x33, 0x00]);
    expect(player.getState().decks[1].fader).toBe(0);
    controller.receive([0xb6, 0x40, 0x02]);
    controller.receive([0x96, 0x46, 0x7f]);
    expect(browse).toHaveBeenCalledWith(2);
    expect(load).toHaveBeenCalledWith(0);
    player.dispose();
  });

  it("takes the tempo over only once the fader reaches the deck's tempo", () => {
    const player = new Player(createDemoApi(0));
    const controller = new Controller(player);
    player.decks[0].load(first!);
    const pitch = () => player.getState().decks[0].pitch;

    tempo(controller, 0.5);
    expect(pitch()).toBe(0);
    tempo(controller, -0.2);
    expect(pitch()).toBeCloseTo(-0.2 * 0.06, 3);
    tempo(controller, 0.5);
    expect(pitch()).toBeCloseTo(0.03, 3);

    // SYNC, or another range, leaves the fader behind: moving it again does nothing yet.
    player.decks[0].setPitch(-0.03);
    tempo(controller, 0.6);
    expect(pitch()).toBeCloseTo(-0.03);
    tempo(controller, -0.6);
    expect(pitch()).toBeCloseTo(-0.036, 3);
    player.dispose();
  });
});
