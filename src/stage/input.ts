import type { Target } from '../core/premove';
import type { Square } from '../core/types';
import type { BoardView } from './board';
import type { Camera } from './camera';
import type { Director } from './director';
import type { Orientation, Point } from './geometry';
import type { PieceView } from './pieces';
import type { Sketch } from './sketch';
import { approach, type Timeline } from './timeline';

/** What the stage needs to know about the game to handle clicks and drags. */
export interface InputRules {
  canGrab(sq: Square): boolean;
  targets(sq: Square): Target[];
  attempt(from: Square, to: Square, dropped: boolean): void;
  /** Takes back the premove; `false` if there was none. */
  withdraw(): boolean;
  /** Does the piece on this square belong to the opponent? `null` when there is no piece. */
  rival(sq: Square): boolean | null;
  /** Can arrows be drawn now? */
  canSketch(): boolean;
}

const DRAG_THRESHOLD = 6;

export class BoardInput {
  rules: InputRules | null = null;
  showHints = true;
  private selected: Square | null = null;
  private drag: { sq: Square; view: PieceView; start: Point; pointer: Point; active: boolean; wasSelected: boolean } | null = null;
  /** Arrow in progress with the right button. `moved`: it already left its origin square. */
  private pen: { from: Square; rival: boolean; moved: boolean } | null = null;

  constructor(
    private readonly canvas: HTMLElement, private readonly camera: Camera, private readonly orientation: Orientation,
    private readonly board: BoardView, private readonly director: Director, private readonly timeline: Timeline,
    private readonly sketch: Sketch,
  ) {
    canvas.addEventListener('pointerdown', (e) => { if (e.button === 0) this.down(e); else if (e.button === 2) this.penDown(e); else this.cancel(); });
    canvas.addEventListener('pointermove', (e) => this.hover(e));
    canvas.addEventListener('pointerup', (e) => (this.pen ? this.penUp(e) : this.up(e)));
    canvas.addEventListener('pointercancel', () => this.cancel());
    // The release of the button can get lost (another window in front, Alt+Tab): the piece in hand goes back to its square.
    const lost = () => { if (this.drag || this.pen) this.cancel(); };
    canvas.addEventListener('lostpointercapture', lost);
    window.addEventListener('blur', lost);
    canvas.addEventListener('pointerleave', () => { if (!this.drag) this.board.setHint('hover', []); });
    canvas.addEventListener('contextmenu', (e) => { e.preventDefault(); if (this.drag) this.cancel(); });
  }

  private point(e: PointerEvent): Point {
    const r = this.canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }
  private square(e: PointerEvent) { return this.orientation.squareAt(this.camera.toWorld(this.point(e))); }

  private select(sq: Square | null) {
    this.selected = sq;
    const t = sq === null || !this.rules ? [] : this.rules.targets(sq);
    this.board.setHint('selected', sq === null ? [] : [sq]);
    this.board.setHint('quiet', this.showHints ? t.filter((m) => !m.capture && !m.quiet).map((m) => m.to) : []);
    this.board.setHint('capture', this.showHints ? t.filter((m) => m.capture).map((m) => m.to) : []);
  }

  /** Lets go of everything: used on pause, at the end of the game and when the position changes. */
  cancel() {
    const d = this.drag;
    this.drag = null;
    if (this.pen) { this.pen = null; this.sketch.preview(null); }
    if (d?.active && this.director.at.get(d.sq) === d.view) void this.director.glide(d.view, this.orientation.center(d.sq), 0.16, 0);
    this.select(null);
  }

  /** The position changed under the hand: keeps the chosen piece if it can still move. */
  refresh() {
    if (this.selected === null) return;
    if (this.rules?.canGrab(this.selected)) this.select(this.selected); else this.cancel();
  }

  // ─── Arrows ────────────────────────────────────────────────────────────

  private penDown(e: PointerEvent) {
    const sq = this.square(e);
    if (sq === null || !this.rules?.canSketch()) return this.cancel();
    this.pen = { from: sq, rival: this.rules.rival(sq) ?? this.sketch.continues(sq), moved: false };
    this.canvas.setPointerCapture(e.pointerId);
    this.canvas.style.cursor = 'crosshair';
    this.board.setHint('hover', [sq]);
  }

  private penMove(e: PointerEvent) {
    const pen = this.pen!, sq = this.square(e);
    if (sq !== pen.from) pen.moved = true;
    this.board.setHint('hover', sq === null ? [] : [sq]);
    this.sketch.preview(sq === null ? null : { from: pen.from, to: sq, rival: pen.rival });
  }

  private penUp(e: PointerEvent) {
    const pen = this.pen!, sq = this.square(e);
    this.pen = null;
    this.sketch.preview(null);
    this.hover(e);
    if (!this.rules?.canSketch() || sq === null) return;
    if (sq !== pen.from) return this.sketch.toggle({ from: pen.from, to: sq, rival: pen.rival });
    // Going back to the origin square gives up the arrow. A still click cancels whatever is in progress or marks the square.
    if (pen.moved) return;
    if (this.selected !== null) return this.select(null);
    if (!this.rules.withdraw()) this.sketch.toggle({ from: sq, to: sq, rival: pen.rival });
  }

  // ─── Pieces ────────────────────────────────────────────────────────────

  private down(e: PointerEvent) {
    // Still holding a piece: its release never arrived, or this is a second finger.
    if (this.drag) this.cancel();
    const sq = this.square(e);
    const drawn = !this.sketch.empty;
    this.sketch.clear();
    if (!this.rules || sq === null) return this.select(null);
    if (this.rules.canGrab(sq)) {
      if (this.selected !== sq) this.director.picked(sq);
      const view = this.director.at.get(sq);
      // The scene bringing this piece here is still queued: it can be clicked, not dragged.
      if (!view) return this.select(this.selected === sq ? null : sq);
      const p = this.point(e);
      this.drag = { sq, view, start: p, pointer: p, active: false, wasSelected: this.selected === sq };
      this.canvas.setPointerCapture(e.pointerId);
      this.select(sq);
      return;
    }
    if (this.selected !== null) this.commit(this.selected, sq, false);
    // Click on empty space: first clears the arrows; without any, gives up the premove.
    else if (!drawn) this.rules.withdraw();
  }

  private hover(e: PointerEvent) {
    if (this.drag && !e.buttons) this.cancel();
    if (this.pen) return this.penMove(e);
    const sq = this.square(e);
    const d = this.drag;
    if (d) {
      d.pointer = this.point(e);
      if (!d.active && Math.hypot(d.pointer.x - d.start.x, d.pointer.y - d.start.y) > DRAG_THRESHOLD) {
        d.active = true;
        this.director.lifted(d.view);
      }
    }
    const usable = sq !== null && !!this.rules
      && (this.rules.canGrab(sq) || (this.selected !== null && this.rules.targets(this.selected).some((t) => t.to === sq)));
    this.canvas.style.cursor = d?.active ? 'grabbing' : usable ? 'pointer' : 'default';
    this.board.setHint('hover', usable || d?.active ? (sq === null ? [] : [sq]) : []);
  }

  private up(e: PointerEvent) {
    const d = this.drag;
    if (!d) return;
    this.drag = null;
    const sq = this.square(e);
    if (!d.active) { if (d.wasSelected) this.select(null); return; }
    if (sq === null || sq === d.sq) {
      void this.director.glide(d.view, this.orientation.center(d.sq), 0.14, 0);
      return;
    }
    this.commit(d.sq, sq, true);
  }

  private commit(from: Square, to: Square, dropped: boolean) {
    const rules = this.rules!;
    const view = this.director.at.get(from);
    const legal = rules.targets(from).some((t) => t.to === to);
    this.select(null);
    if (legal) return rules.attempt(from, to, dropped);
    if (dropped && view) void this.director.glide(view, this.orientation.center(from), 0.2, 0).then(() => this.director.illegal(from));
    else this.director.illegal(from);
  }

  /** The piece in the player's hand. */
  get held() { return this.drag?.active ? this.drag.view : null; }

  update(dt: number) {
    const d = this.drag;
    if (!d?.active) return;
    if (this.director.at.get(d.sq) !== d.view) { this.drag = null; return; }
    const p = this.camera.toWorld(d.pointer), v = d.view;
    const rate = 30 * Math.min(1, this.timeline.hurry);
    v.x = approach(v.x, p.x, rate, dt);
    v.y = approach(v.y, p.y + 10, rate, dt);
    v.height = approach(v.height, 34, 16, dt);
  }
}
