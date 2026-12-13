import { Container } from 'pixi.js';
import { fileOf, rankOf, type Piece, type Square } from '../core/types';
import { CELL, type Orientation, type Point } from './geometry';
import { ShadedMesh, f, quad, v2, v4 } from './gpu';
import type { Rgb } from './palette';
import type { PieceLayer, PieceView } from './pieces';
import { PROGRAMS } from './shaders';

/** Amber for the plans of the side at this computer, cold blue for the opponent's. Below the point where the scene glows. */
const OWN: Rgb = [0.62, 0.19, 0.008], RIVAL: Rgb = [0.03, 0.13, 0.5];
const ARROW = 0, RING = 1, SQUARE = 2, TINT = 3;
const FADE = 0.1;

export interface Arrow { from: Square; to: Square; rival: boolean }
/** Premove: origin and destination squares and the piece shown translucent at the destination. */
export interface Plan { from: Square; to: Square; ghost: Piece | 0 }

interface Stroke { mesh: ShadedMesh; age: number; power: number }

/** Knight's jump: the arrow turns, along the long side first. */
export function elbow(from: Square, to: Square): [number, number] | null {
  const df = fileOf(to) - fileOf(from), dr = rankOf(to) - rankOf(from);
  if (Math.abs(df * dr) !== 2) return null;
  return Math.abs(dr) === 2 ? [fileOf(from), rankOf(to)] : [fileOf(to), rankOf(from)];
}

/** What the player scribbles over the board. It does not change the game. */
export class Sketch {
  /** Under the pieces. */
  readonly low = new Container();
  /** Over the pieces. */
  readonly high = new Container();
  arrows: Arrow[] = [];
  plan: Plan | null = null;
  private tint: { squares: Square[]; ink: Rgb } | null = null;
  private draft: Arrow | null = null;
  private strokes = new Map<string, Stroke>();
  private ghost: PieceView | null = null;

  constructor(private readonly orientation: Orientation, private readonly pieces: PieceLayer) {}

  get empty() { return this.arrows.length === 0; }

  /** Whose plan leaves an empty square: it continues the arrow that reaches it. */
  continues(sq: Square) { return this.arrows.findLast((a) => a.to === sq && a.from !== sq)?.rival ?? false; }

  preview(a: Arrow | null) { this.draft = a && a.from !== a.to ? a : null; this.sync(); }

  /** Draws, or erases if it already exists. Origin equal to destination marks the square. */
  toggle(a: Arrow) {
    const i = this.arrows.findIndex((b) => b.from === a.from && b.to === a.to);
    if (i >= 0) this.arrows.splice(i, 1); else this.arrows.push(a);
    this.sync();
  }

  clear() { this.arrows = []; this.draft = null; this.sync(); }

  /** Squares tinted with the color of the last move's rating. */
  setTint(squares: Square[], ink: Rgb | null) { this.tint = ink && { squares, ink }; this.sync(); }

  setPlan(p: Plan | null) {
    this.plan = p;
    this.place();
    this.sync();
  }

  /** The board turned: everything is redrawn in its new place. */
  layout() {
    for (const s of this.strokes.values()) s.mesh.destroy();
    this.strokes.clear();
    this.place();
    this.sync();
  }

  private place() {
    if (this.ghost) this.pieces.remove(this.ghost);
    this.ghost = null;
    if (!this.plan?.ghost) return;
    const c = this.orientation.center(this.plan.to);
    this.ghost = this.pieces.add(this.plan.ghost, c.x, c.y);
    this.ghost.alpha = 0.5;
  }

  /** Makes the drawings on screen match the list. */
  private sync() {
    const want = new Map<string, () => Stroke>();
    const { tint } = this;
    if (tint) for (const sq of tint.squares) want.set(`tint-${sq}-${tint.ink}`, () => this.shape(TINT, this.orientation.center(sq), tint.ink, 0.5));
    for (const a of this.draft ? [...this.arrows, this.draft] : this.arrows) {
      want.set(`${a.from}-${a.to}-${a.rival}`, () => this.draw(a));
    }
    if (this.plan) for (const sq of [this.plan.from, this.plan.to]) want.set(`plan-${sq}`, () => this.shape(SQUARE, this.orientation.center(sq), OWN, 0.9));
    for (const [key, s] of this.strokes) if (!want.has(key)) { s.mesh.destroy(); this.strokes.delete(key); }
    for (const [key, make] of want) if (!this.strokes.has(key)) this.strokes.set(key, make());
  }

  private draw(a: Arrow): Stroke {
    const ink = a.rival ? RIVAL : OWN;
    const start = this.orientation.center(a.from), end = this.orientation.center(a.to);
    if (a.from === a.to) return this.shape(RING, start, ink, 0.95);
    const bend = elbow(a.from, a.to);
    const corner = bend ? this.orientation.center(bend[1] * 8 + bend[0]) : { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
    const len = Math.hypot(corner.x - start.x, corner.y - start.y);
    // Starts at the piece's edge, not its center, so as not to hide it.
    const out = CELL * 0.3 / len;
    const tail = { x: start.x + (corner.x - start.x) * out, y: start.y + (corner.y - start.y) * out };
    return this.mount(this.high, ARROW, [tail, corner, end], ink, 0.84);
  }

  private shape(kind: number, at: Point, ink: Rgb, power: number) { return this.mount(this.low, kind, [at, at, at], ink, power); }

  private mount(layer: Container, kind: number, [a, b, c]: Point[], ink: Rgb, power: number): Stroke {
    const pad = CELL * 0.52, xs = [a.x, b.x, c.x], ys = [a.y, b.y, c.y];
    const mesh = new ShadedMesh(PROGRAMS.sketch, quad(Math.min(...xs) - pad, Math.min(...ys) - pad, Math.max(...xs) + pad, Math.max(...ys) + pad),
      { uA: v2(a.x, a.y), uB: v2(b.x, b.y), uC: v2(c.x, c.y), uInk: v4(...ink, 0), uKind: f(kind) });
    layer.addChild(mesh.mesh);
    return { mesh, age: 0, power };
  }

  /** Compiles the shader before its first use. */
  warm() { this.toggle({ from: 0, to: 9, rival: false }); }

  update(dt: number) {
    for (const s of this.strokes.values()) {
      s.age += dt;
      (s.mesh.u.uInk as Float32Array)[3] = s.power * Math.min(1, s.age / FADE);
    }
  }
}
