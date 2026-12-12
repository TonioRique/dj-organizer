import { describe, expect, it } from "vitest";
import { Flx4Decoder } from "./flx4";

describe("the DDJ-FLX4's messages", () => {
  it("reads the buttons of each deck, on press only", () => {
    const d = new Flx4Decoder();
    expect(d.decode([0x90, 0x0b, 0x7f])).toEqual({ type: "play", deck: 0 });
    expect(d.decode([0x91, 0x0b, 0x7f])).toEqual({ type: "play", deck: 1 });
    expect(d.decode([0x90, 0x0b, 0x00])).toBeNull();
    expect(d.decode([0x91, 0x0c, 0x7f])).toEqual({ type: "cue", deck: 1 });
    expect(d.decode([0x90, 0x58, 0x7f])).toEqual({ type: "sync", deck: 0 });
    expect(d.decode([0x90, 0x60, 0x7f])).toEqual({ type: "range", deck: 0 });
  });

  it("reads the jog wheel: the hand on top, turning it, and its side", () => {
    const d = new Flx4Decoder();
    expect(d.decode([0x90, 0x36, 0x7f])).toEqual({ type: "touch", deck: 0, on: true });
    expect(d.decode([0x90, 0x36, 0x00])).toEqual({ type: "touch", deck: 0, on: false });
    expect(d.decode([0xb0, 0x22, 66])).toEqual({ type: "scratch", deck: 0, ticks: 2 });
    expect(d.decode([0xb1, 0x21, 61])).toEqual({ type: "bend", deck: 1, ticks: -3 });
  });

  it("joins the two halves of a fader", () => {
    const d = new Flx4Decoder();
    expect(d.decode([0xb0, 0x13, 0x7f])).toMatchObject({ type: "fader", deck: 0 });
    expect(d.decode([0xb0, 0x33, 0x7f])).toEqual({ type: "fader", deck: 0, value: 1 });
    d.decode([0xb1, 0x00, 0x40]);
    expect(d.decode([0xb1, 0x20, 0x00])).toEqual({ type: "tempo", deck: 1, position: 0 });
    d.decode([0xb0, 0x07, 0x00]);
    expect(d.decode([0xb0, 0x27, 0x00])).toEqual({ type: "eq", deck: 0, band: 2, value: 0 });
    d.decode([0xb6, 0x1f, 0x40]);
    expect(d.decode([0xb6, 0x3f, 0x00])).toMatchObject({ type: "crossfader" });
    d.decode([0xb6, 0x18, 0x7f]);
    expect(d.decode([0xb6, 0x38, 0x7f])).toEqual({ type: "filter", deck: 1, value: 1 });
  });

  it("reads the BROWSE knob and the LOAD buttons", () => {
    const d = new Flx4Decoder();
    expect(d.decode([0xb6, 0x40, 0x01])).toEqual({ type: "browse", steps: 1 });
    expect(d.decode([0xb6, 0x40, 0x7f])).toEqual({ type: "browse", steps: -1 });
    expect(d.decode([0x96, 0x47, 0x7f])).toEqual({ type: "load", deck: 1 });
  });

  it("leaves what it does not know alone", () => {
    const d = new Flx4Decoder();
    expect(d.decode([0x97, 0x00, 0x7f])).toBeNull();
    expect(d.decode([0xb0, 0x04, 0x40])).toBeNull();
    expect(d.decode([])).toBeNull();
  });
});
