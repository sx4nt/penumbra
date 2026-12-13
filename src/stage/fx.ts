import { Buffer, BufferUsage, Container, Geometry } from 'pixi.js';
import type { Point } from './geometry';
import { ShadedMesh, f, quad, v3 } from './gpu';
import type { Rgb } from './palette';
import { PROGRAMS } from './shaders';
import { ease, lerp, type Timeline } from './timeline';

type Range = [number, number];
export interface Burst {
  at: Point; count: number; ink: Rgb; speed: Range; size: Range; life: Range;
  /** Direction and spread, in radians; without them, it scatters in a circle. */
  aim?: number; spread?: number;
  drag?: number; lift?: number; power?: number; radius?: number; swirl?: number;
}
interface Spark {
  x: number; y: number; vx: number; vy: number; size: number; life: number; age: number;
  drag: number; lift: number; ink: Rgb; power: number; swirl: number;
}

const MAX = 900;
const STRIDE = 8;

/** Light particles: a single drawing, fixed memory. */
class Particles {
  readonly mesh: ShadedMesh;
  /** Quantity multiplier coming from the settings. */
  density = 1;
  private readonly data = new Float32Array(MAX * 4 * STRIDE);
  private readonly buffer = new Buffer({ data: this.data, usage: BufferUsage.VERTEX | BufferUsage.COPY_DST });
  private sparks: Spark[] = [];

  constructor() {
    const index = new Uint32Array(MAX * 6);
    for (let i = 0; i < MAX; i++) index.set([0, 1, 2, 0, 2, 3].map((k) => k + i * 4), i * 6);
    const at = (offset: number, format: any) => ({ buffer: this.buffer, format, stride: STRIDE * 4, offset: offset * 4 });
    this.mesh = new ShadedMesh(PROGRAMS.particles, new Geometry({
      attributes: { aPosition: at(0, 'float32x2'), aUV: at(2, 'float32x2'), aColor: at(4, 'float32x4') }, indexBuffer: index,
    }), {});
    this.mesh.mesh.blendMode = 'add';
  }

  burst(b: Burst) {
    const r = ([lo, hi]: Range) => lerp(lo, hi, Math.random());
    for (let i = 0, n = Math.round(b.count * this.density); i < n; i++) {
      const a = b.aim === undefined ? Math.random() * Math.PI * 2 : b.aim + (Math.random() + Math.random() - 1) * (b.spread ?? 0.6);
      const v = r(b.speed), o = Math.random() * (b.radius ?? 12), oa = Math.random() * Math.PI * 2;
      this.sparks.push({
        x: b.at.x + Math.cos(oa) * o, y: b.at.y + Math.sin(oa) * o, vx: Math.cos(a) * v, vy: Math.sin(a) * v,
        size: r(b.size), life: r(b.life), age: 0, ink: b.ink,
        drag: b.drag ?? 3.2, lift: b.lift ?? 0, power: b.power ?? 1.6, swirl: b.swirl ?? 0,
      });
    }
    if (this.sparks.length > MAX) this.sparks.splice(0, this.sparks.length - MAX);
  }

  clear() { this.sparks = []; }

  update(dt: number) {
    const { data } = this;
    data.fill(0);
    let n = 0;
    this.sparks = this.sparks.filter((s) => {
      s.age += dt;
      if (s.age >= s.life) return false;
      const k = Math.exp(-s.drag * dt);
      s.vx = s.vx * k + Math.sin(s.age * 7 + s.y * 0.05) * s.swirl * dt;
      s.vy = s.vy * k - s.lift * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      const t = s.age / s.life;
      const size = s.size * (1 - t * 0.55), glow = s.power * (1 - t) ** 1.4;
      const v = Math.hypot(s.vx, s.vy), cx = v > 1 ? s.vx / v : 1, cy = v > 1 ? s.vy / v : 0;
      const long = size * (1 + Math.min(5, v / 95));
      for (let c = 0; c < 4; c++) {
        const u = c === 0 || c === 3 ? -1 : 1, w = c < 2 ? -1 : 1, o = (n * 4 + c) * STRIDE;
        data[o] = s.x + cx * u * long - cy * w * size;
        data[o + 1] = s.y + cy * u * long + cx * w * size;
        data[o + 2] = u; data[o + 3] = w;
        data[o + 4] = s.ink[0]; data[o + 5] = s.ink[1]; data[o + 6] = s.ink[2]; data[o + 7] = glow;
      }
      n++;
      return true;
    });
    this.buffer.update();
  }
}

export interface Beam { head: number; tail: number; power: number; end(): void }
export interface Corona { open: number; power: number; end(): void }

export class Effects {
  /** Under the pieces. */
  readonly low = new Container();
  /** Over the pieces. */
  readonly high = new Container();
  readonly particles = new Particles();
  private readonly live = new Set<ShadedMesh>();

  constructor(private readonly timeline: Timeline) { this.high.addChild(this.particles.mesh.mesh); }

  private mount(mesh: ShadedMesh, layer: 'low' | 'high', blend: 'add' | 'normal' = 'add') {
    mesh.mesh.blendMode = blend;
    this.live.add(mesh);
    this[layer].addChild(mesh.mesh);
    return () => { if (this.live.delete(mesh)) mesh.destroy(); };
  }

  beam(a: Point, b: Point, ink: Rgb, width: number, layer: 'low' | 'high' = 'low'): Beam {
    const length = Math.max(1, Math.hypot(b.x - a.x, b.y - a.y));
    const nx = (-(b.y - a.y) / length) * width, ny = ((b.x - a.x) / length) * width;
    const geometry = new Geometry({
      attributes: {
        aPosition: new Float32Array([a.x + nx, a.y + ny, b.x + nx, b.y + ny, b.x - nx, b.y - ny, a.x - nx, a.y - ny]),
        aUV: new Float32Array([0, -1, 1, -1, 1, 1, 0, 1]),
      },
      indexBuffer: new Uint32Array([0, 1, 2, 0, 2, 3]),
    });
    const m = new ShadedMesh(PROGRAMS.beam, geometry, { uInk: v3(...ink), uHead: f(), uTail: f(), uPower: f(1), uLength: f(length), uTime: f() });
    const end = this.mount(m, layer);
    return {
      end,
      get head() { return m.u.uHead; }, set head(v) { m.u.uHead = v; },
      get tail() { return m.u.uTail; }, set tail(v) { m.u.uTail = v; },
      get power() { return m.u.uPower; }, set power(v) { m.u.uPower = v; },
    };
  }

  /** Shock ring that grows to `reach` units. */
  ring(at: Point, ink: Rgb, reach: number, dur: number, power = 1.4) {
    const m = new ShadedMesh(PROGRAMS.ring, quad(at.x - reach, at.y - reach, at.x + reach, at.y + reach, [-1, -1, 1, 1]),
      { uInk: v3(...ink), uRadius: f(), uWidth: f(0.07), uPower: f(power) });
    const end = this.mount(m, 'low');
    void this.timeline.tween(dur, (k) => {
      m.u.uRadius = k * 0.88; m.u.uPower = power * (1 - k) ** 1.2; m.u.uWidth = 0.09 - 0.05 * k;
    }, ease.outCubic).then(end);
  }

  /** The eclipse's corona; stays lit until `end`. */
  corona(at: Point, ink: Rgb, radius: number): Corona {
    const r = radius * 3.2;
    const m = new ShadedMesh(PROGRAMS.corona, quad(at.x - r, at.y - r, at.x + r, at.y + r, [-1, -1, 1, 1]),
      { uInk: v3(...ink), uOpen: f(1), uPower: f(0), uTime: f() });
    // Normal blending: the disc darkens the board and the corona, with zero alpha, only adds light.
    const end = this.mount(m, 'low', 'normal');
    return {
      end,
      get open() { return m.u.uOpen; }, set open(v) { m.u.uOpen = v; },
      get power() { return m.u.uPower; }, set power(v) { m.u.uPower = v; },
    };
  }

  /** One faded specimen of each effect, so the graphics card compiles everything before the first move. */
  warm() {
    const o = { x: 0, y: 0 };
    this.beam(o, { x: 10, y: 0 }, [0, 0, 0], 1).power = 0;
    this.ring(o, [0, 0, 0], 1, 0.01, 0);
    this.corona(o, [0, 0, 0], 1);
  }

  clear() {
    for (const m of this.live) m.destroy();
    this.live.clear();
    this.particles.clear();
  }

  update(dt: number) {
    for (const m of this.live) if ('uTime' in m.u) m.u.uTime = this.timeline.now;
    this.particles.update(dt);
  }
}
