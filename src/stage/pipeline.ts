import { RenderTexture, type Container, type WebGLRenderer } from 'pixi.js';
import { ShadedMesh, f, quad, v2, v3, v4, v4array } from './gpu';
import { PROGRAMS } from './shaders';

/** Image adjustments that the director animates. */
export interface Grade {
  exposure: number; desaturate: number; vignette: number; aberration: number; grain: number; bloom: number;
  tint: [number, number, number];
}
export interface Shock { u: number; v: number; radius: number; force: number }

const MAX_SHOCKS = 3;

/** Floating-point scene → chained glow → final composition. */
export class Pipeline {
  readonly grade: Grade = { exposure: 1, desaturate: 0, vignette: 0.55, aberration: 0.0015, grain: 0.018, bloom: 0.9, tint: [0, 0, 0] };
  readonly shocks = new Set<Shock>();
  readonly invert = { u: 0.5, v: 0.5, radius: 0, amount: 0 };
  private scene: RenderTexture | null = null;
  private down: RenderTexture[] = [];
  private up: RenderTexture[] = [];
  private downPass: ShadedMesh[] = [];
  private upPass: ShadedMesh[] = [];
  private final!: ShadedMesh;
  private levels = 0;
  private width = 0;
  private height = 0;

  constructor(private readonly renderer: WebGLRenderer) {}

  /** `levels` = number of glow steps; 0 turns it off. */
  resize(width: number, height: number, levels: number) {
    width = Math.max(64, Math.round(width)); height = Math.max(64, Math.round(height));
    if (this.scene && width === this.width && height === this.height && levels === this.levels) return;
    this.dispose();
    this.width = width; this.height = height; this.levels = levels;
    const rt = (w: number, h: number) => RenderTexture.create({
      width: w, height: h, format: 'rgba16float', scaleMode: 'linear', addressMode: 'clamp-to-edge',
    } as any);
    const full = () => quad(-1, -1, 1, 1);
    this.scene = rt(width, height);
    let src = this.scene;
    for (let i = 0; i < levels; i++) {
      const t = rt(Math.max(2, width >> (i + 1)), Math.max(2, height >> (i + 1)));
      this.downPass.push(new ShadedMesh(PROGRAMS.down, full(),
        { uTexel: v2(1 / src.width, 1 / src.height), uThreshold: f(i === 0 ? 0.95 : 0) }, { uSrc: src.source }));
      this.down.push(t);
      src = t;
    }
    for (let i = levels - 2; i >= 0; i--) {
      const base = this.down[i];
      const t = rt(base.width, base.height);
      this.upPass.push(new ShadedMesh(PROGRAMS.up, full(),
        { uTexel: v2(1 / src.width, 1 / src.height), uSpread: f(0.85) }, { uSrc: src.source, uBase: base.source }));
      this.up.push(t);
      src = t;
    }
    this.final = new ShadedMesh(PROGRAMS.final, full(), {
      uShock: v4array(MAX_SHOCKS), uInvert: v4(), uTint: v3(), uGrade: v4(), uMisc: v4(),
    }, { uScene: this.scene.source, uBloom: src.source });
  }

  render(root: Container, time: number) {
    // Window still without a size: nothing to draw.
    if (!this.scene) return;
    const { renderer, grade: g, final, invert } = this;
    renderer.render({ container: root, target: this.scene, clear: true, clearColor: [0, 0, 0, 1] });
    this.downPass.forEach((p, i) => renderer.render({ container: p.mesh, target: this.down[i], clear: true }));
    this.upPass.forEach((p, i) => renderer.render({ container: p.mesh, target: this.up[i], clear: true }));
    const shock = final.u.uShock as Float32Array;
    shock.fill(0);
    [...this.shocks].slice(-MAX_SHOCKS).forEach((s, i) => shock.set([s.u, s.v, s.radius, s.force], i * 4));
    final.set('uInvert', invert.u, invert.v, invert.radius, invert.amount);
    final.set('uTint', ...g.tint);
    final.set('uGrade', g.exposure, g.desaturate, g.vignette, g.aberration);
    final.set('uMisc', this.width / this.height, time, g.grain, this.levels ? g.bloom : 0);
    renderer.render({ container: final.mesh, clear: true });
  }

  private dispose() {
    if (!this.scene) return;
    // Resources leave the materials before the textures are destroyed.
    for (const p of [...this.downPass, ...this.upPass, this.final]) p.destroy();
    for (const t of [this.scene, ...this.down, ...this.up]) t.destroy(true);
    this.scene = null;
    this.down = []; this.up = []; this.downPass = []; this.upPass = [];
  }
}
