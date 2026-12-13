import type { Container } from 'pixi.js';
import type { Point } from './geometry';
import { approach } from './timeline';

export interface Shot { x: number; y: number; zoom: number; angle: number }
export interface Rect { x: number; y: number; width: number; height: number }
const REST: Shot = { x: 0, y: 0, zoom: 1, angle: 0 };

/** Side, in world units, that must fit in the board area. */
export const FRAME = 876;

/** Camera with inertia. It always rests on the whole board, straight. */
export class Camera {
  private readonly now: Shot = { ...REST };
  private target: Shot = { ...REST };
  private rate = 5;
  private trauma = 0;
  private time = 0;
  private readonly kick: Point = { x: 0, y: 0 };
  private area: Rect = { x: 0, y: 0, width: 1, height: 1 };
  private areaNow: Rect = { x: 0, y: 0, width: 1, height: 1 };
  /** Multipliers coming from the settings. */
  motion = 1;
  shakeScale = 1;

  setArea(r: Rect, instant = false) { this.area = r; if (instant) this.areaNow = { ...r }; }

  to(shot: Partial<Shot>, rate = 5) {
    const t = { ...REST, ...shot }, m = this.motion;
    this.target = { x: t.x * m, y: t.y * m, zoom: 1 + (t.zoom - 1) * m, angle: t.angle * m };
    this.rate = rate;
  }

  /** Scene framing (menu): does not depend on the motion setting. */
  frame(shot: Partial<Shot>, rate = 2.2) { this.target = { ...REST, ...shot }; this.rate = rate; }
  rest(rate = 3.4) { this.target = { ...REST }; this.rate = rate; }
  cut() { Object.assign(this.now, this.target); this.areaNow = { ...this.area }; }
  shake(amount: number) { this.trauma = Math.min(1, this.trauma + amount * this.shakeScale); }
  push(dx: number, dy: number) { this.kick.x += dx * this.motion; this.kick.y += dy * this.motion; }

  update(dt: number, time: number) {
    this.time = time;
    for (const k of ['x', 'y', 'zoom', 'angle'] as const) this.now[k] = approach(this.now[k], this.target[k], this.rate, dt);
    for (const k of ['x', 'y', 'width', 'height'] as const) this.areaNow[k] = approach(this.areaNow[k], this.area[k], 6, dt);
    this.trauma = Math.max(0, this.trauma - dt * 1.9);
    this.kick.x = approach(this.kick.x, 0, 9, dt);
    this.kick.y = approach(this.kick.y, 0, 9, dt);
  }

  private get scale() { return (Math.min(this.areaNow.width, this.areaNow.height) / FRAME) * this.now.zoom; }
  get cellPixels() { return this.scale * 100; }
  get atRest() {
    const { x, y, zoom, angle } = this.now;
    return Math.abs(zoom - 1) < 0.005 && Math.hypot(x, y) < 2 && Math.abs(angle) < 0.002;
  }

  apply(world: Container, pixelRatio: number) {
    const t = this.time * 31, s = this.trauma ** 2, a = this.areaNow;
    const jitter = (p: number) => Math.sin(t * 1.3 + p) * 0.6 + Math.sin(t * 2.1 + p * 2.7) * 0.4;
    world.pivot.set(this.now.x - this.kick.x + jitter(0) * s * 22, this.now.y - this.kick.y + jitter(5) * s * 22);
    world.position.set((a.x + a.width / 2) * pixelRatio, (a.y + a.height / 2) * pixelRatio);
    world.scale.set(this.scale * pixelRatio);
    world.rotation = this.now.angle + jitter(9) * s * 0.018;
  }

  /** The conversions ignore the shake: a click must not shake along with the screen. */
  toScreen(p: Point): Point {
    const a = this.areaNow, c = Math.cos(this.now.angle), n = Math.sin(this.now.angle);
    const x = (p.x - this.now.x) * this.scale, y = (p.y - this.now.y) * this.scale;
    return { x: a.x + a.width / 2 + x * c - y * n, y: a.y + a.height / 2 + x * n + y * c };
  }

  toWorld(p: Point): Point {
    const a = this.areaNow, c = Math.cos(-this.now.angle), n = Math.sin(-this.now.angle);
    const x = (p.x - a.x - a.width / 2) / this.scale, y = (p.y - a.y - a.height / 2) / this.scale;
    return { x: x * c - y * n + this.now.x, y: x * n + y * c + this.now.y };
  }
}
