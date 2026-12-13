/** Stage time: can be sped up, slowed down or advanced by hand in tests. */
export type Ease = (t: number) => number;

export const ease = {
  linear: (t: number) => t,
  inQuad: (t: number) => t * t,
  inCubic: (t: number) => t ** 3,
  inQuart: (t: number) => t ** 4,
  outQuad: (t: number) => 1 - (1 - t) ** 2,
  outCubic: (t: number) => 1 - (1 - t) ** 3,
  outQuint: (t: number) => 1 - (1 - t) ** 5,
  inOutCubic: (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2),
  inOutSine: (t: number) => (1 - Math.cos(Math.PI * t)) / 2,
  outBack: (t: number) => 1 + 2.4 * (t - 1) ** 3 + 1.4 * (t - 1) ** 2,
} satisfies Record<string, Ease>;

interface Task { t: number; dur: number; fn: (k: number) => void; ease: Ease; done: () => void }

export class Timeline {
  now = 0;
  /** Scale asked by the director (slow motion, freeze on impact). */
  scale = 1;
  /** Multiplier used to catch up with the logic when the player is faster than the animation. */
  hurry = 1;
  private tasks = new Set<Task>();

  tween(dur: number, fn: (k: number) => void, e: Ease = ease.outCubic): Promise<void> {
    return new Promise((done) => {
      fn(e(0));
      this.tasks.add({ t: 0, dur: Math.max(dur, 1e-4), fn, ease: e, done });
    });
  }

  wait(dur: number) { return this.tween(dur, () => {}, ease.linear); }

  /** Advances `dt` seconds of real time and returns the stage time elapsed. */
  advance(dt: number): number {
    const step = dt * this.scale * this.hurry;
    this.now += step;
    for (const task of [...this.tasks]) {
      task.t += step;
      const k = Math.min(1, task.t / task.dur);
      task.fn(task.ease(k));
      if (k >= 1) { this.tasks.delete(task); task.done(); }
    }
    return step;
  }
}

export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
/** Exponential approach independent of the frame rate. */
export const approach = (v: number, target: number, rate: number, dt: number) => target + (v - target) * Math.exp(-rate * dt);
