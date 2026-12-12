import { afterEach, describe, expect, it, vi } from "vitest";
import { createDemoApi } from "../demo/api";
import { sampleTracks } from "../demo/sample-library";
import {
  bandGain,
  crossfadeGains,
  DUCKED,
  filterCutoffs,
  nextRange,
  Player,
  PREVIEW_LEVEL,
  syncPitch,
} from "./player";

const [first, second, third] = sampleTracks();

describe("Player", () => {
  it("previews on hover, also while deck 1 plays", () => {
    const player = new Player(createDemoApi(0));
    player.decks[0].load(first!);
    player.decks[0].togglePlay();
    expect(player.getState().decks[0].playing).toBe(true);

    player.hover(second!);
    expect(player.getState().previewId).toBe(second!.id);
    player.leave(second!);
    expect(player.getState().previewId).toBeNull();
    player.dispose();
  });

  describe("in a hidden tab", () => {
    afterEach(() => {
      vi.useRealTimers();
      Reflect.deleteProperty(document, "hidden");
    });

    it("turns the record on a timer, and stops it when paused", () => {
      vi.useFakeTimers();
      const player = new Player(createDemoApi(0));
      player.decks[0].load(first!);
      player.decks[0].togglePlay();
      Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
      // A hidden tab gets no animation frames, so they must not be what turns the record.
      const frames = vi.spyOn(window, "requestAnimationFrame");
      document.dispatchEvent(new Event("visibilitychange"));
      vi.advanceTimersByTime(500);
      expect(vi.getTimerCount()).toBeGreaterThan(0);

      player.decks[0].togglePlay();
      vi.advanceTimersByTime(3000);
      expect(player.getState().decks[0].playing).toBe(false);
      expect(vi.getTimerCount()).toBe(0);
      expect(frames).not.toHaveBeenCalled();
      player.dispose();
    });
  });

  it("keeps the two decks apart", () => {
    const player = new Player(createDemoApi(0));
    player.decks[0].load(first!);
    player.decks[1].load(second!, true);
    player.decks[1].setBand(0, 0);
    player.decks[1].setFader(0.3);
    const [one, two] = player.getState().decks;
    expect([one.trackId, two.trackId]).toEqual([first!.id, second!.id]);
    expect(one.eq).toEqual([0.5, 0.5, 0.5]);
    expect(two.eq).toEqual([0, 0.5, 0.5]);
    expect([one.fader, two.fader]).toEqual([0.8, 0.3]);
  });

  it("goes on playing with the new track when another is picked while it plays", () => {
    const player = new Player(createDemoApi(0));
    player.decks[1].load(second!, true);
    player.decks[1].togglePlay();
    player.decks[1].load(third!, true);
    expect(player.getState().decks[1]).toMatchObject({ trackId: third!.id, playing: true });
    player.dispose();
  });

  it("remembers the deck loaded last, for the suggestions to follow", () => {
    const player = new Player(createDemoApi(0));
    expect(player.getState().reference).toBe(0);
    player.decks[1].load(second!, true);
    expect(player.getState().reference).toBe(1);
    player.decks[0].load(third!, true);
    expect(player.getState().reference).toBe(0);
    // Loading the same track again changes nothing.
    player.decks[1].load(second!, true);
    expect(player.getState().reference).toBe(0);
    player.dispose();
  });

  it("keeps a preview under both decks, which only dip a little while it plays", () => {
    const fader = new Player(createDemoApi(0)).getState().decks[0].fader;
    expect(DUCKED).toBeGreaterThanOrEqual(0.5);
    expect(PREVIEW_LEVEL).toBeLessThan(DUCKED * fader);
  });

  it("snaps the filter to the middle near it", () => {
    const player = new Player(createDemoApi(0));
    player.decks[0].setFilter(0.02);
    expect(player.getState().decks[0].filter).toBe(0);
    player.decks[0].setFilter(-0.5);
    expect(player.getState().decks[0].filter).toBe(-0.5);
  });
});

describe("the mixer's curves", () => {
  it("leaves the sound alone in the middle of each knob", () => {
    expect(bandGain(0.5)).toBe(0);
    expect(bandGain(1)).toBe(6);
    expect(bandGain(0)).toBeLessThan(-24);
    expect(filterCutoffs(0)).toEqual({ lowpass: 20000, highpass: 20 });
  });

  it("cuts the highs to the left and the lows to the right", () => {
    expect(filterCutoffs(-1).lowpass).toBeCloseTo(200);
    expect(filterCutoffs(-1).highpass).toBe(20);
    expect(filterCutoffs(1).highpass).toBeCloseTo(6000);
    expect(filterCutoffs(1).lowpass).toBe(20000);
  });

  it("plays both decks in full in the middle of the crossfader, and only deck 1 alone", () => {
    expect(crossfadeGains(0.5, true)).toEqual([1, 1]);
    expect(crossfadeGains(0, true)).toEqual([1, 0]);
    expect(crossfadeGains(1, true)).toEqual([0, 1]);
    expect(crossfadeGains(0.75, true)).toEqual([0.5, 1]);
    expect(crossfadeGains(1, false)).toEqual([1, 0]);
  });
});

describe("tempo", () => {
  it("matches the other tempo, taking half and double time as the same", () => {
    expect(syncPitch(124, 126, 0.06)).toBeCloseTo(2 / 124);
    expect(syncPitch(70, 140, 0.06)).toBeCloseTo(0);
    expect(syncPitch(140, 72, 0.06)).toBeCloseTo(144 / 140 - 1);
  });

  it("stays within the range, and goes up to double speed in wide", () => {
    expect(syncPitch(100, 128, 0.06)).toBe(0.06);
    expect(syncPitch(100, 128, 0.16)).toBe(0.16);
    expect(syncPitch(100, 128, 1)).toBeCloseTo(0.28);
  });

  it("goes round the ranges from ±6% to wide and back", () => {
    expect([nextRange(0.06), nextRange(0.08), nextRange(0.16), nextRange(1)]).toEqual([
      0.08, 0.16, 1, 0.06,
    ]);
  });

  it("moves the pitch with the fader, keeps it within a narrower range, and syncs decks", () => {
    const player = new Player(createDemoApi(0));
    const [one, two] = player.decks;
    one.load({ ...first!, bpm: 120 });
    two.load({ ...second!, bpm: 123 }, true);
    expect(player.getState().decks[0]).toMatchObject({ pitch: 0, range: 0.06 });

    one.setTempoFader(0.5);
    expect(player.getState().decks[0].pitch).toBeCloseTo(0.03);
    one.cycleRange();
    one.cycleRange();
    one.setTempoFader(1);
    expect(player.getState().decks[0]).toMatchObject({ pitch: 0.16, range: 0.16 });
    one.cycleRange();
    one.cycleRange();
    expect(player.getState().decks[0]).toMatchObject({ pitch: 0.06, range: 0.06 });

    expect(player.sync(1)).toBe(true);
    expect(two.tempo()).toBeCloseTo(127.2);
    player.dispose();
  });
});
