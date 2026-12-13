import type { LightRig } from './light';
import type { Grade } from './pipeline';
import { approach, clamp } from './timeline';

/** Light state of the whole scene. The director picks a climate; the transition is continuous. */
export interface Mood {
  ambient: number; key: number; desaturate: number; vignette: number; exposure: number; tint: [number, number, number];
}

const REST: Mood = { ambient: 1, key: 2.1, desaturate: 0, vignette: 0.5, exposure: 1, tint: [0, 0, 0] };

export const MOODS = {
  rest: REST,
  menu: { ...REST, ambient: 0.16, key: 3.1, vignette: 0.75 },
  /** The instant the check is delivered. */
  strike: { ...REST, ambient: 0.26, key: 0.8, vignette: 0.85, tint: [0.10, -0.03, -0.03] },
  /** While the king stays in check: tense, but readable. */
  tense: { ...REST, ambient: 0.72, key: 1.8, vignette: 0.72, tint: [0.05, -0.015, -0.015] },
  eclipse: { ...REST, ambient: 0.10, key: 0.16, desaturate: 0.35, vignette: 0.9, exposure: 1.1 },
  /** The collection: dim, but every material can be read. */
  showcase: { ...REST, ambient: 0.42, key: 2.3, vignette: 0.72 },
  /** Opening a box: only its own lights count. */
  unboxing: { ...REST, ambient: 0.07, key: 0, vignette: 0.95, exposure: 1.08 },
  aftermath: { ...REST, ambient: 0.34, key: 0.7, desaturate: 0.45, vignette: 0.8 },
  still: { ...REST, ambient: 0.62, key: 1.1, desaturate: 1, vignette: 0.7 },
} satisfies Record<string, Mood>;

export class Climate {
  private readonly now: Mood = structuredClone(REST);
  private target: Mood = REST;
  private rate = 4;

  set(mood: Mood, rate = 4) { this.target = mood; this.rate = rate; }
  cut() { Object.assign(this.now, structuredClone(this.target)); }
  /** Momentary deviation that the climate undoes by itself. */
  pulse(d: { exposure?: number; tint?: readonly [number, number, number] }) {
    this.now.exposure += d.exposure ?? 0;
    if (d.tint) this.now.tint = this.now.tint.map((v, i) => v + d.tint![i]) as Mood['tint'];
  }

  update(dt: number, lights: LightRig, grade: Grade) {
    const { now, target } = this;
    for (const k of ['ambient', 'key', 'desaturate', 'vignette', 'exposure'] as const) now[k] = approach(now[k], target[k], this.rate, dt);
    now.tint = now.tint.map((v, i) => approach(v, target.tint[i], this.rate, dt)) as Mood['tint'];
    lights.ambientScale = now.ambient;
    lights.key.power = now.key;
    Object.assign(grade, { desaturate: now.desaturate, vignette: now.vignette, exposure: now.exposure, tint: now.tint });
  }

  /** Approximate light for elements that do not go through the lighting shaders. */
  get level() { return clamp(this.now.ambient * 0.55 + this.now.key * 0.17); }
}
