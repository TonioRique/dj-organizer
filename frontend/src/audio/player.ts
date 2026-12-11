import {
  useSyncExternalStore,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import type { Api, Track } from "../lib/types";
import { renderLoop } from "./synth";

/** Seconds of audio in one turn of the record, at 33⅓ rpm. */
const TURN = 1.8;
const NOMINAL = (2 * Math.PI) / TURN;
const PREVIEW_MS = 7000;
/** Passing the mouse over the wheel should not start a dozen downloads. */
const HOVER_MS = 150;
/** Scratching back plays a reversed copy of this much audio before the hand. */
const REVERSE_SECONDS = 30;
/** Where a preview of a real track starts: past most intros. */
const PREVIEW_AT = 0.35;

export type PlayerState = {
  soundOn: boolean;
  deckId: string | null;
  status: "idle" | "loading" | "ready" | "error";
  error: "format" | "nosound" | null;
  playing: boolean;
  grabbed: boolean;
  /** Seconds into the track. */
  position: number;
  /** Seconds; 0 while unknown. */
  length: number;
  /** 0 to 1, for the deck and the previews alike. Kept in this browser. */
  volume: number;
  previewId: string | null;
  /** True while the preview is actually making sound. */
  audible: boolean;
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
};

function approach(current: number, target: number, dt: number, tau: number): number {
  return target + (current - target) * Math.exp(-dt / tau);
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

const VOLUME_KEY = "dj-organizer:volume";
/** Quieter than full scale: tracks are mastered loud, and this plays next to other apps. */
const DEFAULT_VOLUME = 0.5;

function savedVolume(): number {
  try {
    const value = Number.parseFloat(localStorage.getItem(VOLUME_KEY) ?? "");
    return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : DEFAULT_VOLUME;
  } catch {
    return DEFAULT_VOLUME;
  }
}

const INITIAL: Omit<PlayerState, "volume"> = {
  soundOn: false,
  deckId: null,
  status: "idle",
  error: null,
  playing: false,
  grabbed: false,
  position: 0,
  length: 0,
  previewId: null,
  audible: false,
};

/**
 * The deck and the previews. It lives outside React so the clock, which moves ten times a
 * second, only redraws what shows it.
 */
export class Player {
  private state: PlayerState = { ...INITIAL, volume: savedVolume() };
  private readonly listeners = new Set<() => void>();
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private deckBus: GainNode | null = null;
  private track: Track | null = null;
  private loaded: Loaded | null = null;
  private pending: { id: string; promise: Promise<void> } | null = null;
  private source: { node: AudioBufferSourceNode; gain: GainNode } | null = null;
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
  private last = 0;
  private platter: SVGGElement | null = null;
  private preview: Preview | null = null;
  private hoverTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly api: Api) {}

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  getState = () => this.state;

  private set(patch: Partial<PlayerState>) {
    const next = { ...this.state, ...patch };
    const changed = (Object.keys(patch) as (keyof PlayerState)[]).some(
      (key) => next[key] !== this.state[key],
    );
    if (!changed) return;
    this.state = next;
    for (const listener of this.listeners) listener();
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
      this.master.gain.value = this.state.volume;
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
      this.set({ error: "nosound" });
      return false;
    }
    this.set({ soundOn: true });
    return true;
  }

  setVolume = (volume: number) => {
    const value = Math.min(1, Math.max(0, volume));
    this.set({ volume: value });
    if (this.ctx && this.master)
      this.master.gain.setTargetAtTime(value, this.ctx.currentTime, 0.02);
    if (this.preview?.audio) this.preview.audio.volume = value;
    try {
      localStorage.setItem(VOLUME_KEY, String(value));
    } catch {
      // Private mode: the volume lasts until the page is closed.
    }
  };

  toggleSound = () => {
    if (this.state.soundOn) {
      this.stopPreview();
      this.stopSource();
      this.set({ soundOn: false });
      return;
    }
    if (this.soundUp()) void this.prepare();
  };

  // ---- The deck ----

  /** Puts a track on the deck. `byHand` is a click, which also turns the sound on. */
  load = (track: Track | null, byHand = false) => {
    // Picking another track while one plays goes on playing, with the new one.
    const keepPlaying = byHand && this.state.playing;
    if (byHand) this.soundUp();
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
      deckId: track?.id ?? null,
      status: "idle",
      error: null,
      playing: false,
      grabbed: false,
      position: 0,
      length: track?.duration ?? 0,
    });
    if (this.ctx) void this.prepare();
    if (keepPlaying && track) {
      this.set({ playing: true });
      this.run();
    }
  };

  /** Fetches and decodes the track on the deck, once. */
  private prepare(): Promise<void> {
    const track = this.track;
    const ctx = this.ctx;
    if (!track || !ctx || this.loaded?.id === track.id) return Promise.resolve();
    if (this.pending?.id === track.id) return this.pending.promise;
    this.set({ status: "loading" });
    const promise = this.decode(track, ctx).then(
      (loaded) => {
        if (this.track?.id !== track.id) return;
        this.loaded = loaded;
        this.set({ status: "ready", length: loaded.buffer.duration });
      },
      () => {
        if (this.track?.id !== track.id) return;
        this.set({ status: "error", error: "format", playing: false });
      },
    );
    this.pending = { id: track.id, promise };
    void promise.finally(() => {
      if (this.pending?.promise === promise) this.pending = null;
    });
    return promise;
  }

  private async decode(track: Track, ctx: AudioContext): Promise<Loaded> {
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

  togglePlay = () => {
    if (!this.track || this.state.status === "error") return;
    this.soundUp();
    void this.prepare();
    const { length, position } = this.state;
    if (!this.state.playing && !this.loaded?.loop && length > 0 && position >= length - 0.05) {
      this.cue();
    }
    if (!this.state.playing) this.stopPreview();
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

  private angleAt(event: PointerEvent | ReactPointerEvent, element: Element): number {
    const box = element.getBoundingClientRect();
    return Math.atan2(
      event.clientY - (box.top + box.height / 2),
      event.clientX - (box.left + box.width / 2),
    );
  }

  grab = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (!this.track) return;
    this.soundUp();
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
    if (this.frame || typeof requestAnimationFrame === "undefined") return;
    this.last = performance.now();
    this.frame = requestAnimationFrame(this.tick);
  }

  private tick = (now: number) => {
    this.frame = 0;
    const dt = Math.min(0.05, Math.max(0, (now - this.last) / 1000));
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
      m.velocity = approach(m.velocity, spinning ? NOMINAL : 0, dt, spinning ? 0.12 : 0.3);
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

    this.deckAudio(m.velocity / NOMINAL, seconds);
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

  private deckAudio(rate: number, seconds: number) {
    const ctx = this.ctx;
    const loaded = this.loaded;
    if (!this.state.soundOn || !ctx || ctx.state !== "running" || !loaded) {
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
        node.connect(gain).connect(this.deckBus!);
        node.start(now, Math.min(Math.max(0, offset), Math.max(0, node.buffer.duration - 0.001)));
        this.source = { node, gain };
      }
      this.direction = direction;
    }
    this.source?.node.playbackRate.setTargetAtTime(
      Math.min(4, Math.max(0.05, Math.abs(rate))),
      ctx.currentTime,
      0.01,
    );
  }

  private stopSource() {
    if (this.source && this.ctx) {
      const { node, gain } = this.source;
      const now = this.ctx.currentTime;
      gain.gain.setTargetAtTime(0.0001, now, 0.006);
      node.stop(now + 0.05);
    }
    this.source = null;
    this.direction = 0;
  }

  // ---- Previews ----

  /**
   * The mouse is over a track: after a moment, play a bit of it. Not while the deck plays:
   * then only a click does something, and it puts the track on the deck.
   */
  hover = (track: Track) => {
    if (this.state.playing) return;
    clearTimeout(this.hoverTimer);
    this.set({ previewId: track.id, audible: false });
    this.hoverTimer = setTimeout(() => this.startPreview(track), HOVER_MS);
  };

  leave = (track: Track) => {
    if (this.state.previewId !== track.id) return;
    this.stopPreview();
  };

  private startPreview(track: Track) {
    this.stopPreviewSound();
    const ctx = this.ctx;
    if (!this.state.soundOn || !ctx || this.state.previewId !== track.id) return;
    const preview: Preview = { id: track.id };
    this.preview = preview;
    const isCurrent = () => this.preview === preview && this.state.previewId === track.id;
    const start = () => {
      if (!isCurrent()) return;
      this.deckBus?.gain.setTargetAtTime(0.2, ctx.currentTime, 0.05);
      preview.timer = setTimeout(() => isCurrent() && this.stopPreview(), PREVIEW_MS);
      this.set({ audible: true });
    };

    const url = this.api.audioUrl(track);
    if (url) {
      const audio = new Audio();
      audio.preload = "auto";
      audio.volume = this.state.volume;
      audio.addEventListener("loadedmetadata", () => {
        if (Number.isFinite(audio.duration)) audio.currentTime = audio.duration * PREVIEW_AT;
        audio.play().then(start, () => undefined);
      });
      audio.src = url;
      preview.audio = audio;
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
      gain.gain.exponentialRampToValueAtTime(0.8, now + 0.08);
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
    this.stopSource();
    if (this.frame) cancelAnimationFrame(this.frame);
    this.frame = 0;
    void this.ctx?.close().catch(() => undefined);
    this.ctx = null;
    this.loaded = null;
    this.pending = null;
    this.set({ soundOn: false, playing: false, status: "idle" });
  };
}

/** Reads one value from the player and redraws only when that value changes. */
export function usePlayer<T>(player: Player, select: (state: PlayerState) => T): T {
  return useSyncExternalStore(player.subscribe, () => select(player.getState()));
}
