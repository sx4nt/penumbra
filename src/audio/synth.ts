/** Pure synthesis: each recipe returns finished mono samples. No WebAudio, so it can be tested. */
export type Recipe = (rate: number) => Float32Array;

const TAU = Math.PI * 2;

/** Noise with a fixed seed: the same sound on every run. */
function noiseSource(seed: number) {
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 2147483648 - 1; };
}

class Canvas {
  readonly data: Float32Array;
  constructor(readonly rate: number, seconds: number) { this.data = new Float32Array(Math.ceil(rate * seconds)); }

  /** Adds `fn(t)` starting at `at` seconds. */
  add(at: number, dur: number, fn: (t: number) => number) {
    const i0 = Math.round(at * this.rate), n = Math.min(this.data.length - i0, Math.round(dur * this.rate));
    for (let i = 0; i < n; i++) this.data[i0 + i] += fn(i / this.rate);
    return this;
  }

  /** Modes of a solid body: sine waves that each die in their own time. */
  modes(at: number, gain: number, list: [freq: number, amp: number, decay: number][]) {
    for (const [f, a, d] of list) this.add(at, d * 7, (t) => gain * a * Math.sin(TAU * f * t) * Math.exp(-t / d));
    return this;
  }

  /** Frequency drop: the weight of the blow. */
  thump(at: number, gain: number, from: number, to: number, fall: number, decay: number) {
    let phase = 0;
    return this.add(at, decay * 7, (t) => {
      phase += (TAU * (to + (from - to) * Math.exp(-t / fall))) / this.rate;
      return gain * Math.sin(phase) * Math.exp(-t / decay) * Math.min(1, t * 900);
    });
  }

  /** Filtered noise (state-variable band-pass) whose frequency can vary. */
  noise(at: number, dur: number, gain: (t: number) => number, freq: (t: number) => number, q: number, seed: number) {
    const rnd = noiseSource(seed);
    let low = 0, band = 0;
    return this.add(at, dur, (t) => {
      const f = 2 * Math.sin(Math.PI * Math.min(0.22, freq(t) / this.rate));
      low += f * band;
      const high = rnd() - low - band / q;
      band += f * high;
      return band * gain(t);
    });
  }

  /** Saturates lightly, normalizes the peak and closes the ends without a click. */
  finish(peak = 0.9, drive = 1): Float32Array {
    const d = this.data;
    let max = 1e-9;
    for (let i = 0; i < d.length; i++) { d[i] = Math.tanh(d[i] * drive); max = Math.max(max, Math.abs(d[i])); }
    const fade = Math.round(this.rate * 0.02);
    for (let i = 0; i < d.length; i++) d[i] *= (peak / max) * Math.min(1, (d.length - 1 - i) / fade);
    return d;
  }
}

const decay = (k: number) => (t: number) => Math.exp(-t / k);
const flat = (f: number) => () => f;

/** Stone landing on stone. */
function tap(c: Canvas, at: number, gain: number, pitch: number, seed: number) {
  c.noise(at, 0.05, (t) => gain * 1.1 * Math.exp(-t / 0.006), flat(2600 * pitch), 1.2, seed);
  c.modes(at, gain, [[238 * pitch, 0.75, 0.032], [612 * pitch, 0.5, 0.022], [1180 * pitch, 0.3, 0.014], [2310 * pitch, 0.14, 0.008]]);
  c.thump(at, gain * 0.8, 170 * pitch, 92, 0.012, 0.035);
}

/** Shards: many high modes scattered in time. */
function debris(c: Canvas, at: number, gain: number, count: number, span: number, seed: number) {
  const rnd = noiseSource(seed), u = () => (rnd() + 1) / 2;
  for (let i = 0; i < count; i++) {
    const f = 1400 + u() * 5200, t = at + u() ** 1.8 * span, g = gain * (0.3 + u()) * (1 - (t - at) / (span * 1.3));
    c.modes(t, g, [[f, 0.5, 0.012 + u() * 0.02], [f * 1.53, 0.3, 0.01]]);
  }
}

/** Inharmonic bell. */
const bell = (c: Canvas, at: number, f: number, gain: number, len: number) =>
  c.modes(at, gain, [[f, 1, len], [f * 2.01, 0.5, len * 0.62], [f * 2.83, 0.34, len * 0.45], [f * 4.07, 0.2, len * 0.28], [f * 5.43, 0.1, len * 0.18]]);

export const RECIPES = {
  lift: (r) => new Canvas(r, 0.12).noise(0, 0.1, (t) => Math.sin(Math.min(1, t / 0.05) * Math.PI) * 0.5, (t) => 1400 + t * 9000, 1.4, 11)
    .modes(0, 0.12, [[880, 0.5, 0.012]]).finish(0.35),

  move: (r) => { const c = new Canvas(r, 0.4); tap(c, 0.002, 1, 1, 3); return c.finish(0.75); },

  castle: (r) => { const c = new Canvas(r, 0.45); tap(c, 0.002, 1, 0.86, 5); c.noise(0.02, 0.2, (t) => 0.1 * Math.sin((t / 0.2) * Math.PI), flat(900), 1, 8); return c.finish(0.8); },

  capture: (r) => {
    const c = new Canvas(r, 1.1);
    c.thump(0, 1.5, 190, 44, 0.035, 0.15);
    c.noise(0, 0.22, (t) => 1.5 * Math.exp(-t / 0.028), (t) => 3400 * Math.exp(-t / 0.09) + 420, 0.9, 21);
    tap(c, 0.004, 1.1, 0.72, 22);
    debris(c, 0.015, 0.2, 34, 0.55, 23);
    return c.finish(0.92, 1.5);
  },

  check: (r) => {
    const c = new Canvas(r, 1.7);
    // A breath that grows and cuts off, followed by two clashing notes.
    c.noise(0, 0.17, (t) => 0.9 * (t / 0.17) ** 2.4, (t) => 500 + 5200 * (t / 0.17) ** 2, 2.2, 31);
    for (const [f, g] of [[146.8, 0.5], [155.6, 0.42], [293.7, 0.2]] as const) {
      c.add(0.17, 1.4, (t) => g * Math.sin(TAU * f * t + 2.6 * Math.exp(-t / 0.16) * Math.sin(TAU * f * 1.414 * t)) * Math.exp(-t / 0.3) * Math.min(1, t * 400));
    }
    c.thump(0.17, 1.0, 130, 49, 0.05, 0.22);
    return c.finish(0.85, 1.25);
  },

  mate: (r) => {
    const c = new Canvas(r, 5);
    c.noise(0, 0.95, (t) => 0.5 * (t / 0.95) ** 3, (t) => 240 + 3800 * (t / 0.95) ** 2.5, 1.6, 41);
    const hit = 0.95;
    c.thump(hit, 2.0, 170, 32.7, 0.11, 0.75);
    c.noise(hit, 1.4, (t) => 0.8 * Math.exp(-t / 0.12), (t) => 2400 * Math.exp(-t / 0.3) + 160, 0.8, 42);
    // Low minor chord with a ninth, opening and dying slowly.
    for (const [f, g] of [[65.4, 0.5], [98, 0.4], [130.8, 0.3], [155.6, 0.3], [196, 0.2], [293.7, 0.16]] as const) {
      for (const cents of [-5, 4]) {
        const w = TAU * f * 2 ** (cents / 1200);
        c.add(hit, 4, (t) => { const b = Math.min(1, t / 0.04) * Math.exp(-t / 1.15); return g * 0.5 * b * (Math.sin(w * t) + 0.45 * b * Math.sin(2 * w * t) + 0.25 * b * b * Math.sin(3 * w * t)); });
      }
    }
    for (const [i, f] of [1244.5, 1568, 2349.3].entries()) bell(c, hit + 0.5 + i * 0.21, f, 0.07, 0.8);
    return c.finish(0.95, 1.2);
  },

  promote: (r) => {
    const c = new Canvas(r, 2.1);
    c.noise(0, 0.8, (t) => 0.22 * Math.sin((t / 0.8) * Math.PI), (t) => 900 + 5200 * (t / 0.8), 2.4, 51);
    [293.7, 440, 587.3, 698.5, 880, 1174.7].forEach((f, i) => bell(c, 0.05 + i * 0.085, f, 0.3 - i * 0.02, 0.3 + i * 0.06));
    return c.finish(0.7);
  },

  brilliant: (r) => {
    const c = new Canvas(r, 2.8);
    c.thump(0, 0.9, 110, 41, 0.08, 0.32);
    c.noise(0, 0.9, (t) => 0.55 * Math.exp(-t / 0.22) * Math.min(1, t * 60), (t) => 5200 * Math.exp(-t / 0.35) + 300, 2.6, 61);
    for (const [at, f, g] of [[0, 587.3, 0.3], [0.04, 880, 0.26], [0.09, 1318.5, 0.2], [0.16, 1760, 0.13], [0.3, 2637, 0.07]] as const) bell(c, at, f, g, 0.75);
    return c.finish(0.8, 1.1);
  },

  draw: (r) => { const c = new Canvas(r, 2.4); bell(c, 0, 293.7, 0.3, 0.7); bell(c, 0.28, 220, 0.3, 0.8); bell(c, 0.28, 329.6, 0.16, 0.7); return c.finish(0.5); },

  illegal: (r) => new Canvas(r, 0.4).thump(0, 1, 130, 78, 0.02, 0.035).thump(0.09, 0.8, 118, 70, 0.02, 0.04).finish(0.5),

  deal: (r) => {
    const c = new Canvas(r, 1.8);
    c.noise(0, 1.3, (t) => 0.35 * Math.sin((t / 1.3) * Math.PI) ** 2, (t) => 350 + 1600 * Math.sin((t / 1.3) * Math.PI), 1.1, 71);
    for (let i = 0; i < 16; i++) tap(c, 0.42 + i * 0.047, 0.16 + 0.1 * Math.sin(i * 1.9) ** 2, 0.9 + ((i * 7) % 5) * 0.09, 80 + i);
    return c.finish(0.5);
  },

  hover: (r) => new Canvas(r, 0.06).modes(0, 1, [[1900, 0.6, 0.005], [3100, 0.3, 0.003]]).finish(0.14),
  click: (r) => { const c = new Canvas(r, 0.16); tap(c, 0.001, 1, 1.75, 91); return c.finish(0.42); },
  back: (r) => { const c = new Canvas(r, 0.18); tap(c, 0.001, 1, 1.2, 93); return c.finish(0.38); },
  start: (r) => {
    const c = new Canvas(r, 1.2);
    c.noise(0, 0.6, (t) => 0.5 * decay(0.2)(t) * Math.min(1, t * 30), (t) => 600 + 3000 * t, 1.6, 95).thump(0, 0.8, 120, 50, 0.05, 0.2);
    bell(c, 0.02, 440, 0.22, 0.4); bell(c, 0.1, 659.3, 0.18, 0.5);
    return c.finish(0.6);
  },
  tick: (r) => new Canvas(r, 0.08).modes(0, 1, [[1320, 0.6, 0.009], [2640, 0.3, 0.005]]).finish(0.3),
} satisfies Record<string, Recipe>;

export type SoundName = keyof typeof RECIPES;

/** Room tail for the reverb: noise that darkens as it dies. */
export function roomImpulse(rate: number, seconds: number, seed: number): Float32Array {
  const out = new Float32Array(Math.round(rate * seconds)), rnd = noiseSource(seed);
  let low = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / out.length;
    low += (rnd() - low) * (0.75 * (1 - t) ** 2 + 0.05);
    out[i] = low * (1 - t) ** 3.2;
  }
  return out;
}
