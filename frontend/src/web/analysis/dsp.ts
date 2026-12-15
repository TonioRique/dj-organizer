/**
 * Tempo, key and an energy estimate from the sound itself: the desktop app's analysis
 * (librosa) redone in plain TypeScript, so a browser can run it on its own.
 */

export const SR = 22050;
const HOP = 256; // about 11.6 ms; the refinement below interpolates between frames
const N_FFT = 2048;
const FPS = SR / HOP;
const BPM_MIN = 70;
const BPM_MAX = 180;

// Krumhansl-Kessler key profiles, starting at the tonic.
const MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];
// Camelot key for each tonic, from C up.
const CAMELOT_MAJOR = ["8B", "3B", "10B", "5B", "12B", "7B", "2B", "9B", "4B", "11B", "6B", "1B"];
const CAMELOT_MINOR = ["5A", "12A", "7A", "2A", "9A", "4A", "11A", "6A", "1A", "8A", "3A", "10A"];

const FAST_GENRES = [
  "drum",
  "dnb",
  "jungle",
  "dubstep",
  "hardcore",
  "footwork",
  "juke",
  "breakbeat",
  "trap",
];

export const isFastGenre = (genre: string | null) =>
  FAST_GENRES.some((name) => (genre ?? "").toLowerCase().includes(name));

// ---- FFT ----

const tables = new Map<number, { cos: Float64Array; sin: Float64Array; rev: Uint32Array }>();

function tableFor(n: number) {
  let table = tables.get(n);
  if (!table) {
    const cos = new Float64Array(n / 2);
    const sin = new Float64Array(n / 2);
    for (let i = 0; i < n / 2; i++) {
      cos[i] = Math.cos((2 * Math.PI * i) / n);
      sin[i] = Math.sin((2 * Math.PI * i) / n);
    }
    const rev = new Uint32Array(n);
    const bits = Math.log2(n);
    for (let i = 0; i < n; i++) {
      let r = 0;
      for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b);
      rev[i] = r;
    }
    table = { cos, sin, rev };
    tables.set(n, table);
  }
  return table;
}

/** In place, radix 2; `n` must be a power of two. */
export function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  const { cos, sin, rev } = tableFor(n);
  for (let i = 0; i < n; i++) {
    const j = rev[i]!;
    if (j > i) {
      [re[i], re[j]] = [re[j]!, re[i]!];
      [im[i], im[j]] = [im[j]!, im[i]!];
    }
  }
  for (let size = 2; size <= n; size *= 2) {
    const half = size / 2;
    const step = n / size;
    for (let start = 0; start < n; start += size) {
      for (let k = 0; k < half; k++) {
        const c = cos[k * step]!;
        const s = sin[k * step]!;
        const a = start + k;
        const b = a + half;
        const tr = re[b]! * c + im[b]! * s;
        const ti = im[b]! * c - re[b]! * s;
        re[b] = re[a]! - tr;
        im[b] = im[a]! - ti;
        re[a] = re[a]! + tr;
        im[a] = im[a]! + ti;
      }
    }
  }
}

const hann = (n: number) =>
  Float64Array.from({ length: n }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n));

/** Magnitudes of each frame, `nFft / 2 + 1` bins per frame. Two frames share one FFT. */
function stft(y: Float32Array, nFft: number, hop: number): Float32Array[] {
  const window = hann(nFft);
  const count = Math.max(0, Math.floor((y.length - nFft) / hop) + 1);
  const frames: Float32Array[] = [];
  const re = new Float64Array(nFft);
  const im = new Float64Array(nFft);
  const bins = nFft / 2 + 1;
  for (let f = 0; f < count; f += 2) {
    const a = f * hop;
    const b = (f + 1) * hop;
    const second = f + 1 < count;
    for (let i = 0; i < nFft; i++) {
      re[i] = y[a + i]! * window[i]!;
      im[i] = second ? y[b + i]! * window[i]! : 0;
    }
    fft(re, im);
    const one = new Float32Array(bins);
    const two = new Float32Array(bins);
    for (let k = 0; k < bins; k++) {
      const j = (nFft - k) % nFft;
      // The real input in `re` and the other in `im` come apart by symmetry.
      const xr = (re[k]! + re[j]!) / 2;
      const xi = (im[k]! - im[j]!) / 2;
      const yr = (im[k]! + im[j]!) / 2;
      const yi = (re[j]! - re[k]!) / 2;
      one[k] = Math.hypot(xr, xi);
      two[k] = Math.hypot(yr, yi);
    }
    frames.push(one);
    if (second) frames.push(two);
  }
  return frames;
}

// ---- Mel bands ----

const hzToMel = (hz: number) => 2595 * Math.log10(1 + hz / 700);
const melToHz = (mel: number) => 700 * (10 ** (mel / 2595) - 1);

function melFilters(
  bands: number,
  nFft: number,
  sr: number,
): { from: number; weights: Float32Array }[] {
  const top = hzToMel(sr / 2);
  const edges = Array.from({ length: bands + 2 }, (_, i) => melToHz((top * i) / (bands + 1)));
  const binHz = sr / nFft;
  return Array.from({ length: bands }, (_, m) => {
    const [low, mid, high] = [edges[m]!, edges[m + 1]!, edges[m + 2]!];
    const from = Math.floor(low / binHz);
    const to = Math.ceil(high / binHz);
    const weights = new Float32Array(Math.max(1, to - from + 1));
    for (let k = from; k <= to; k++) {
      const hz = k * binHz;
      const w = hz <= mid ? (hz - low) / (mid - low) : (high - hz) / (high - mid);
      weights[k - from] = Math.max(0, w) * (2 / (high - low));
    }
    return { from, weights };
  });
}

/** dB against the loudest value, floored 80 dB below it, as librosa does. */
function toDb(rows: Float32Array[], power: boolean): Float32Array[] {
  const factor = power ? 10 : 20;
  let top = 1e-10;
  for (const row of rows) for (const v of row) if (v > top) top = v;
  const ref = factor * Math.log10(top);
  return rows.map((row) =>
    row.map((v) => Math.max(factor * Math.log10(Math.max(v, 1e-10)) - ref, -80)),
  );
}

function melPower(frames: Float32Array[], filters: ReturnType<typeof melFilters>): Float32Array[] {
  return frames.map((frame) =>
    Float32Array.from(filters, ({ from, weights }) => {
      let sum = 0;
      for (let i = 0; i < weights.length; i++) {
        const v = frame[from + i] ?? 0;
        sum += weights[i]! * v * v;
      }
      return sum;
    }),
  );
}

/** How much each frame rises over the one before: the onset strength. */
function onsetStrength(db: Float32Array[], aggregate: "mean" | "median"): Float64Array {
  const out = new Float64Array(db.length);
  for (let t = 1; t < db.length; t++) {
    const now = db[t]!;
    const before = db[t - 1]!;
    const rise = Array.from(now, (v, i) => Math.max(0, v - before[i]!));
    if (aggregate === "mean") out[t] = rise.reduce((a, b) => a + b, 0) / rise.length;
    else {
      rise.sort((a, b) => a - b);
      const mid = rise.length >> 1;
      out[t] = rise.length % 2 ? rise[mid]! : (rise[mid - 1]! + rise[mid]!) / 2;
    }
  }
  return out;
}

// ---- Tempo ----

function autocorrelation(signal: Float64Array): Float64Array {
  const mean = signal.reduce((a, b) => a + b, 0) / signal.length;
  let n = 1;
  while (n < 2 * signal.length) n *= 2;
  const re = new Float64Array(n);
  const im = new Float64Array(n);
  for (let i = 0; i < signal.length; i++) re[i] = signal[i]! - mean;
  fft(re, im);
  for (let i = 0; i < n; i++) {
    re[i] = re[i]! * re[i]! + im[i]! * im[i]!;
    im[i] = 0;
  }
  fft(re, im); // the power spectrum is real and even: a forward FFT inverts it, up to scale
  return re.slice(0, signal.length);
}

/** The likeliest tempo, leaning towards 124 BPM as librosa's default prior does. */
function coarseTempo(onsets: Float64Array): number | null {
  if (!onsets.some((v) => v > 0)) return null;
  const acf = autocorrelation(onsets);
  const maxLag = Math.min(acf.length - 1, Math.round(8 * FPS));
  let best = 0;
  let tempo = 0;
  for (let lag = 1; lag <= maxLag; lag++) {
    const bpm = (60 * FPS) / lag;
    if (bpm < 30 || bpm > 320) continue;
    const prior = Math.exp(-0.5 * Math.log2(bpm / 124) ** 2);
    const score = acf[lag]! * prior;
    if (score > best) {
      best = score;
      tempo = bpm;
    }
  }
  if (tempo <= 0) return null;
  while (tempo < BPM_MIN) tempo *= 2;
  while (tempo >= BPM_MAX) tempo /= 2;
  return tempo;
}

/** The middle of the track: intros and outros often have no drums. */
export function middle(y: Float32Array, seconds = 150): Float32Array {
  const size = SR * seconds;
  const start = Math.max(0, Math.floor((y.length - size) / 2));
  return y.subarray(start, start + size);
}

function interpolate(values: Float64Array, at: number): number {
  const i = Math.floor(at);
  const frac = at - i;
  return values[i]! * (1 - frac) + values[i + 1]! * frac;
}

type Spectra = { frames: Float32Array[]; melDb: Float32Array[] };

function spectraOf(y: Float32Array): Spectra {
  const frames = stft(y, N_FFT, HOP);
  const melDb = toDb(melPower(frames, melFilters(128, N_FFT, SR)), true);
  return { frames, melDb };
}

export function detectBpm(spectra: Spectra, fastGenre = false): number | null {
  const onsets = onsetStrength(spectra.melDb, "median");
  let coarse = coarseTempo(onsets);
  if (coarse === null) return null;

  // Triplet hi-hats can pull house and techno to 4/3 or 3/2 of the real tempo (165 for 124).
  // If the kick drum points to that slower value, trust the kick, unless the genre is that fast.
  if (!fastGenre && coarse >= 145) {
    const lowBins = Math.floor(150 / (SR / N_FFT));
    const low = toDb(
      spectra.frames.map((frame) => frame.slice(0, lowBins)),
      false,
    );
    const kick = coarseTempo(onsetStrength(low, "mean"));
    const ratio = kick ? coarse / kick : 0;
    if (kick && ((ratio > 1.28 && ratio < 1.38) || (ratio > 1.45 && ratio < 1.55))) coarse = kick;
  }

  // Refine: which tempo near the coarse one repeats best over the next 16 beats?
  const acf = autocorrelation(onsets);
  const score = (bpm: number) => {
    let sum = 0;
    for (let k = 1; k <= 16; k++) {
      const lag = ((60 * FPS) / bpm) * k;
      if (lag < acf.length - 1) sum += interpolate(acf, lag);
    }
    return sum;
  };
  let tempo = coarse;
  let best = -Infinity;
  for (let bpm = coarse * 0.96; bpm < coarse * 1.04; bpm += 0.02) {
    const value = score(bpm);
    if (value > best) {
      best = value;
      tempo = bpm;
    }
  }
  // Music made in a DAW is almost always at a whole BPM.
  const whole = Math.round(tempo);
  return Math.abs(tempo - whole) < 0.2 ? whole : Math.round(tempo * 10) / 10;
}

// ---- Key ----

function pearson(a: number[], b: number[]): number {
  const ma = a.reduce((x, y) => x + y, 0) / a.length;
  const mb = b.reduce((x, y) => x + y, 0) / b.length;
  let num = 0;
  let da = 0;
  let db = 0;
  for (let i = 0; i < a.length; i++) {
    num += (a[i]! - ma) * (b[i]! - mb);
    da += (a[i]! - ma) ** 2;
    db += (b[i]! - mb) ** 2;
  }
  return num / Math.sqrt(da * db || 1);
}

const BINS_PER_OCTAVE = 36;
const OCTAVES = 7;
const FMIN = 32.70319566; // C1

/**
 * The notes heard over the whole track, each frame counted as much as any other. As the
 * desktop app does, drums are left out first: what holds steady over time is harmony, what
 * spreads over all the frequencies at once is a hit.
 */
export function chroma(y: Float32Array): number[] {
  // Every other sample: 11 kHz is plenty for the notes.
  const half = new Float32Array(Math.floor(y.length / 2));
  for (let i = 0; i < half.length; i++) half[i] = (y[2 * i]! + y[2 * i + 1]!) / 2;
  const rate = SR / 2;
  const nFft = 8192;
  const binHz = rate / nFft;
  const bands = BINS_PER_OCTAVE * OCTAVES;
  // Each band, a third of a semitone wide, reads the linear bins around its centre.
  const ranges = Array.from({ length: bands }, (_, b) => {
    const centre = FMIN * 2 ** (b / BINS_PER_OCTAVE);
    const width = 2 ** (1 / (2 * BINS_PER_OCTAVE));
    return [centre / width / binHz, (centre * width) / binHz] as const;
  });
  const spectrum = stft(half, nFft, 1024).map((frame) =>
    Float32Array.from(ranges, ([from, to]) => {
      let top = 0;
      for (let k = Math.floor(from); k <= Math.ceil(to); k++) top = Math.max(top, frame[k] ?? 0);
      return top;
    }),
  );

  const TIME = 8; // frames on each side, about 0.75 s
  const FREQ = 4; // bands on each side, about 1.3 semitones
  const total = new Array<number>(12).fill(0);
  const window = new Float32Array(2 * Math.max(TIME, FREQ) + 1);
  const median = (n: number) => {
    const values = window.subarray(0, n).sort();
    return n % 2 ? values[n >> 1]! : (values[n / 2 - 1]! + values[n / 2]!) / 2;
  };
  for (let t = 0; t < spectrum.length; t++) {
    const frame = spectrum[t]!;
    const notes = new Array<number>(12).fill(0);
    for (let b = 0; b < bands; b++) {
      let n = 0;
      for (let d = -TIME; d <= TIME; d++) {
        const other = spectrum[t + d];
        if (other) window[n++] = other[b]!;
      }
      const harmonic = median(n);
      n = 0;
      for (let d = -FREQ; d <= FREQ; d++)
        if (b + d >= 0 && b + d < bands) window[n++] = frame[b + d]!;
      const percussive = median(n);
      // Soft mask with a margin of 2, as librosa.effects.harmonic(margin=2).
      const h = harmonic * harmonic;
      const p = (2 * percussive) ** 2;
      if (h + p > 0) notes[Math.round(b / 3) % 12]! += (frame[b]! * h) / (h + p);
    }
    const top = Math.max(...notes);
    if (top > 0) notes.forEach((v, i) => (total[i]! += v / top));
  }
  return total;
}

export function detectKey(notes: number[]): string | null {
  if (!notes.some((v) => v > 0)) return null;
  let best = -Infinity;
  let key: string | null = null;
  for (let tonic = 0; tonic < 12; tonic++) {
    for (const [profile, keys] of [
      [MAJOR, CAMELOT_MAJOR],
      [MINOR, CAMELOT_MINOR],
    ] as const) {
      const rolled = profile.map((_, i) => profile[(i - tonic + 12) % 12]!);
      const score = pearson(notes, rolled);
      if (score > best) {
        best = score;
        key = keys[tonic]!;
      }
    }
  }
  return key;
}

// ---- Energy ----

// What counts as none and as full for each ingredient of the energy estimate, and its weight.
// A rule of thumb from a real library of house, techno and hip hop: not a measurement.
const ENERGY_SCALE = {
  loudness: [-16, -6, 0.4],
  brightness: [1200, 3300, 0.3],
  attack: [1.0, 2.4, 0.15],
  tempo: [80, 150, 0.15],
} as const;

export function energyScore(values: Record<keyof typeof ENERGY_SCALE, number>): number {
  let total = 0;
  for (const [name, [low, high, weight]] of Object.entries(ENERGY_SCALE)) {
    const value = values[name as keyof typeof ENERGY_SCALE];
    total += weight * Math.min(1, Math.max(0, (value - low) / (high - low)));
  }
  return 1 + Math.round(9 * total);
}

function estimateEnergy(y: Float32Array, spectra: Spectra, bpm: number | null): number {
  // Loudness of the louder quarter of the track.
  const rms: number[] = [];
  for (let start = 0; start + 4096 <= y.length; start += 2048) {
    let sum = 0;
    for (let i = start; i < start + 4096; i++) sum += y[i]! * y[i]!;
    rms.push(Math.sqrt(sum / 4096));
  }
  rms.sort((a, b) => a - b);
  const loud = rms[Math.floor(0.75 * (rms.length - 1))] ?? 0;
  // Brightness: the median spectral centroid; attack: the mean onset strength.
  const every = spectra.frames.filter((_, i) => i % 2 === 0); // hop 512, as the desktop app
  const centroids = every
    .map((frame) => {
      let sum = 0;
      let weighted = 0;
      frame.forEach((v, k) => {
        sum += v;
        weighted += v * k * (SR / N_FFT);
      });
      return sum > 0 ? weighted / sum : 0;
    })
    .sort((a, b) => a - b);
  const attack = onsetStrength(
    spectra.melDb.filter((_, i) => i % 2 === 0),
    "mean",
  );
  return energyScore({
    loudness: 20 * Math.log10(loud + 1e-9),
    brightness: centroids[centroids.length >> 1] ?? 0,
    attack: attack.reduce((a, b) => a + b, 0) / Math.max(1, attack.length),
    tempo: bpm ?? 115,
  });
}

export type Analysis =
  { bpm: number | null; key: string | null; energy: number } | { error: string; code: string };

/** `y`: the whole track, mono at SR. */
export function analyze(y: Float32Array, genre: string | null, knownBpm: number | null): Analysis {
  if (y.length < SR * 5) return { error: "shorter than 5 seconds", code: "too_short" };
  const part = middle(y);
  const spectra = spectraOf(part);
  const bpm = detectBpm(spectra, isFastGenre(genre));
  return {
    bpm,
    key: detectKey(chroma(y)),
    energy: estimateEnergy(part, spectra, knownBpm ?? bpm),
  };
}
