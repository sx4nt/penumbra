import { BufferImageSource, Container, Text, type UniformGroup } from 'pixi.js';
import type { Square } from '../core/types';
import { CELL, HALF, type Orientation } from './geometry';
import { ShadedMesh, f, quad, v3 } from './gpu';
import { INK, type Rgb } from './palette';
import { PROGRAMS } from './shaders';
import { approach, clamp } from './timeline';

const grid = () => new BufferImageSource({
  resource: new Uint8Array(256), width: 8, height: 8, format: 'rgba8unorm',
  alphaMode: 'no-premultiply-alpha', scaleMode: 'linear', addressMode: 'clamp-to-edge',
});

type Hint = 'quiet' | 'capture' | 'hover' | 'selected';
const HINT_CHANNEL: Record<Hint, number> = { quiet: 0, capture: 1, hover: 2, selected: 3 };

/** Board: a single drawing whose state is two 8x8 grids animated per square. */
export class BoardView {
  readonly container = new Container();
  private readonly glowTex = grid();
  private readonly hintTex = grid();
  private readonly surface: ShadedMesh;
  private readonly glow = new Float32Array(64 * 3);
  private readonly fade = new Float32Array(64).fill(3);
  private readonly mark = new Float32Array(64);
  private readonly markTarget = new Float32Array(64);
  private readonly hint = new Float32Array(64 * 4);
  private readonly hintTarget = new Float32Array(64 * 4);
  private readonly labels: { text: Text; index: number; axis: 'file' | 'rank' }[] = [];

  constructor(lights: UniformGroup, private readonly orientation: Orientation) {
    this.surface = new ShadedMesh(PROGRAMS.board, quad(-4200, -2600, 4200, 2600),
      { uGround: f(1), uHintInk: v3(...INK.ivory) }, { uGlow: this.glowTex, uHints: this.hintTex }, { lights });
    this.container.addChild(this.surface.mesh);
    for (let i = 0; i < 8; i++) {
      for (const axis of ['file', 'rank'] as const) {
        const text = new Text({
          text: axis === 'file' ? 'abcdefgh'[i] : String(i + 1), resolution: 4, anchor: 0.5,
          style: { fontFamily: 'Archivo Variable', fontSize: 16, fontWeight: '600', fill: 0xffffff },
        });
        text.tint = 0x8d887d;
        this.labels.push({ text, index: i, axis });
        this.container.addChild(text);
      }
    }
    this.layoutLabels();
  }

  layoutLabels() {
    for (const { text, index, axis } of this.labels) {
      const along = (this.orientation.flipped ? 7 - index : index) - 3.5;
      if (axis === 'file') text.position.set(along * CELL, HALF + 16);
      else text.position.set(-HALF - 16, -along * CELL);
    }
  }

  set labelsVisible(v: boolean) { for (const l of this.labels) l.text.visible = v; }
  /** The letters receive no light; the director darkens them along with the room. */
  set labelLight(v: number) { for (const l of this.labels) l.text.alpha = clamp(v); }

  private index(s: Square) { const { col, row } = this.orientation.cell(s); return row * 8 + col; }

  /** Lights a square; the glow decays at the rate `fade` (per second). */
  flash(s: Square, color: Rgb, power = 1, fade = 2.6) {
    const i = this.index(s);
    for (let c = 0; c < 3; c++) this.glow[i * 3 + c] = Math.max(this.glow[i * 3 + c], color[c] * power);
    this.fade[i] = fade;
  }

  setMarks(squares: Square[]) {
    this.markTarget.fill(0);
    for (const s of squares) this.markTarget[this.index(s)] = 1;
  }

  setHint(kind: Hint, squares: Square[]) {
    const c = HINT_CHANNEL[kind];
    for (let i = 0; i < 64; i++) this.hintTarget[i * 4 + c] = 0;
    for (const s of squares) this.hintTarget[this.index(s) * 4 + c] = 1;
  }

  clear() { for (const a of [this.glow, this.mark, this.markTarget, this.hint, this.hintTarget]) a.fill(0); }

  update(dt: number) {
    const g = this.glowTex.resource as Uint8Array, h = this.hintTex.resource as Uint8Array;
    for (let i = 0; i < 64; i++) {
      const k = Math.exp(-this.fade[i] * dt);
      for (let c = 0; c < 3; c++) {
        this.glow[i * 3 + c] *= k;
        g[i * 4 + c] = Math.sqrt(clamp(this.glow[i * 3 + c] / 4)) * 255;
      }
      this.mark[i] = approach(this.mark[i], this.markTarget[i], 9, dt);
      g[i * 4 + 3] = this.mark[i] * 255;
      for (let c = 0; c < 4; c++) {
        const j = i * 4 + c;
        this.hint[j] = approach(this.hint[j], this.hintTarget[j], 18, dt);
        h[j] = this.hint[j] * 255;
      }
    }
    this.glowTex.update();
    this.hintTex.update();
  }
}
