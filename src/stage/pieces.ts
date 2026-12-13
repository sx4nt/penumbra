import { Container, Geometry, type UniformGroup } from 'pixi.js';
import { SKINS, SURFACES, DEFAULT_SKIN, type SkinId } from '../skins/catalog';
import { WHITE, colorOf, typeOf, type Color, type Piece, type PieceType } from '../core/types';
import { ShadedMesh, f, quad, v2, v3, v4 } from './gpu';
import { INK, type Rgb } from './palette';
import { carve, type Relief } from './relief';
import { Pose } from './pose';
import { PROGRAMS } from './shaders';
import type { Form } from './silhouettes';
import { approach } from './timeline';

/** Uniforms that describe what the piece is made of. */
function material(skin: SkinId, piece: Piece) {
  const m = SKINS[skin].sides[colorOf(piece)];
  return {
    uSkin: v4(...m.color, m.shine), uRim: v4(...m.rim, 1), uTone: v4(...m.tone, m.depth),
    // The type shifts the pattern: two different pieces never carry the same vein.
    uMat: v4(SURFACES.indexOf(m.surface), 0, m.gloss, typeOf(piece) * 3.7),
  };
}
/** Half the side at which the texture cell is drawn; slightly larger than the square. */
const R = 55;
/** Raises the piece a little to center it on the square. */
const LIFT = -1;

export class ReliefLibrary {
  private cache = new Map<string, Relief>();
  get(t: PieceType, form: Form = 'stencil'): Relief {
    const key = `${form}-${t}`;
    let r = this.cache.get(key);
    if (!r) this.cache.set(key, (r = carve(t, form)));
    return r;
  }
}

export class PieceView extends Pose {
  readonly shadow: ShadedMesh;
  readonly body: ShadedMesh;
  alpha = 1;
  dissolve = 0;
  dissolveInk: Rgb = INK.ivory;
  flash = 0;
  flashInk: Rgb = INK.ivory;
  /** Light coming out of the cuts (turn indicator). */
  inner = 0;
  innerInk: Rgb = INK.ivory;
  /** How much recent motion blurs the piece; 0 turns it off. */
  blur = 0;
  private innerNow = 0;
  private px = 0;
  private py = 0;

  constructor(readonly piece: Piece, library: ReliefLibrary, lights: UniformGroup, readonly skin: SkinId = DEFAULT_SKIN) {
    super();
    const relief = library.get(typeOf(piece), SKINS[skin].form);
    const cell = () => quad(-R, -R + LIFT, R, R + LIFT);
    this.shadow = new ShadedMesh(PROGRAMS.shadow, cell(), { uPose: v4(0, 0, 0, 1), uDark: f(0.5) }, { uShadow: relief.shadow });
    this.body = new ShadedMesh(PROGRAMS.piece, cell(), {
      uPose: v4(0, 0, 0, 1), ...material(skin, piece), uInner: v3(), uFlash: v4(), uDissolve: v4(), uBlur: v2(),
    }, { uRelief: relief.source }, { lights });
  }

  override place(x: number, y: number) { super.place(x, y); this.px = x; this.py = y; }

  update(dt: number, lightX: number, lightY: number) {
    const { body, shadow } = this;
    const s = this.scale * (1 + this.height / 420);
    body.set('uPose', this.x + this.sway, this.y - this.height * 0.28, this.angle, s);
    (body.u.uRim as Float32Array)[3] = this.alpha;
    this.innerNow = approach(this.innerNow, this.inner, 7, dt);
    const n = this.innerNow, i = this.innerInk, fl = this.flashInk;
    body.set('uInner', i[0] * n, i[1] * n, i[2] * n);
    body.set('uFlash', fl[0] * 1.5, fl[1] * 1.5, fl[2] * 1.5, this.flash);
    body.set('uDissolve', ...this.dissolveInk, this.dissolve);

    const vx = this.x - this.px, vy = this.y - this.py;
    this.px = this.x; this.py = this.y;
    const c = Math.cos(-this.angle), m = Math.sin(-this.angle);
    const k = (this.blur * 0.8) / 100;
    const len = Math.hypot(vx, vy) * k, cap = len > 0.22 ? 0.22 / len : 1;
    body.set('uBlur', (vx * c - vy * m) * k * cap, (vx * m + vy * c) * k * cap);

    // Shadow opposite the main light: farther and fainter the higher the piece.
    const dx = this.x - lightX, dy = this.y - lightY, d = Math.hypot(dx, dy, 420);
    const reach = 11 + this.height * 0.85;
    shadow.set('uPose', this.x + this.sway + (dx / d) * reach, this.y + (dy / d) * reach + 3, this.angle, s * 1.04);
    shadow.u.uDark = (0.78 / (1 + this.height / 70)) * this.alpha * (1 - this.dissolve);
  }

  destroy() { this.body.destroy(); this.shadow.destroy(); }
}

/** The captured piece, broken into triangles that stay under the same lighting. */
class Shards {
  static readonly LIFE = 1.15;
  readonly mesh: ShadedMesh;
  private age = 0;

  constructor(view: PieceView, library: ReliefLibrary, lights: UniformGroup, push: [number, number], ink: Rgb, cells: number) {
    const relief = library.get(typeOf(view.piece), SKINS[view.skin].form);
    const pos: number[] = [], uv: number[] = [], center: number[] = [], rand: number[] = [];
    const wobble = Array.from({ length: (cells + 1) ** 2 * 2 }, () => (Math.random() - 0.5) * 0.8);
    const node = (i: number, j: number): [number, number] => {
      const inside = i > 0 && j > 0 && i < cells && j < cells ? 1 : 0;
      const at = (i * (cells + 1) + j) * 2;
      return [(i + wobble[at] * inside) / cells, (j + wobble[at + 1] * inside) / cells];
    };
    for (let i = 0; i < cells; i++) {
      for (let j = 0; j < cells; j++) {
        const a = node(i, j), b = node(i + 1, j), c = node(i + 1, j + 1), d = node(i, j + 1);
        for (const tri of (i + j) % 2 ? [[a, b, c], [a, c, d]] : [[a, b, d], [b, c, d]]) {
          const cu = (tri[0][0] + tri[1][0] + tri[2][0]) / 3, cv = (tri[0][1] + tri[1][1] + tri[2][1]) / 3;
          if (![...tri, [cu, cv]].some(([u, v]) => relief.covers(u, v))) continue;
          const r = [Math.random(), Math.random(), Math.random(), Math.random()];
          for (const [u, v] of tri) {
            pos.push((u - 0.5) * 2 * R, (v - 0.5) * 2 * R + LIFT);
            uv.push(u, v);
            center.push((cu - 0.5) * 2 * R, (cv - 0.5) * 2 * R + LIFT);
            rand.push(...r);
          }
        }
      }
    }
    const geometry = new Geometry({
      attributes: {
        aPosition: new Float32Array(pos), aUV: new Float32Array(uv),
        aCenter: { buffer: new Float32Array(center), format: 'float32x2' },
        aRand: { buffer: new Float32Array(rand), format: 'float32x4' },
      },
      indexBuffer: Uint32Array.from({ length: pos.length / 2 }, (_, i) => i),
    });
    this.mesh = new ShadedMesh(PROGRAMS.shards, geometry, {
      uPose: v4(view.x + view.sway, view.y, view.angle, view.scale), ...material(view.skin, view.piece), uInner: v3(...ink),
      uFlash: v4(ink[0] * 3, ink[1] * 3, ink[2] * 3, 0.9), uDissolve: v4(), uBlur: v2(), uPush: v2(...push), uAge: f(),
    }, { uRelief: relief.source }, { lights });
  }

  /** Returns `false` when finished. */
  update(dt: number): boolean {
    this.age += dt;
    this.mesh.u.uAge = this.age;
    (this.mesh.u.uFlash as Float32Array)[3] = Math.max(0, 0.9 - this.age * 5);
    return this.age < Shards.LIFE;
  }
}

export class PieceLayer {
  readonly shadows = new Container();
  readonly bodies = new Container();
  readonly views = new Set<PieceView>();
  private readonly shards = new Set<Shards>();
  /** Skin worn by each side. */
  wear: readonly [SkinId, SkinId] = [DEFAULT_SKIN, DEFAULT_SKIN];
  private time = 0;

  constructor(private readonly library: ReliefLibrary, private readonly lights: UniformGroup) {}

  add(piece: Piece, x: number, y: number, skin = this.wear[colorOf(piece)]): PieceView {
    const v = new PieceView(piece, this.library, this.lights, skin);
    v.place(x, y);
    this.views.add(v);
    this.toFront(v);
    return v;
  }

  remove(v: PieceView) { if (this.views.delete(v)) v.destroy(); }
  toFront(v: PieceView) { this.shadows.addChild(v.shadow.mesh); this.bodies.addChild(v.body.mesh); }

  shatter(v: PieceView, push: [number, number], ink: Rgb, cells: number) {
    const s = new Shards(v, this.library, this.lights, push, ink, cells);
    this.shards.add(s);
    this.bodies.addChild(s.mesh.mesh);
    this.remove(v);
  }

  /** Lights the cuts of the pieces of the side to move. */
  setTurn(c: Color | null) {
    for (const v of this.views) {
      v.inner = colorOf(v.piece) === c ? 1 : 0;
      // Over pale bone only a warmer, more saturated light shows.
      v.innerInk = c === WHITE ? INK.lamp : INK.ivory;
    }
  }

  clear() {
    for (const v of [...this.views]) this.remove(v);
    for (const s of this.shards) s.mesh.destroy();
    this.shards.clear();
  }

  update(dt: number, lightX: number, lightY: number) {
    this.time += dt;
    for (const v of this.views) { v.body.u.uMat[1] = this.time; v.update(dt, lightX, lightY); }
    for (const s of [...this.shards]) if (!s.update(dt)) { this.shards.delete(s); s.mesh.destroy(); }
  }
}
