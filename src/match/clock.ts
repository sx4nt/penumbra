import { other, type Color } from '../core/types';

export interface TimeControl { baseMs: number; incrementMs: number }

export class Clock {
  private readonly left: [number, number];
  private running: Color | null = null;
  private since = 0;
  /** Times before each move, for undo. */
  private readonly past: [number, number][] = [];

  constructor(readonly control: TimeControl, private readonly now: () => number = () => performance.now()) {
    this.left = [control.baseMs, control.baseMs];
  }

  remaining(c: Color): number {
    return Math.max(0, this.left[c] - (this.running === c ? this.now() - this.since : 0));
  }
  get active() { return this.running; }

  /** Corrects `c`'s time from its owner's clock, in a network game. */
  set(c: Color, ms: number) {
    this.left[c] = ms;
    if (this.running === c) this.since = this.now();
  }

  run(c: Color) { this.settle(); this.running = c; this.since = this.now(); }
  stop() { this.settle(); this.running = null; }

  /** `c` completed a move: adds the increment and passes the turn. */
  punch(c: Color) {
    const before: [number, number] = [...this.left];
    this.settle();
    this.past.push(before);
    this.left[c] += this.control.incrementMs;
    this.run(other(c));
  }

  /** Takes the times back to before the last `plies` moves. The clock stays stopped. */
  rewind(plies: number) {
    this.stop();
    const at = this.past.splice(Math.max(0, this.past.length - plies))[0];
    if (at) [this.left[0], this.left[1]] = at;
  }

  flagged(): Color | null { return this.running !== null && this.remaining(this.running) <= 0 ? this.running : null; }

  private settle() {
    if (this.running === null) return;
    const t = this.now();
    this.left[this.running] = Math.max(0, this.left[this.running] - (t - this.since));
    this.since = t;
  }
}

export function formatClock(ms: number): string {
  if (ms < 10000) return `0:0${(Math.floor(ms / 100) / 10).toFixed(1)}`.replace('.', ',');
  const s = Math.ceil(ms / 1000);
  const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, two = (n: number) => String(n).padStart(2, '0');
  return h ? `${h}:${two(m)}:${two(s % 60)}` : `${m}:${two(s % 60)}`;
}
