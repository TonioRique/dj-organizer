import { parseKey, rootOf, type CamelotKey } from "../lib/camelot";

/** Two bars, long enough to hear the key and the groove. */
export function loopSeconds(bpm: number): number {
  return (60 / bpm) * 8;
}

function hz(pitchClass: number, octave = 0): number {
  return 440 * Math.pow(2, (48 + pitchClass + 12 * octave - 69) / 12);
}

/**
 * A two-bar loop in the track's key and tempo: kick, hats, an off-beat bass, a chord stab and an
 * arpeggio. It stands in for the audio of the demo's fictional tracks.
 */
export async function renderLoop(key: CamelotKey | null, bpm: number | null, sampleRate: number) {
  const tempo = bpm ?? 124;
  const beat = 60 / tempo;
  const length = Math.ceil(loopSeconds(tempo) * sampleRate);
  const ctx = new OfflineAudioContext(1, length, sampleRate);
  const out = ctx.createGain();
  out.gain.value = 0.75;
  out.connect(ctx.destination);

  const noise = ctx.createBuffer(1, Math.ceil(sampleRate * 0.08), sampleRate);
  const samples = noise.getChannelData(0);
  for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;

  const lowpass = ctx.createBiquadFilter();
  lowpass.type = "lowpass";
  lowpass.frequency.value = 1500;
  lowpass.connect(out);

  const root = key ? rootOf(key) : 9;
  const minor = key ? parseKey(key)?.mode === "A" : true;
  const chord = [0, minor ? 3 : 4, 7].map((interval) => hz(root + interval));
  const envelope = (node: GainNode, at: number, peak: number, attack: number, decay: number) => {
    node.gain.setValueAtTime(0.0001, at);
    node.gain.exponentialRampToValueAtTime(peak, at + attack);
    node.gain.exponentialRampToValueAtTime(0.0001, at + decay);
  };

  for (let i = 0; i < 8; i++) {
    const at = i * beat;
    const kick = ctx.createOscillator();
    const kickGain = ctx.createGain();
    kick.frequency.setValueAtTime(128, at);
    kick.frequency.exponentialRampToValueAtTime(42, at + 0.12);
    envelope(kickGain, at, 0.9, 0.004, 0.3);
    kick.connect(kickGain).connect(out);
    kick.start(at);
    kick.stop(at + 0.32);

    const hat = ctx.createBufferSource();
    const hatFilter = ctx.createBiquadFilter();
    const hatGain = ctx.createGain();
    hat.buffer = noise;
    hatFilter.type = "highpass";
    hatFilter.frequency.value = 7000;
    envelope(hatGain, at + beat / 2, 0.22, 0.002, 0.06);
    hat.connect(hatFilter).connect(hatGain).connect(out);
    hat.start(at + beat / 2);

    const bass = ctx.createOscillator();
    const bassGain = ctx.createGain();
    bass.type = "sawtooth";
    bass.frequency.value = hz(root, -1);
    envelope(bassGain, at + beat / 2, 0.26, 0.01, beat * 0.45);
    bass.connect(bassGain).connect(lowpass);
    bass.start(at + beat / 2);
    bass.stop(at + beat);
  }

  for (let bar = 0; bar < 2; bar++) {
    for (const frequency of chord) {
      const stab = ctx.createOscillator();
      const stabGain = ctx.createGain();
      stab.type = "square";
      stab.frequency.value = frequency * 2;
      envelope(stabGain, bar * 4 * beat, 0.05, 0.015, beat * 1.5);
      stab.connect(stabGain).connect(lowpass);
      stab.start(bar * 4 * beat);
      stab.stop(bar * 4 * beat + beat * 1.6);
    }
  }

  [0, 1, 2, 1, 0, 2, 1, 2, 0, 1, 2, 1, 2, 1, 0, 2].forEach((note, i) => {
    const at = i * (beat / 2) + beat / 4;
    const arp = ctx.createOscillator();
    const arpGain = ctx.createGain();
    arp.type = "triangle";
    arp.frequency.value = chord[note]! * 4;
    envelope(arpGain, at, 0.08, 0.005, beat * 0.4);
    arp.connect(arpGain).connect(out);
    arp.start(at);
    arp.stop(at + beat * 0.45);
  });

  return ctx.startRendering();
}
