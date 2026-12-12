/**
 * Where the beats fall in a track: its tempo, refined from the analysis' BPM, and the
 * second of one beat. Electronic music keeps a steady tempo, so a single grid fits it.
 *
 * The kick drum marks the beat: the sound goes through a low-pass filter, its loudness
 * is taken 200 times a second, and each rise in loudness is a hit. The grid that lands on
 * the most hits wins. Off-beat bass lines can sometimes pull it half a beat off.
 */
export type Grid = { bpm: number; first: number };

/** Loudness frames per second. */
const RATE = 200;
const CUTOFF_HZ = 120;
/** The analysis' BPM is searched this far either way: first coarsely, then finely. */
const SPREAD = 0.015;
const COARSE_STEP = 0.1;
const FINE_STEP = 0.01;
/** Two and a half minutes are enough to find the grid, and keep the page responsive. */
const MAX_SECONDS = 150;

/**
 * Hits: how much louder each frame is than the one before, never below 0, and how many
 * frames there are to a second: near 200, exactly the sample rate over a whole hop.
 */
export function onsets(
  channels: Float32Array[],
  sampleRate: number,
): { hits: Float32Array; rate: number } {
  const hop = Math.max(1, Math.round(sampleRate / RATE));
  const samples = Math.min(channels[0]?.length ?? 0, Math.round(MAX_SECONDS * sampleRate));
  const frames = Math.floor(samples / hop);
  const a = Math.exp((-2 * Math.PI * CUTOFF_HZ) / sampleRate);
  const loud = new Float32Array(frames);
  let low = 0;
  for (let f = 0; f < frames; f++) {
    let sum = 0;
    for (let i = f * hop, end = i + hop; i < end; i++) {
      let x = 0;
      for (const channel of channels) x += channel[i]!;
      low = (1 - a) * x + a * low;
      sum += Math.abs(low);
    }
    loud[f] = sum / hop;
  }
  const hits = new Float32Array(frames);
  for (let f = 1; f < frames; f++) hits[f] = Math.max(0, loud[f]! - loud[f - 1]!);
  return { hits, rate: sampleRate / hop };
}

/** How well a grid lands on the hits: their mean at each beat. */
function score(hits: Float32Array, period: number, offset: number): number {
  let sum = 0;
  let count = 0;
  for (let at = offset; at < hits.length; at += period) {
    sum += hits[Math.round(at)] ?? 0;
    count++;
  }
  return count ? sum / count : 0;
}

/** The grid of a track around `bpm`, or null when it has no beat to find. */
export function findGrid(channels: Float32Array[], sampleRate: number, bpm: number): Grid | null {
  if (!(bpm > 0) || channels.length === 0) return null;
  const { hits, rate } = onsets(channels, sampleRate);
  if (hits.length < ((rate * 60) / bpm) * 8) return null;
  let best = { score: 0, bpm, offset: 0 };
  const search = (from: number, to: number, step: number) => {
    for (let b = from; b <= to; b += step) {
      const period = (rate * 60) / b;
      for (let offset = 0; offset < period; offset += 0.5) {
        const s = score(hits, period, offset);
        if (s > best.score) best = { score: s, bpm: b, offset };
      }
    }
  };
  search(bpm * (1 - SPREAD), bpm * (1 + SPREAD), COARSE_STEP);
  if (best.score === 0) return null;
  const coarse = best.bpm;
  search(coarse - COARSE_STEP, coarse + COARSE_STEP, FINE_STEP);
  return { bpm: Math.round(best.bpm * 100) / 100, first: best.offset / rate };
}

/** The beat at `seconds` into the track: whole numbers fall on the grid. */
export function beatAt(grid: Grid, seconds: number): number {
  return ((seconds - grid.first) * grid.bpm) / 60;
}
