import {
  useSyncExternalStore,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import type { Api, Track } from "../lib/types";
import { beatAt, findGrid, type Grid } from "./grid";
import { renderLoop } from "./synth";

/** Seconds of audio in one turn of the record, at 33⅓ rpm. */
const TURN = 1.8;
const NOMINAL = (2 * Math.PI) / TURN;
const PREVIEW_MS = 7000;
/** The mouse has to rest on a track this long before its preview starts. */
const HOVER_MS = 200;
/** How far a nudge of the paused record moves it: 20 ms of audio, in turns. */
const NUDGE_TURN = (0.02 / 1.8) * 2 * Math.PI;
/** A hidden tab gets no animation frames, so the record turns on a timer there. */
const HIDDEN_TICK_MS = 100;

function tabHidden(): boolean {
  return typeof document !== "undefined" && document.hidden;
}
/** How loud both decks stay while a preview plays over them: a small dip, not a cut. */
export const DUCKED = 0.6;
/** How loud a preview plays, against the decks' full level: always under them. */
export const PREVIEW_LEVEL = 0.4;
/** Scratching back plays a reversed copy of this much audio before the hand. */
const REVERSE_SECONDS = 30;
/** Where a preview of a real track starts: past most intros. */
const PREVIEW_AT = 0.35;

export type DeckIndex = 0 | 1;

/**
 * How far the tempo fader reaches either way, as on a CDJ: ±6%, ±8%, ±16% or wide, which
 * goes from a standstill to twice as fast.
 */
export const TEMPO_RANGES = [0.06, 0.08, 0.16, 1] as const;
export type TempoRange = (typeof TEMPO_RANGES)[number];

/** Ticks in one turn of the controller's jog wheel, the same as the turn of the record here. */
export const JOG_TICKS = 720;

/** The range after this one, back to the first after wide. */
export function nextRange(range: TempoRange): TempoRange {
  return TEMPO_RANGES[(TEMPO_RANGES.indexOf(range) + 1) % TEMPO_RANGES.length]!;
}

/**
 * The pitch that brings a track at `own` BPM to `target`. Half and double time count as the
 * same tempo: 70 follows 140 at its own speed. The pitch stays within the range.
 */
export function syncPitch(own: number, target: number, range: TempoRange): number {
  const ratios = [target / 2, target, target * 2].map((bpm) => bpm / own);
  const ratio = ratios.reduce((best, r) =>
    Math.abs(Math.log(r)) < Math.abs(Math.log(best)) ? r : best,
  );
  return clamp(ratio - 1, -range, range);
}

/** The three bands of a deck's equalizer, bass first. */
export type Band = 0 | 1 | 2;

export type DeckState = {
  trackId: string | null;
  status: "idle" | "loading" | "ready" | "error";
  /** The browser could not decode this file. */
  error: boolean;
  playing: boolean;
  grabbed: boolean;
  /** Seconds into the track. */
  position: number;
  /** Seconds; 0 while unknown. */
  length: number;
  /** Each band from 0 (cut) to 1 (boost); 0.5 leaves it as it is. */
  eq: [number, number, number];
  /** -1 cuts the highs, 1 cuts the lows, 0 leaves the sound alone. */
  filter: number;
  /** The channel fader, 0 to 1. */
  fader: number;
  /** How much faster (or, below 0, slower) than the record's own tempo: 0.02 is +2%. */
  pitch: number;
  range: TempoRange;
  /** Where the beats fall, once the track is decoded and its beat found. */
  grid: Grid | null;
};

export type PlayerState = {
  soundOn: boolean;
  /** The browser has no Web Audio at all. */
  noSound: boolean;
  /** 0 to 1, for everything that plays. Kept in this browser. */
  volume: number;
  /** 0 is all deck 1, 1 is all deck 2; both play in full in the middle. */
  crossfader: number;
  decks: [DeckState, DeckState];
  previewId: string | null;
  /** True while the preview is actually making sound. */
  audible: boolean;
  /** The deck loaded last: the suggestions follow it. */
  reference: DeckIndex;
};

type Loaded = { id: string; buffer: AudioBuffer; loop: boolean; reversed?: AudioBuffer };

type Motion = {
  angle: number;
  velocity: number;
  hand: number;
  lastMove: number;
  lastAngle: number;
  nudge: number;
  nudgeUntil: number;
  grabbed: boolean;
};

type Preview = {
  id: string;
  audio?: HTMLAudioElement;
  source?: AudioBufferSourceNode;
  gain?: GainNode;
  timer?: ReturnType<typeof setTimeout>;
  /** The website's file, lent to the audio element while the preview plays. */
  objectUrl?: string;
};

type Chain = {
  input: GainNode;
  bands: [BiquadFilterNode, BiquadFilterNode, BiquadFilterNode];
  lowpass: BiquadFilterNode;
  highpass: BiquadFilterNode;
  fader: GainNode;
  cross: GainNode;
};

/** How fast a paused record slows down, as a time constant in seconds. */
const BRAKE = 0.15;

function approach(current: number, target: number, dt: number, tau: number): number {
  return target + (current - target) * Math.exp(-dt / tau);
}

function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value));
}

function reverse(buffer: AudioBuffer, from: number, to: number): AudioBuffer {
  const start = Math.max(0, Math.floor(from * buffer.sampleRate));
  const end = Math.min(buffer.length, Math.ceil(to * buffer.sampleRate));
  const length = Math.max(1, end - start);
  const result = new AudioBuffer({
    length,
    sampleRate: buffer.sampleRate,
    numberOfChannels: buffer.numberOfChannels,
  });
  for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
    const source = buffer.getChannelData(channel);
    const target = result.getChannelData(channel);
    for (let i = 0; i < length; i++) target[i] = source[end - 1 - i] ?? 0;
  }
  return result;
}

/** A knob turned all the way down nearly kills the band; all the way up adds 6 dB. */
export function bandGain(value: number): number {
  return value >= 0.5 ? (value - 0.5) * 12 : (0.5 - value) * -52;
}

/** Cutoffs for the filter knob: the low-pass falls from 20 kHz, the high-pass rises from 20 Hz. */
export function filterCutoffs(value: number): { lowpass: number; highpass: number } {
  const amount = Math.abs(value);
  return {
    lowpass: value < 0 ? 20000 * Math.pow(200 / 20000, amount) : 20000,
    highpass: value > 0 ? 20 * Math.pow(6000 / 20, amount) : 20,
  };
}

/** The mixer's crossfader: each side plays in full up to the middle, then fades out. */
export function crossfadeGains(position: number, twoDecks: boolean): [number, number] {
  if (!twoDecks) return [1, 0];
  return [Math.min(1, 2 * (1 - position)), Math.min(1, 2 * position)];
}

const VOLUME_KEY = "dj-organizer:volume";
/** Quieter than full scale: tracks are mastered loud, and this plays next to other apps. */
const DEFAULT_VOLUME = 0.5;

function savedVolume(): number {
  try {
    const value = Number.parseFloat(localStorage.getItem(VOLUME_KEY) ?? "");
    return Number.isFinite(value) ? clamp(value, 0, 1) : DEFAULT_VOLUME;
  } catch {
    return DEFAULT_VOLUME;
  }
}

const EMPTY_DECK: DeckState = {
  trackId: null,
  status: "idle",
  error: false,
  playing: false,
  grabbed: false,
  position: 0,
  length: 0,
  eq: [0.5, 0.5, 0.5],
  filter: 0,
  fader: 0.8,
  pitch: 0,
  range: 0.06,
  grid: null,
};

/** What a deck needs from the mixer around it. */
interface Mixer {
  context(): AudioContext | null;
  /** True once the sound was turned on: only then may a deck start downloading. */
  hasContext(): boolean;
  /** This deck's level from the crossfader. */
  crossGain(index: DeckIndex): number;
  soundUp(): boolean;
  soundOn(): boolean;
  bus(): GainNode | null;
  update(index: DeckIndex, patch: Partial<DeckState>): void;
  state(index: DeckIndex): DeckState;
  stopPreview(): void;
  /** A track went on this deck. */
  loaded(index: DeckIndex): void;
}

/** One deck: its record, its audio and its channel on the mixer. */
export class DeckPlayer {
  private track: Track | null = null;
  private loaded: Loaded | null = null;
  private pending: { id: string; promise: Promise<void> } | null = null;
  private source: { node: AudioBufferSourceNode; gain: GainNode } | null = null;
  private chain: Chain | null = null;
  private direction = 0;
  private motion: Motion = {
    angle: 0,
    velocity: 0,
    hand: 0,
    lastMove: 0,
    lastAngle: 0,
    nudge: 0,
    nudgeUntil: 0,
    grabbed: false,
  };
  private frame = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private last = 0;
  private platter: SVGGElement | null = null;

  constructor(
    readonly index: DeckIndex,
    private readonly api: Api,
    private readonly mixer: Mixer,
  ) {}

  private get state(): DeckState {
    return this.mixer.state(this.index);
  }

  private set(patch: Partial<DeckState>) {
    this.mixer.update(this.index, patch);
  }

  /** Puts a track on the deck. `byHand` is a click, which also turns the sound on. */
  load = (track: Track | null, byHand = false) => {
    // Picking another track while one plays goes on playing, with the new one.
    const keepPlaying = byHand && this.state.playing;
    if (byHand) this.mixer.soundUp();
    if (track?.id === this.track?.id) {
      if (byHand) void this.prepare();
      return;
    }
    this.stopSource();
    this.track = track;
    this.loaded = null;
    Object.assign(this.motion, { angle: 0, velocity: 0, hand: 0, grabbed: false });
    this.paint();
    this.set({
      trackId: track?.id ?? null,
      status: "idle",
      error: false,
      playing: false,
      grabbed: false,
      position: 0,
      length: track?.duration ?? 0,
      grid: null,
    });
    if (track) this.mixer.loaded(this.index);
    if (this.mixer.hasContext()) void this.prepare();
    if (keepPlaying && track) {
      this.set({ playing: true });
      this.run();
    }
  };

  /** The sound came on: get the track ready. */
  wake() {
    if (this.track) void this.prepare();
  }

  /** Fetches and decodes the track on the deck, once. */
  private prepare(): Promise<void> {
    const track = this.track;
    const ctx = this.mixer.context();
    if (!track || !ctx || this.loaded?.id === track.id) return Promise.resolve();
    if (this.pending?.id === track.id) return this.pending.promise;
    this.set({ status: "loading" });
    const promise = this.decode(track, ctx).then(
      (loaded) => {
        if (this.track?.id !== track.id) return;
        this.loaded = loaded;
        this.set({ status: "ready", length: loaded.buffer.duration });
        // After the sound is ready, so finding the beat never holds the deck back.
        setTimeout(() => this.findBeat(loaded, track), 0);
      },
      () => {
        if (this.track?.id !== track.id) return;
        this.set({ status: "error", error: true, playing: false });
      },
    );
    this.pending = { id: track.id, promise };
    void promise.finally(() => {
      if (this.pending?.promise === promise) this.pending = null;
    });
    return promise;
  }

  private async decode(track: Track, ctx: AudioContext): Promise<Loaded> {
    if (this.api.file) {
      const data = await (await this.api.file(track)).arrayBuffer();
      return { id: track.id, buffer: await ctx.decodeAudioData(data), loop: false };
    }
    const url = this.api.audioUrl(track);
    if (!url) {
      return {
        id: track.id,
        buffer: await renderLoop(track.key, track.bpm, ctx.sampleRate),
        loop: true,
      };
    }
    const response = await fetch(url);
    if (!response.ok) throw new Error(`audio ${response.status}`);
    const buffer = await ctx.decodeAudioData(await response.arrayBuffer());
    return { id: track.id, buffer, loop: false };
  }

  private findBeat(loaded: Loaded, track: Track) {
    if (this.loaded !== loaded || !track.bpm) return;
    const { buffer } = loaded;
    const channels = Array.from({ length: Math.min(2, buffer.numberOfChannels) }, (_, i) =>
      buffer.getChannelData(i),
    );
    this.set({ grid: findGrid(channels, buffer.sampleRate, track.bpm) });
  }

  /** Seconds into the track, from the record itself: finer than the state's position. */
  private seconds(): number {
    const seconds = (this.motion.angle / (2 * Math.PI)) * TURN;
    const length = this.state.length;
    return this.loaded?.loop && length > 0 ? ((seconds % length) + length) % length : seconds;
  }

  /** The beat under the needle right now; whole numbers fall on the grid. Null without one. */
  beat(): number | null {
    const grid = this.state.grid;
    return grid ? beatAt(grid, this.seconds()) : null;
  }

  /** Brings the beat a little forward (1) or back (-1), as a touch on the jog's side. */
  nudgeBeat = (direction: 1 | -1) => {
    if (!this.track) return;
    if (!this.state.playing) {
      this.motion.angle = Math.max(0, this.motion.angle + direction * NUDGE_TURN);
      this.paint();
      this.run();
      return;
    }
    // About 20 ms over a quarter of a second, a touch the ear hardly notices.
    this.motion.nudge = NOMINAL * (1 + this.state.pitch) * (1 + direction * 0.08);
    this.motion.nudgeUntil = performance.now() + 250;
    this.run();
  };

  togglePlay = () => {
    if (!this.track || this.state.status === "error") return;
    this.mixer.soundUp();
    void this.prepare();
    const { length, position } = this.state;
    if (!this.state.playing && !this.loaded?.loop && length > 0 && position >= length - 0.05) {
      this.cue();
    }
    this.set({ playing: !this.state.playing });
    this.run();
  };

  cue = () => {
    Object.assign(this.motion, { angle: 0, velocity: 0 });
    this.stopSource();
    this.paint();
    this.set({ playing: false, position: 0 });
  };

  attachPlatter = (element: SVGGElement | null) => {
    this.platter = element;
    this.paint();
  };

  // ---- The channel: equalizer, filter and fader ----

  /** Builds this deck's channel strip the first time it has sound to carry. */
  private channel(): Chain | null {
    if (this.chain) return this.chain;
    const ctx = this.mixer.context();
    const bus = this.mixer.bus();
    if (!ctx || !bus) return null;
    const input = ctx.createGain();
    const band = (type: BiquadFilterType, frequency: number) => {
      const node = ctx.createBiquadFilter();
      node.type = type;
      node.frequency.value = frequency;
      return node;
    };
    const bands: Chain["bands"] = [
      band("lowshelf", 250),
      band("peaking", 1000),
      band("highshelf", 4000),
    ];
    const lowpass = band("lowpass", 20000);
    const highpass = band("highpass", 20);
    const fader = ctx.createGain();
    const cross = ctx.createGain();
    input
      .connect(bands[0])
      .connect(bands[1])
      .connect(bands[2])
      .connect(lowpass)
      .connect(highpass)
      .connect(fader)
      .connect(cross)
      .connect(bus);
    this.chain = { input, bands, lowpass, highpass, fader, cross };
    this.applyChannel();
    return this.chain;
  }

  /** Sets every node of the channel from the state, gliding so the knobs never click. */
  applyChannel() {
    const chain = this.chain;
    const ctx = this.mixer.context();
    if (!chain || !ctx) return;
    const now = ctx.currentTime;
    const { eq, filter, fader } = this.state;
    eq.forEach((value, band) =>
      chain.bands[band]!.gain.setTargetAtTime(bandGain(value), now, 0.02),
    );
    const cutoffs = filterCutoffs(filter);
    chain.lowpass.frequency.setTargetAtTime(cutoffs.lowpass, now, 0.02);
    chain.highpass.frequency.setTargetAtTime(cutoffs.highpass, now, 0.02);
    chain.fader.gain.setTargetAtTime(fader, now, 0.02);
    chain.cross.gain.setTargetAtTime(this.mixer.crossGain(this.index), now, 0.02);
  }

  setBand = (band: Band, value: number) => {
    const eq = [...this.state.eq] as DeckState["eq"];
    eq[band] = clamp(value, 0, 1);
    this.set({ eq });
    this.applyChannel();
  };

  setFilter = (value: number) => {
    // Near the middle snaps to the middle, so the filter really lets go.
    this.set({ filter: Math.abs(value) < 0.04 ? 0 : clamp(value, -1, 1) });
    this.applyChannel();
  };

  setFader = (value: number) => {
    this.set({ fader: clamp(value, 0, 1) });
    this.applyChannel();
  };

  // ---- Tempo ----

  /** The track's tempo as it plays now, with the pitch; null while unknown. */
  tempo(): number | null {
    const bpm = this.state.grid?.bpm ?? this.track?.bpm;
    return bpm ? bpm * (1 + this.state.pitch) : null;
  }

  setPitch = (pitch: number) => {
    const { range } = this.state;
    this.set({ pitch: clamp(pitch, -range, range) });
  };

  /** The tempo fader, from -1 (top, slowest) to 1 (bottom, fastest), as on a CDJ. */
  setTempoFader = (position: number) => {
    this.setPitch(clamp(position, -1, 1) * this.state.range);
  };

  /** The next range; a pitch past the new one is brought within it. */
  cycleRange = () => {
    const range = nextRange(this.state.range);
    this.set({ range, pitch: clamp(this.state.pitch, -range, range) });
  };

  /** Plays at `target` BPM, or as near as the range allows. False when a tempo is unknown. */
  syncTo(target: number | null): boolean {
    const bpm = this.state.grid?.bpm ?? this.track?.bpm;
    if (!bpm || !target) return false;
    this.set({ pitch: syncPitch(bpm, target, this.state.range) });
    return true;
  }

  // ---- A controller's jog wheel ----

  /** A hand on top of the wheel holds the record, as a hand on the screen does. */
  touch = (on: boolean) => {
    if (!this.track) return;
    if (!on) return this.release();
    void this.prepare();
    Object.assign(this.motion, { grabbed: true, hand: 0, lastMove: performance.now() });
    this.set({ grabbed: true });
    this.run();
  };

  /** The wheel turned under the hand: the record turns with it, backwards too. */
  scratch = (ticks: number) => {
    const m = this.motion;
    if (!m.grabbed) return this.bend(ticks);
    const now = performance.now();
    const delta = (ticks / JOG_TICKS) * 2 * Math.PI;
    const dt = Math.max(0.004, (now - m.lastMove) / 1000);
    m.angle += delta;
    m.hand = approach(m.hand, delta / dt, dt, 0.018);
    m.lastMove = now;
  };

  /** The wheel's side turned: a playing record is hurried or held back a moment. */
  bend = (ticks: number) => {
    if (!this.track) return;
    const own = NOMINAL * (1 + this.state.pitch);
    this.motion.nudge = this.state.playing
      ? own * (1 + clamp(ticks * 0.04, -0.6, 0.6))
      : (ticks / JOG_TICKS) * 2 * Math.PI * 25;
    this.motion.nudgeUntil = performance.now() + 60;
    this.run();
  };

  // ---- The record under the hand ----

  private angleAt(event: PointerEvent | ReactPointerEvent, element: Element): number {
    const box = element.getBoundingClientRect();
    return Math.atan2(
      event.clientY - (box.top + box.height / 2),
      event.clientX - (box.left + box.width / 2),
    );
  }

  grab = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (!this.track) return;
    this.mixer.soundUp();
    void this.prepare();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    Object.assign(this.motion, {
      grabbed: true,
      hand: 0,
      lastAngle: this.angleAt(event, event.currentTarget),
      lastMove: performance.now(),
    });
    this.set({ grabbed: true });
    this.run();
  };

  drag = (event: ReactPointerEvent<SVGSVGElement>) => {
    const m = this.motion;
    if (!m.grabbed) return;
    const now = performance.now();
    const angle = this.angleAt(event, event.currentTarget);
    let delta = (angle - m.lastAngle) % (Math.PI * 2);
    if (delta > Math.PI) delta -= Math.PI * 2;
    if (delta < -Math.PI) delta += Math.PI * 2;
    const dt = Math.max(0.004, (now - m.lastMove) / 1000);
    m.angle += delta;
    m.hand = approach(m.hand, delta / dt, dt, 0.018);
    m.lastAngle = angle;
    m.lastMove = now;
  };

  release = () => {
    this.motion.grabbed = false;
    this.set({ grabbed: false });
  };

  /** Arrows nudge the record, space or Enter play and pause, Home goes back to the start. */
  key = (event: ReactKeyboardEvent) => {
    const nudge = (direction: number) => {
      this.motion.nudge = direction * NOMINAL * 2.5;
      this.motion.nudgeUntil = performance.now() + 140;
      this.run();
    };
    if (event.key === "ArrowRight" || event.key === "ArrowUp") nudge(1);
    else if (event.key === "ArrowLeft" || event.key === "ArrowDown") nudge(-1);
    else if (event.key === " " || event.key === "Enter") this.togglePlay();
    else if (event.key === "Home") this.cue();
    else return;
    event.preventDefault();
  };

  private run() {
    if (this.frame || this.timer !== undefined) return;
    this.last = performance.now();
    this.schedule();
  }

  private schedule() {
    if (tabHidden()) {
      this.timer = setTimeout(() => this.tick(performance.now()), HIDDEN_TICK_MS);
    } else if (typeof requestAnimationFrame !== "undefined") {
      this.frame = requestAnimationFrame(this.tick);
    }
  }

  private cancel() {
    if (this.frame) cancelAnimationFrame(this.frame);
    clearTimeout(this.timer);
    this.frame = 0;
    this.timer = undefined;
  }

  /** The tab was hidden or shown: a waiting frame may never come, so wait the other way. */
  retime() {
    if (!this.frame && this.timer === undefined) return;
    this.cancel();
    this.schedule();
  }

  private tick = (now: number) => {
    this.frame = 0;
    this.timer = undefined;
    // Frames come steadily, so a long gap is a hiccup; a hidden tab's timer is just slow.
    const cap = tabHidden() ? 1 : 0.05;
    const dt = Math.min(cap, Math.max(0, (now - this.last) / 1000));
    this.last = now;
    const m = this.motion;
    const playing = this.state.playing;
    if (m.grabbed) {
      if (now - m.lastMove > 35) m.hand = approach(m.hand, 0, dt, 0.025);
      m.velocity = m.hand;
    } else if (now < m.nudgeUntil) {
      m.velocity = m.nudge;
      m.angle += m.velocity * dt;
    } else {
      // The record waits for the audio, so the sound starts from the top and not seconds in.
      const spinning = playing && this.loaded !== null;
      const speed = NOMINAL * (1 + this.state.pitch);
      // Paused, the record brakes like a turntable: about half a second that is heard.
      m.velocity = approach(m.velocity, spinning ? speed : 0, dt, spinning ? 0.12 : BRAKE);
      if (Math.abs(m.velocity) < 0.001) m.velocity = 0;
      m.angle += m.velocity * dt;
    }

    const length = this.state.length;
    let seconds = (m.angle / (2 * Math.PI)) * TURN;
    if (this.loaded?.loop && length > 0) {
      seconds = ((seconds % length) + length) % length;
    } else if (seconds < 0) {
      seconds = 0;
      m.angle = 0;
      if (!m.grabbed) m.velocity = 0;
    } else if (length > 0 && seconds >= length) {
      seconds = length;
      m.angle = (length / TURN) * 2 * Math.PI;
      m.velocity = 0;
      if (playing) this.set({ playing: false });
    }

    this.audio(m.velocity / NOMINAL, seconds);
    this.paint();
    if (Math.abs(seconds - this.state.position) > 0.09 || seconds === 0 || seconds === length) {
      this.set({ position: seconds });
    }
    const moving =
      this.state.playing || m.grabbed || now < m.nudgeUntil || Math.abs(m.velocity) > 0.001;
    if (moving) this.run();
    else this.stopSource();
  };

  private paint() {
    const degrees = Math.round(((this.motion.angle * 180) / Math.PI) * 10) / 10;
    this.platter?.setAttribute("transform", `rotate(${degrees} 170 170)`);
  }

  private audio(rate: number, seconds: number) {
    const ctx = this.mixer.context();
    const loaded = this.loaded;
    const chain = this.channel();
    if (!this.mixer.soundOn() || !ctx || ctx.state !== "running" || !loaded || !chain) {
      this.stopSource();
      return;
    }
    const direction = Math.abs(rate) < 0.03 ? 0 : Math.sign(rate);
    if (direction !== this.direction) {
      this.stopSource();
      if (direction !== 0) {
        const node = ctx.createBufferSource();
        const gain = ctx.createGain();
        let offset = seconds;
        if (direction > 0) {
          node.buffer = loaded.buffer;
        } else if (loaded.loop) {
          loaded.reversed ??= reverse(loaded.buffer, 0, loaded.buffer.duration);
          node.buffer = loaded.reversed;
          offset = loaded.buffer.duration - seconds;
        } else {
          node.buffer = reverse(loaded.buffer, seconds - REVERSE_SECONDS, seconds);
          offset = 0;
        }
        node.loop = loaded.loop;
        const now = ctx.currentTime;
        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.exponentialRampToValueAtTime(0.9, now + 0.01);
        node.connect(gain).connect(chain.input);
        node.start(now, clamp(offset, 0, Math.max(0, node.buffer.duration - 0.001)));
        this.source = { node, gain };
      }
      this.direction = direction;
    }
    this.source?.node.playbackRate.setTargetAtTime(
      clamp(Math.abs(rate), 0.05, 4),
      ctx.currentTime,
      0.01,
    );
  }

  stopSource() {
    if (this.source) {
      const { node, gain } = this.source;
      const now = gain.context.currentTime;
      gain.gain.setTargetAtTime(0.0001, now, 0.006);
      node.stop(now + 0.05);
    }
    this.source = null;
    this.direction = 0;
  }

  /** Stops the record and forgets the audio, which belonged to the closed context. */
  dispose() {
    this.stopSource();
    this.cancel();
    this.loaded = null;
    this.pending = null;
    this.chain = null;
  }
}

/**
 * The two decks, the mixer between them and the previews. It lives outside React so the
 * clocks, which move ten times a second, only redraw what shows them.
 */
export class Player {
  private current: PlayerState = {
    soundOn: false,
    noSound: false,
    volume: savedVolume(),
    crossfader: 0.5,
    decks: [EMPTY_DECK, EMPTY_DECK],
    previewId: null,
    reference: 0,
    audible: false,
  };
  private readonly listeners = new Set<() => void>();
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private deckBus: GainNode | null = null;
  private preview: Preview | null = null;
  private hoverTimer: ReturnType<typeof setTimeout> | undefined;
  readonly decks: [DeckPlayer, DeckPlayer];

  constructor(private readonly api: Api) {
    const mixer: Mixer = {
      context: () => this.context(),
      hasContext: () => this.ctx !== null,
      crossGain: (index) =>
        crossfadeGains(this.current.crossfader, this.current.decks[1].trackId !== null)[index],
      soundUp: () => this.soundUp(),
      soundOn: () => this.current.soundOn,
      bus: () => this.deckBus,
      update: (index, patch) => this.updateDeck(index, patch),
      state: (index) => this.current.decks[index],
      stopPreview: () => this.stopPreview(),
      loaded: (index) => this.current.reference !== index && this.set({ reference: index }),
    };
    this.decks = [new DeckPlayer(0, api, mixer), new DeckPlayer(1, api, mixer)];
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", () => {
        for (const deck of this.decks) deck.retime();
      });
    }
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  getState = () => this.current;

  private set(patch: Partial<PlayerState>) {
    const next = { ...this.current, ...patch };
    const changed = (Object.keys(patch) as (keyof PlayerState)[]).some(
      (key) => next[key] !== this.current[key],
    );
    if (!changed) return;
    this.current = next;
    for (const listener of this.listeners) listener();
  }

  private updateDeck(index: DeckIndex, patch: Partial<DeckState>) {
    const deck = this.current.decks[index];
    const changed = (Object.keys(patch) as (keyof DeckState)[]).some(
      (key) => patch[key] !== deck[key],
    );
    if (!changed) return;
    const decks = [...this.current.decks] as PlayerState["decks"];
    decks[index] = { ...deck, ...patch };
    this.set({ decks });
    if ("trackId" in patch) this.applyCrossfader();
  }

  // ---- Sound ----

  private context(): AudioContext | null {
    if (!this.ctx) {
      const Context =
        typeof window === "undefined"
          ? undefined
          : (window.AudioContext ??
            (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext);
      if (!Context) return null;
      this.ctx = new Context();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.current.volume;
      this.master.connect(this.ctx.destination);
      this.deckBus = this.ctx.createGain();
      this.deckBus.connect(this.master);
    }
    if (this.ctx.state === "suspended") void this.ctx.resume();
    return this.ctx;
  }

  /** Called from a click: browsers only allow sound after the person did something. */
  private soundUp(): boolean {
    if (!this.context()) {
      this.set({ noSound: true });
      return false;
    }
    if (!this.current.soundOn) {
      this.set({ soundOn: true });
      for (const deck of this.decks) deck.wake();
    }
    return true;
  }

  /** For a click that may come before any sound, such as connecting a controller. */
  ensureSound = () => this.soundUp();

  /** The deck follows the other deck's tempo. False when either tempo is unknown. */
  sync = (index: DeckIndex): boolean => {
    const other = this.decks[index === 0 ? 1 : 0];
    if (!this.current.decks[index === 0 ? 1 : 0].trackId) return false;
    return this.decks[index].syncTo(other.tempo());
  };

  setVolume = (volume: number) => {
    const value = clamp(volume, 0, 1);
    this.set({ volume: value });
    if (this.ctx && this.master)
      this.master.gain.setTargetAtTime(value, this.ctx.currentTime, 0.02);
    if (this.preview?.audio) this.preview.audio.volume = value * PREVIEW_LEVEL;
    try {
      localStorage.setItem(VOLUME_KEY, String(value));
    } catch {
      // Private mode: the volume lasts until the page is closed.
    }
  };

  setCrossfader = (position: number) => {
    this.set({ crossfader: clamp(position, 0, 1) });
    this.applyCrossfader();
  };

  private applyCrossfader() {
    for (const deck of this.decks) deck.applyChannel();
  }

  toggleSound = () => {
    if (this.current.soundOn) {
      this.stopPreview();
      for (const deck of this.decks) deck.stopSource();
      this.set({ soundOn: false });
      return;
    }
    this.soundUp();
  };

  // ---- Previews ----

  /** The mouse rests on a track: after a moment, play a bit of it over the decks. */
  hover = (track: Track) => {
    if (this.current.previewId === track.id) return;
    clearTimeout(this.hoverTimer);
    this.stopPreviewSound();
    this.set({ previewId: track.id, audible: false });
    this.hoverTimer = setTimeout(() => this.startPreview(track), HOVER_MS);
  };

  leave = (track: Track) => {
    if (this.current.previewId !== track.id) return;
    this.stopPreview();
  };

  private startPreview(track: Track) {
    this.stopPreviewSound();
    const ctx = this.ctx;
    if (!this.current.soundOn || !ctx || this.current.previewId !== track.id) return;
    const preview: Preview = { id: track.id };
    this.preview = preview;
    const isCurrent = () => this.preview === preview && this.current.previewId === track.id;
    const start = () => {
      if (!isCurrent()) return;
      this.deckBus?.gain.setTargetAtTime(DUCKED, ctx.currentTime, 0.05);
      preview.timer = setTimeout(() => isCurrent() && this.stopPreview(), PREVIEW_MS);
      this.set({ audible: true });
    };

    const play = (url: string) => {
      const audio = new Audio();
      audio.preload = "auto";
      audio.volume = this.current.volume * PREVIEW_LEVEL;
      audio.addEventListener("loadedmetadata", () => {
        if (Number.isFinite(audio.duration)) audio.currentTime = audio.duration * PREVIEW_AT;
        audio.play().then(start, () => undefined);
      });
      audio.src = url;
      preview.audio = audio;
    };
    if (this.api.file) {
      // The website reads the file itself and lends it to the player for the preview.
      this.api.file(track).then(
        (blob) => {
          if (!isCurrent()) return;
          preview.objectUrl = URL.createObjectURL(blob);
          play(preview.objectUrl);
        },
        () => undefined,
      );
      return;
    }
    const url = this.api.audioUrl(track);
    if (url) {
      play(url);
      return;
    }
    void renderLoop(track.key, track.bpm, ctx.sampleRate).then((buffer) => {
      if (!isCurrent()) return;
      const source = ctx.createBufferSource();
      const gain = ctx.createGain();
      const now = ctx.currentTime;
      source.buffer = buffer;
      source.loop = true;
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(PREVIEW_LEVEL, now + 0.08);
      source.connect(gain).connect(this.master!);
      source.start(now);
      Object.assign(preview, { source, gain });
      start();
    });
  }

  private stopPreviewSound() {
    const preview = this.preview;
    this.preview = null;
    if (!preview) return;
    clearTimeout(preview.timer);
    if (preview.audio) {
      preview.audio.pause();
      preview.audio.removeAttribute("src");
      preview.audio.load();
    }
    if (preview.objectUrl) URL.revokeObjectURL(preview.objectUrl);
    if (preview.source && preview.gain && this.ctx) {
      const now = this.ctx.currentTime;
      preview.gain.gain.setTargetAtTime(0.0001, now, 0.04);
      preview.source.stop(now + 0.25);
    }
    if (this.ctx) this.deckBus?.gain.setTargetAtTime(1, this.ctx.currentTime, 0.08);
  }

  stopPreview = () => {
    clearTimeout(this.hoverTimer);
    this.stopPreviewSound();
    this.set({ previewId: null, audible: false });
  };

  /** Stops everything and lets go of the audio device. It can start again afterwards. */
  dispose = () => {
    this.stopPreview();
    for (const deck of this.decks) deck.dispose();
    void this.ctx?.close().catch(() => undefined);
    this.ctx = null;
    this.master = null;
    this.deckBus = null;
    const decks = this.current.decks.map((deck) => ({
      ...deck,
      playing: false,
      status: "idle" as const,
    })) as PlayerState["decks"];
    this.set({ soundOn: false, decks });
  };
}

/** Reads one value from the player and redraws only when that value changes. */
export function usePlayer<T>(player: Player, select: (state: PlayerState) => T): T {
  return useSyncExternalStore(player.subscribe, () => select(player.getState()));
}
