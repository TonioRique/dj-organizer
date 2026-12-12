import { useSyncExternalStore } from "react";
import type { DeckIndex, Player, PlayerState } from "../audio/player";
import { deckLights, Flx4Decoder, type Action } from "./flx4";

export type ControllerState = {
  status: "off" | "unsupported" | "denied" | "none" | "on";
  /** The controller's name, as the system gives it, once one is found. */
  name: string | null;
};

/** What the controller does in the library: the BROWSE knob and the LOAD buttons. */
export type LibraryHands = {
  browse: (steps: number) => void;
  load: (deck: DeckIndex) => void;
};

/** A controller is found by its name; any other MIDI device is left alone. */
const NAMES = /DDJ|FLX/i;
/** The tempo fader takes over once it comes this close to the deck's tempo. */
const TAKEOVER = 0.03;
const BLINK_MS = 500;

/**
 * Plays the decks from a DDJ-FLX4 over Web MIDI, and lights its PLAY and CUE buttons as
 * the decks play. Works in Chrome and Edge, once the person allowed MIDI.
 */
export class Controller {
  private state: ControllerState = { status: "off", name: null };
  private readonly listeners = new Set<() => void>();
  private readonly decoder = new Flx4Decoder();
  private access: MIDIAccess | null = null;
  private output: MIDIOutput | null = null;
  /** Where each tempo fader was last, to see it pass the deck's tempo. */
  private readonly lastTempo: [number | null, number | null] = [null, null];
  private lights = "";
  private blinkOn = true;
  private blink: ReturnType<typeof setInterval> | undefined;
  private unsubscribe: (() => void) | null = null;
  private hands: LibraryHands | null = null;

  constructor(private readonly player: Player) {}

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  getState = () => this.state;

  /** The library's side, which changes with what the library shows. */
  setHands(hands: LibraryHands | null) {
    this.hands = hands;
  }

  private set(next: ControllerState) {
    this.state = next;
    for (const listener of this.listeners) listener();
  }

  /** Called from a click, which also lets the sound start. */
  connect = async () => {
    this.player.ensureSound();
    if (typeof navigator === "undefined" || !navigator.requestMIDIAccess) {
      return this.set({ status: "unsupported", name: null });
    }
    try {
      this.access ??= await navigator.requestMIDIAccess();
    } catch {
      return this.set({ status: "denied", name: null });
    }
    this.access.onstatechange = () => this.attach();
    this.attach();
  };

  /** Listens to the controller, again whenever a device comes or goes. */
  private attach() {
    const access = this.access;
    if (!access) return;
    const inputs = [...access.inputs.values()].filter(
      (port) => port.state === "connected" && NAMES.test(port.name ?? ""),
    );
    const outputs = [...access.outputs.values()].filter(
      (port) => port.state === "connected" && NAMES.test(port.name ?? ""),
    );
    for (const port of access.inputs.values()) port.onmidimessage = null;
    for (const port of inputs) port.onmidimessage = (event) => this.receive(event.data);
    this.output = outputs[0] ?? null;
    this.lights = "";
    if (inputs.length === 0) {
      this.stopLights();
      return this.set({ status: "none", name: null });
    }
    this.startLights();
    this.set({ status: "on", name: inputs[0]!.name ?? "MIDI" });
  }

  /** One message from the controller. */
  receive(data: Uint8Array | ArrayLike<number> | null) {
    if (!data) return;
    const action = this.decoder.decode(data);
    if (action) this.apply(action);
  }

  private apply(action: Action) {
    const player = this.player;
    switch (action.type) {
      case "play":
        return player.decks[action.deck].togglePlay();
      case "cue":
        return player.decks[action.deck].cue();
      case "touch":
        return player.decks[action.deck].touch(action.on);
      case "scratch":
        return player.decks[action.deck].scratch(action.ticks);
      case "bend":
        return player.decks[action.deck].bend(action.ticks);
      case "tempo":
        return this.tempo(action.deck, action.position);
      case "sync":
        return void player.sync(action.deck);
      case "range":
        return player.decks[action.deck].cycleRange();
      case "fader":
        return player.decks[action.deck].setFader(action.value);
      case "eq":
        return player.decks[action.deck].setBand(action.band, action.value);
      case "filter":
        return player.decks[action.deck].setFilter(action.value);
      case "crossfader":
        return player.setCrossfader(action.value);
      case "browse":
        return this.hands?.browse(action.steps);
      case "load":
        return this.hands?.load(action.deck);
      case "shift":
        return;
    }
  }

  /**
   * The fader is not motorized: after SYNC, or a range change, it no longer shows the
   * deck's tempo. It takes over again once it comes near that tempo, or moves across it,
   * so the tempo never jumps.
   */
  private tempo(deck: DeckIndex, position: number) {
    const { pitch, range } = this.player.getState().decks[deck];
    const current = pitch / range;
    const last = this.lastTempo[deck];
    this.lastTempo[deck] = position;
    const crossed = last !== null && (last - current) * (position - current) <= 0;
    if (Math.abs(position - current) <= TAKEOVER || crossed) {
      this.player.decks[deck].setTempoFader(position);
    }
  }

  // ---- Lights ----

  private startLights() {
    if (this.unsubscribe) return;
    this.unsubscribe = this.player.subscribe(() => this.paint(this.player.getState()));
    // PLAY blinks while a deck waits with a track on it, as on the controller with rekordbox.
    this.blink = setInterval(() => {
      this.blinkOn = !this.blinkOn;
      this.paint(this.player.getState());
    }, BLINK_MS);
    this.paint(this.player.getState());
  }

  private stopLights() {
    this.unsubscribe?.();
    this.unsubscribe = null;
    clearInterval(this.blink);
  }

  private paint(state: PlayerState) {
    const output = this.output;
    if (!output) return;
    const messages = state.decks.flatMap((deck, index) => {
      const loaded = deck.trackId !== null;
      const play = deck.playing || (loaded && this.blinkOn);
      return deckLights(index as DeckIndex, play, loaded && !deck.playing);
    });
    const key = messages.map((m) => m.join(".")).join(" ");
    if (key === this.lights) return;
    this.lights = key;
    for (const message of messages) output.send(message);
  }

  dispose = () => {
    this.stopLights();
    if (this.output)
      for (const deck of [0, 1] as const) {
        for (const message of deckLights(deck, false, false)) this.output.send(message);
      }
    if (this.access) {
      for (const port of this.access.inputs.values()) port.onmidimessage = null;
      this.access.onstatechange = null;
    }
  };
}

export function useController(controller: Controller): ControllerState {
  return useSyncExternalStore(controller.subscribe, controller.getState);
}
