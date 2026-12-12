import type { Band, DeckIndex } from "../audio/player";

/**
 * What the Pioneer DDJ-FLX4 says over MIDI, turned into what it means here. The numbers
 * come from the controller's MIDI messages as Mixxx maps them (res/controllers in the
 * Mixxx repository), checked against the controller where noted.
 */
export type Action =
  | { type: "play"; deck: DeckIndex }
  | { type: "cue"; deck: DeckIndex }
  | { type: "shift"; deck: DeckIndex; down: boolean }
  /** A hand on top of the jog wheel, or off it. */
  | { type: "touch"; deck: DeckIndex; on: boolean }
  /** The top of the wheel turned under the hand: ticks, 720 to a turn. */
  | { type: "scratch"; deck: DeckIndex; ticks: number }
  /** The side of the wheel turned, or the top without a hand on it. */
  | { type: "bend"; deck: DeckIndex; ticks: number }
  /** -1 at the top of the tempo fader, 1 at the bottom. */
  | { type: "tempo"; deck: DeckIndex; position: number }
  | { type: "sync"; deck: DeckIndex }
  /** SHIFT and BEAT SYNC: the next tempo range. */
  | { type: "range"; deck: DeckIndex }
  | { type: "fader"; deck: DeckIndex; value: number }
  | { type: "eq"; deck: DeckIndex; band: Band; value: number }
  /** -1 cuts the highs, 1 the lows. */
  | { type: "filter"; deck: DeckIndex; value: number }
  | { type: "crossfader"; value: number }
  /** The BROWSE knob: rows down (or up, below 0). */
  | { type: "browse"; steps: number }
  | { type: "load"; deck: DeckIndex };

const NOTE = 0x90;
const CONTROL = 0xb0;
const PRESS = 0x7f;
const FULL = 0x3fff;

/** Notes on each deck's channel. */
const PLAY = 0x0b;
const CUE = 0x0c;
const SHIFT = 0x3f;
const SHIFT_CUE = 0x48;
const JOG_TOUCH = 0x36;
const JOG_TOUCH_SHIFT = 0x67;
const SYNC = 0x58;
const SHIFT_SYNC = 0x60;

/** Controls on each deck's channel: the first of a pair is the coarse half. */
const JOG_SIDE = 0x21;
const JOG_TOP = 0x22;
const JOG_TOP_FREE = 0x23;
const TEMPO = 0x00;
const FADER = 0x13;
const EQ: Record<number, Band> = { 0x07: 2, 0x0b: 1, 0x0f: 0 };

/** On the mixer's own channel (7). */
const MIXER = 6;
const CROSSFADER = 0x1f;
const FILTER: Record<number, DeckIndex> = { 0x17: 0, 0x18: 1 };
const BROWSE = 0x40;
const LOADS: Record<number, DeckIndex> = { 0x46: 0, 0x47: 1 };

/** The fine half of a value comes 0x20 after the coarse one. */
const FINE = 0x20;

/** A value of 0..127 around 64, as the jog wheels send it, in ticks. */
const around = (value: number) => value - 64;
/** A step of the BROWSE knob: 1 is one row down, 127 one row up. */
const step = (value: number) => (value > 64 ? value - 128 : value);

/**
 * Reads the controller's messages one by one. Faders and knobs send their value in two
 * halves, coarse then fine, so it keeps the coarse half until the fine one comes.
 */
export class Flx4Decoder {
  private readonly coarse = new Map<number, number>();

  decode(data: ArrayLike<number>): Action | null {
    const [status = 0, number = 0, value = 0] = Array.from(data);
    const kind = status & 0xf0;
    const channel = status & 0x0f;

    if (kind === NOTE && channel === MIXER) {
      const deck = LOADS[number];
      return deck !== undefined && value === PRESS ? { type: "load", deck } : null;
    }
    if (kind === CONTROL && channel === MIXER) {
      if (number === BROWSE) return { type: "browse", steps: step(value) };
      const full = this.join(status, number, value);
      if (full === null) return null;
      const base = number >= FINE ? number - FINE : number;
      if (base === CROSSFADER) return { type: "crossfader", value: full / FULL };
      const deck = FILTER[base];
      return deck === undefined ? null : { type: "filter", deck, value: (full / FULL) * 2 - 1 };
    }
    if (channel > 1) return null;
    const deck = channel as DeckIndex;

    if (kind === NOTE) {
      const down = value === PRESS;
      switch (number) {
        case SHIFT:
          return { type: "shift", deck, down };
        case JOG_TOUCH:
        case JOG_TOUCH_SHIFT:
          return { type: "touch", deck, on: down };
      }
      if (!down) return null;
      switch (number) {
        case PLAY:
          return { type: "play", deck };
        case CUE:
        case SHIFT_CUE:
          return { type: "cue", deck };
        case SYNC:
          return { type: "sync", deck };
        case SHIFT_SYNC:
          return { type: "range", deck };
      }
      return null;
    }

    if (kind === CONTROL) {
      if (number === JOG_TOP) return { type: "scratch", deck, ticks: around(value) };
      if (number === JOG_SIDE || number === JOG_TOP_FREE) {
        return { type: "bend", deck, ticks: around(value) };
      }
      const full = this.join(status, number, value);
      if (full === null) return null;
      const base = number >= FINE ? number - FINE : number;
      // As in Mixxx's mapping: 0 is the fast end. Still to be checked on the controller.
      if (base === TEMPO) return { type: "tempo", deck, position: 1 - full / 0x2000 };
      if (base === FADER) return { type: "fader", deck, value: full / FULL };
      const band = EQ[base];
      if (band !== undefined) return { type: "eq", deck, band, value: full / FULL };
    }
    return null;
  }

  /** A fader's value from its two halves; the coarse half alone moves it already. */
  private join(status: number, number: number, value: number): number | null {
    if (number < FINE) {
      this.coarse.set((status << 8) | number, value);
      return value << 7;
    }
    if (number >= 0x40) return null;
    const coarse = this.coarse.get((status << 8) | (number - FINE));
    return coarse === undefined ? null : (coarse << 7) | value;
  }
}

/** The lights on the controller that follow the decks. */
export function deckLights(deck: DeckIndex, play: boolean, cue: boolean): number[][] {
  const status = NOTE | deck;
  return [
    [status, PLAY, play ? PRESS : 0],
    [status, CUE, cue ? PRESS : 0],
  ];
}
