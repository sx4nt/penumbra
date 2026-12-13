import type { MoveRecord, Outcome } from '../core/game';
import { KING, colorOf, makePiece, other, typeOf, type Color, type Piece, type Square } from '../core/types';
import type { BoardView } from './board';
import type { Camera } from './camera';
import { MOODS, type Climate } from './climate';
import { dramaOf } from './drama';
import type { Corona, Effects } from './fx';
import { HALF, squaresAlong, type Orientation, type Point } from './geometry';
import type { Light, LightRig } from './light';
import { INK, scaleRgb, type Rgb } from './palette';
import type { PieceLayer, PieceView } from './pieces';
import type { Pipeline } from './pipeline';
import { ease, lerp, type Timeline } from './timeline';
import { Unboxing } from './unboxing';

export type CueName =
  | 'lift' | 'move' | 'capture' | 'castle' | 'rook' | 'check' | 'doom' | 'mate' | 'fall' | 'promote' | 'crown' | 'brilliant' | 'draw' | 'illegal' | 'deal'
  | 'drop' | 'strain' | 'reveal' | 'marvel';
/** `lead`: seconds until the moment the sound builds up to. */
export interface Cue { name: CueName; power: number; pan: number; lead?: number }

export interface StageSet {
  timeline: Timeline; camera: Camera; climate: Climate; lights: LightRig; fx: Effects; board: BoardView;
  pieces: PieceLayer; pipeline: Pipeline; orientation: Orientation; cue(c: Cue): void;
}

/** Stages the events of the game. Knows no rules: it receives the finished move. */
export class Director {
  readonly at = new Map<Square, PieceView>();
  /** 0 = only the essentials, 1 = everything. */
  intensity = 1;
  readonly shocks = new Set<{ at: Point; radius: number; force: number }>();
  invertAt: Point = { x: 0, y: 0 };
  /** Changes with each new scene; long effects give up once theirs is over. */
  private scene = 0;
  private alarm: { king: PieceView; square: Square; light: Light; born: number } | null = null;
  private corona: Corona | null = null;

  readonly unboxing: Unboxing;

  constructor(private readonly s: StageSet) { this.unboxing = new Unboxing(s, () => this.intensity); }

  private cue(name: CueName, at: Point = { x: 0, y: 0 }, power = 0.5, lead?: number) { this.s.cue({ name, power, pan: at.x / HALF * 0.6, lead }); }
  private center(sq: Square) { return this.s.orientation.center(sq); }
  kingOf(c: Color) { return [...this.at].find(([, v]) => v.piece === makePiece(c, KING)); }

  // ─── Setup ─────────────────────────────────────────────────────────────

  private reset() {
    this.scene++;
    const { fx, lights, pipeline, timeline, board, pieces } = this.s;
    this.calm();
    this.corona?.end();
    this.corona = null;
    fx.clear(); lights.clear(); board.clear(); pieces.clear();
    this.at.clear(); this.shocks.clear(); this.strays.clear();
    pipeline.invert.amount = 0;
    timeline.scale = 1;
  }

  private spawn(sq: Square, piece: Piece): PieceView {
    const c = this.center(sq);
    const v = this.s.pieces.add(piece, c.x, c.y);
    this.at.set(sq, v);
    return v;
  }

  /** Places the pieces without animation. */
  set(position: ArrayLike<Piece>, turn: Color | null) {
    this.reset();
    for (let sq = 0; sq < 64; sq++) if (position[sq]) this.spawn(sq, position[sq]);
    this.setTurn(turn);
  }

  /** Opening: light sweeps the board and the pieces appear where it passes. */
  async deal(position: ArrayLike<Piece>, turn: Color | null) {
    this.set(position, null);
    const { timeline, climate, lights, board } = this.s;
    climate.set({ ...MOODS.rest, ambient: 0.1, key: 0.2 }); climate.cut();
    climate.set(MOODS.rest, 2.4);
    this.cue('deal');
    const sweep = lights.add({ x: -HALF * 1.6, y: 0, z: 130, reach: 620, color: INK.ivory, power: 5 });
    void timeline.tween(1.15, (k) => { sweep.x = lerp(-HALF * 1.6, HALF * 1.6, k); sweep.power = 5 * Math.sin(Math.PI * Math.min(1, k * 1.02)) ** 0.5; }, ease.inOutSine)
      .then(() => lights.remove(sweep));
    await Promise.all([...this.at].map(async ([sq, v]) => {
      v.dissolve = 1; v.dissolveInk = INK.ivory;
      const delay = ((v.x + HALF) / (HALF * 2)) * 0.62 + Math.abs(v.y) / HALF * 0.10;
      await timeline.wait(0.12 + delay);
      board.flash(sq, INK.ivory, 0.35, 5);
      await timeline.tween(0.42, (k) => { v.dissolve = 1 - k; v.height = 26 * (1 - k); }, ease.outQuad);
    }));
    this.setTurn(turn);
  }

  /** Changes the clothes of every piece, in a wave from left to right. */
  async dress() {
    const { timeline, pieces, board } = this.s;
    await Promise.all([...this.at].map(async ([sq, old]) => {
      await timeline.wait(((old.x + HALF) / (HALF * 2)) * 0.26);
      old.dissolveInk = INK.ivory;
      await timeline.tween(0.14, (k) => { old.dissolve = k; }, ease.inQuad);
      pieces.remove(old);
      const v = this.spawn(sq, old.piece);
      v.dissolveInk = INK.ivory;
      board.flash(sq, INK.ivory, 0.3, 5);
      await timeline.tween(0.28, (k) => { v.dissolve = 1 - k; v.height = 16 * (1 - k); }, ease.outQuad);
    }));
  }

  setTurn(c: Color | null) { this.s.pieces.setTurn(c); }

  /** Makes the view match the position: used by undo and as a guarantee after each scene. */
  async reconcile(position: ArrayLike<Piece>, turn: Color | null, marks: Square[] = []) {
    const { timeline, pieces, board } = this.s;
    this.scene++;
    this.calm();
    this.corona?.end();
    this.corona = null;
    const missing: Square[] = [], extra: Square[] = [], stay: Square[] = [];
    for (let sq = 0; sq < 64; sq++) {
      const have = this.at.get(sq)?.piece ?? 0;
      if (have === position[sq]) { if (have) stay.push(sq); continue; }
      if (have) extra.push(sq);
      if (position[sq]) missing.push(sq);
    }
    const loose = extra.map((sq) => { const v = this.at.get(sq)!; this.at.delete(sq); return v; });
    const jobs: Promise<void>[] = [];
    // A king toppled by the ending, or a piece left in the air, stands on its square again.
    for (const sq of stay) {
      const v = this.at.get(sq)!, c = this.center(sq);
      if (v.angle || v.height || Math.hypot(v.x - c.x, v.y - c.y) > 0.5) jobs.push(this.glide(v, c, 0.24, 0));
    }
    for (const sq of missing) {
      const i = loose.findIndex((v) => v.piece === position[sq]);
      if (i >= 0) {
        const [v] = loose.splice(i, 1);
        this.at.set(sq, v);
        pieces.toFront(v);
        jobs.push(this.glide(v, this.center(sq), 0.24));
      } else {
        const v = this.spawn(sq, position[sq]);
        v.dissolve = 1; v.dissolveInk = INK.ash;
        jobs.push(timeline.tween(0.3, (k) => { v.dissolve = 1 - k; }, ease.outQuad));
      }
    }
    for (const v of loose) {
      v.dissolveInk = INK.ash;
      jobs.push(timeline.tween(0.22, (k) => { v.dissolve = k; }, ease.outQuad).then(() => pieces.remove(v)));
    }
    board.setMarks(marks);
    this.setTurn(turn);
    this.s.climate.set(MOODS.rest);
    this.s.camera.rest();
    await Promise.all(jobs);
  }

  async glide(v: PieceView, to: Point, dur: number, lift = 10) {
    const from = { x: v.x, y: v.y }, h = v.height, a = v.angle, mine = v.claim();
    await this.s.timeline.tween(dur, (k) => {
      if (!mine()) return;
      v.x = lerp(from.x, to.x, k); v.y = lerp(from.y, to.y, k);
      v.height = h * (1 - k) + Math.sin(Math.PI * k) * lift;
      v.angle = a * (1 - k);
    }, ease.inOutCubic);
    if (!mine()) return;
    v.place(to.x, to.y);
    v.height = v.angle = 0;
  }

  // ─── Moves ─────────────────────────────────────────────────────────────

  /** Resolves when the pieces are in place; the rest of the scene goes on by itself. */
  async move(r: MoveRecord, dropped: boolean): Promise<void> {
    const scene = ++this.scene;
    const { pieces, board, camera } = this.s;
    this.calm();
    this.s.climate.set(MOODS.rest, 5);
    camera.rest();
    const mover = this.at.get(r.from);
    if (!mover) return;
    const victim = r.captured ? this.at.get(r.capturedSquare) : undefined;
    this.at.delete(r.from);
    if (victim) this.at.delete(r.capturedSquare);
    this.at.set(r.to, mover);
    pieces.toFront(mover);
    board.setMarks([r.from, r.to]);
    this.setTurn(null);

    const drama = dramaOf(r);
    const to = this.center(r.to);
    if (victim) await this.strike(mover, victim, to, drama, dropped);
    else await this.slide(mover, to, drama.arc, dropped, r);
    if (r.promotion) await this.promote(r.to, mover, makePiece(r.color, r.promotion));

    if (scene !== this.scene) return;
    this.setTurn(other(r.color));
    if (r.mate) return;
    if (r.check) void this.check(r, scene);
  }

  private travel(v: PieceView, to: Point) { return Math.hypot(to.x - v.x, to.y - v.y); }

  private async slide(v: PieceView, to: Point, arc: number, dropped: boolean, r: MoveRecord) {
    const { timeline, fx, board, lights } = this.s;
    const from = { x: v.x, y: v.y }, h = v.height, dist = this.travel(v, to), mine = v.claim();
    const dur = dropped ? 0.08 : 0.17 + Math.min(0.24, dist * 0.00048);
    const rook = r.rook && this.at.get(r.rook[0]);
    if (rook && r.rook) {
      this.at.delete(r.rook[0]);
      this.at.set(r.rook[1], rook);
      this.s.pieces.toFront(rook);
    }
    if (!dropped) this.trail(v, to, INK.ivory, 0.55, dur);
    v.blur = 0.55;
    await timeline.tween(dur, (k) => {
      if (!mine()) return;
      v.x = lerp(from.x, to.x, k); v.y = lerp(from.y, to.y, k);
      v.height = h * (1 - k) + Math.sin(Math.PI * k) * (dropped ? 0 : arc);
    }, ease.inOutCubic);
    this.land(v, to, 0.16, mine());
    board.flash(r.to, INK.ivory, 0.42, 4.5);
    this.cue(rook ? 'castle' : 'move', to, 0.3 + typeOf(r.piece) * 0.08);
    if (rook && r.rook) {
      const dest = this.center(r.rook[1]);
      this.trail(rook, dest, INK.ivory, 0.5, 0.3);
      rook.blur = 0.5;
      await this.glide(rook, dest, 0.3, 46);
      this.land(rook, dest, 0.22);
      board.flash(r.rook[1], INK.ivory, 0.5, 4.5);
      this.cue('rook', dest);
      const l = lights.add({ x: (to.x + dest.x) / 2, y: to.y, z: 80, reach: 340, color: INK.ivory, power: 2 });
      this.fadeLight(l, 0.5);
      fx.ring({ x: (to.x + dest.x) / 2, y: to.y }, INK.ivory, 150, 0.5, 0.4);
    }
  }

  private async strike(v: PieceView, victim: PieceView, to: Point, d: { power: number; spin: boolean; arc: number }, dropped: boolean) {
    const { timeline, fx, pieces, camera, lights, climate } = this.s;
    const p = d.power, k1 = this.intensity, scene = this.scene;
    const target = { x: victim.x, y: victim.y };
    const from = { x: v.x, y: v.y }, dist = Math.max(1, this.travel(v, to));
    const dir = { x: (to.x - from.x) / dist, y: (to.y - from.y) / dist };
    const h0 = v.height, mine = v.claim();
    const spin = d.spin && !dropped ? (dir.x >= 0 ? 1 : -1) * Math.PI * 2 : 0;
    const glow = lights.add({ x: v.x, y: v.y, z: 90, reach: 320, color: INK.ember, power: 0 });

    if (!dropped) {
      // Wind-up: the piece gathers momentum before striking.
      const back = 12 + 12 * p;
      await timeline.tween(0.08 + 0.05 * p, (k) => {
        if (!mine()) return;
        v.x = from.x - dir.x * back * k; v.y = from.y - dir.y * back * k;
        v.height = lerp(h0, d.arc, k); v.angle = -spin * 0.04 * k; glow.power = 0.8 * k;
      }, ease.outCubic);
      const start = { x: v.x, y: v.y }, a0 = v.angle;
      const dur = 0.13 + Math.min(0.17, dist * 0.00032) + (spin ? 0.09 : 0);
      this.trail(v, to, INK.ember, 0.8 + 0.5 * p, dur);
      v.blur = 1;
      if (k1 > 0 && p > 0.45) camera.to({ x: to.x * 0.16, y: to.y * 0.16, zoom: 1 + 0.07 * p, angle: dir.x * 0.012 * p }, 7);
      await timeline.tween(dur, (k) => {
        if (!mine()) return;
        v.x = lerp(start.x, to.x, k); v.y = lerp(start.y, to.y, k);
        v.height = d.arc * (1 - k * k); v.angle = lerp(a0, spin, k);
        glow.x = v.x; glow.y = v.y;
      }, spin ? ease.inQuad : ease.inCubic);
      v.angle = 0;
    } else {
      dir.x = dist > 12 ? dir.x : 0; dir.y = dist > 12 ? dir.y : -1;
    }
    if (mine()) { v.place(to.x, to.y); v.height = 0; }
    lights.remove(glow);

    // Impact.
    this.cue('capture', to, p);
    v.flash = 0.85; v.flashInk = INK.ember;
    if (k1 > 0.6) {
      timeline.scale = 0.05;
      await timeline.wait((0.035 + 0.06 * p) * 0.05);
      timeline.scale = 1;
    }
    void timeline.tween(0.2, (k) => { v.flash = 0.85 * (1 - k); });
    const push = 40 + 110 * p;
    pieces.shatter(victim, [dir.x * push, dir.y * push], INK.ember, p > 0.5 ? 8 : 7);
    pieces.toFront(v);
    const aim = Math.atan2(dir.y, dir.x);
    fx.particles.burst({ at: target, count: 26 + 60 * p, ink: INK.ember, speed: [120, 420 + 420 * p], size: [1.5, 3.8], life: [0.3, 0.85], aim, spread: 1.25, radius: 26, power: 1.6, drag: 4.2 });
    fx.particles.burst({ at: target, count: 12 + 22 * p, ink: scaleRgb(INK.ember, 0.6), speed: [20, 110], size: [3, 7], life: [0.5, 1.3], lift: 60, power: 0.5, radius: 30, swirl: 120 });
    fx.ring(target, INK.ember, 110 + 130 * p, 0.42 + 0.16 * p, 0.9 + 1.1 * p);
    this.s.board.flash(this.s.orientation.squareAt(target)!, INK.ember, 0.7 + 0.7 * p, 3);
    this.fadeLight(lights.add({ x: target.x, y: target.y, z: 75, reach: 360 + 380 * p, color: INK.ember, power: 3 + 3.5 * p }), 0.5 + 0.2 * p);
    climate.pulse({ exposure: 0.08 * p * k1, tint: scaleRgb(INK.ember, 0.10 * p * k1) });
    camera.shake((0.22 + 0.42 * p) * k1);
    camera.push(dir.x * (8 + 20 * p) * k1, dir.y * (8 + 20 * p) * k1);
    if (p > 0.3) this.shock(target, 0.5 + 0.25 * p, 0.013 * p * k1);
    this.land(v, to, 0.3 + 0.4 * p, mine());
    void timeline.wait(0.22).then(() => { if (scene === this.scene) camera.rest(); });
  }

  private async promote(sq: Square, pawn: PieceView, piece: Piece) {
    const { timeline, fx, lights, pieces, board } = this.s;
    const at = this.center(sq);
    this.cue('promote', at, 0.8);
    pawn.dissolveInk = INK.jade;
    const light = lights.add({ x: at.x, y: at.y, z: 90, reach: 520, color: INK.jade, power: 0 });
    board.flash(sq, INK.jade, 1.1, 1.6);
    fx.particles.burst({ at, count: 70, ink: INK.jade, speed: [10, 90], size: [1.6, 4], life: [0.5, 1.3], lift: 260, power: 1.7, radius: 40, swirl: 320, drag: 2 });
    await timeline.tween(0.34, (k) => { pawn.dissolve = k; pawn.height = 34 * k; light.power = 2.6 * k; }, ease.inQuad);
    pieces.remove(pawn);
    if (this.at.get(sq) !== pawn) { lights.remove(light); return; }
    const v = this.spawn(sq, piece);
    v.dissolve = 1; v.dissolveInk = INK.jade; v.flashInk = INK.jade;
    await timeline.tween(0.4, (k) => { v.dissolve = 1 - k; v.height = 60 * (1 - k * k); v.scale = 1.16 - 0.16 * k; }, ease.outQuad);
    this.land(v, at, 0.6);
    this.cue('crown', at);
    fx.ring(at, INK.jade, 260, 0.7, 1.6);
    this.shock(at, 0.6, 0.014 * this.intensity);
    this.s.camera.shake(0.2 * this.intensity);
    this.fadeLight(light, 0.8);
  }

  /** The attack runs square by square to the king. */
  private async check(r: MoveRecord, scene: number) {
    const { timeline, fx, board, climate, camera, lights } = this.s;
    const king = this.kingOf(other(r.color));
    if (!king) return;
    const [kingSq, view] = king;
    const at = this.center(kingSq);
    climate.set(this.intensity > 0 ? MOODS.strike : MOODS.tense, 11);
    this.cue('check', at, 0.7, (0.07 + this.reach(r.checkers, kingSq, 0.035)) / timeline.hurry);
    await timeline.wait(0.07);
    await Promise.all(r.checkers.map((c) => this.lance(c, kingSq, INK.crimson, 0.035)));
    if (scene !== this.scene) return;
    board.flash(kingSq, INK.crimson, 1.5, 1.6);
    fx.ring(at, INK.crimson, 190, 0.55, 1.5);
    fx.particles.burst({ at, count: 26, ink: INK.crimson, speed: [60, 320], size: [1.6, 3.6], life: [0.3, 0.8], power: 1.9, radius: 30 });
    this.shock(at, 0.4, 0.012 * this.intensity);
    camera.shake(0.28 * this.intensity);
    if (this.intensity > 0) camera.to({ x: at.x * 0.14, y: at.y * 0.14, zoom: 1.045 }, 8);
    this.alarm = { king: view, square: kingSq, light: lights.add({ x: at.x, y: at.y, z: 85, reach: 400, color: INK.crimson, power: 4.5 }), born: timeline.now };
    view.flashInk = INK.crimson;
    void timeline.tween(0.45, (k) => {
      view.flash = 0.8 * (1 - k);
      view.sway = Math.sin(k * 34) * 7 * (1 - k);
    }, ease.linear);
    await timeline.wait(0.34);
    if (scene !== this.scene) return;
    climate.set(MOODS.tense, 3.2);
    camera.rest();
  }

  /** Seconds the beams take to get to the king. */
  private reach(from: Square[], to: Square, step: number) { return step * Math.max(3, ...from.map((sq) => squaresAlong(sq, to).length)); }

  /** A beam that lights the squares along the way as it advances. */
  private async lance(from: Square, to: Square, ink: Rgb, step: number) {
    const { timeline, fx, board } = this.s;
    const path = squaresAlong(from, to);
    const a = this.center(from), b = this.center(to);
    const beam = fx.beam(a, b, ink, 30);
    const dur = this.reach([from], to, step);
    path.forEach((sq, i) => void timeline.wait((dur * i) / path.length).then(() => board.flash(sq, ink, 0.45 + 0.5 * (i / path.length), 2)));
    await timeline.tween(dur, (k) => { beam.head = k; }, ease.inQuad);
    void timeline.tween(0.75, (k) => { beam.power = 1 - k; beam.tail = k * 0.6; }, ease.inQuad).then(() => beam.end());
  }

  private calm() {
    if (!this.alarm) return;
    this.s.lights.remove(this.alarm.light);
    this.alarm.king.flash = 0;
    this.alarm = null;
  }

  // ─── Rare moments ──────────────────────────────────────────────────────

  /** Brilliant move: a wave inverts light and shadow outward from the piece. */
  async brilliant(sq: Square) {
    const { timeline, fx, board, lights, pipeline, camera } = this.s, scene = this.scene;
    const at = this.center(sq);
    this.cue('brilliant', at, 1);
    const view = this.at.get(sq);
    if (view) { view.flashInk = INK.ultramarine; void timeline.tween(0.7, (k) => { view.flash = 0.7 * (1 - k); }); }
    board.flash(sq, INK.ultramarine, 2, 0.9);
    fx.ring(at, INK.ultramarine, 420, 1.0, 2.2);
    fx.particles.burst({ at, count: 80, ink: INK.ultramarine, speed: [80, 560], size: [1.6, 4], life: [0.5, 1.5], power: 3, radius: 26, drag: 2.4 });
    this.fadeLight(lights.add({ x: at.x, y: at.y, z: 110, reach: 900, color: INK.ultramarine, power: 14 }), 1.5);
    this.shock(at, 1, 0.03 * this.intensity);
    if (this.intensity < 0.6) return;
    camera.to({ x: at.x * 0.12, y: at.y * 0.12, zoom: 1.05 }, 8);
    this.invertAt = at;
    const inv = pipeline.invert;
    inv.amount = 0.94;
    await timeline.tween(0.46, (k) => { inv.radius = k * 1.5; }, ease.inOutSine);
    await timeline.tween(0.32, (k) => { inv.amount = 0.94 * (1 - k); }, ease.outQuad);
    if (scene === this.scene) camera.rest();
  }

  /** Ending. Resolves when the result screen may come in. */
  async finale(outcome: Outcome, last?: MoveRecord) {
    const scene = ++this.scene;
    const { timeline, climate, fx, pieces, camera, lights } = this.s;
    this.calm();
    if (outcome.winner === null) {
      climate.set(MOODS.still, 2.2);
      this.cue('draw');
      pieces.setTurn(null);
      for (const c of [0, 1] as Color[]) {
        const k = this.kingOf(c);
        if (!k) continue;
        const p = this.center(k[0]);
        const l = lights.add({ x: p.x, y: p.y, z: 100, reach: 300, color: INK.ash, power: 0 });
        void timeline.tween(0.9, (t) => { l.power = 4 * t; });
        fx.ring(p, INK.ash, 170, 1.1, 0.7);
      }
      await timeline.wait(1.3);
      return;
    }

    const loser = this.kingOf(other(outcome.winner));
    if (!loser) return;
    const [kingSq, king] = loser;
    const at = this.center(kingSq);
    const lean = at.x >= 0 ? -1 : 1;
    pieces.setTurn(null);
    climate.set(MOODS.eclipse, 6);
    const checkers = outcome.reason === 'checkmate' && last ? last.checkers : [];
    this.cue('doom', at, 1, (0.42 + (checkers.length ? this.reach(checkers, kingSq, 0.06) : 0)) / timeline.hurry);
    camera.to({ x: at.x * 0.62, y: at.y * 0.62, zoom: 1.5, angle: lean * 0.055 }, 2.6);
    await timeline.wait(0.42);
    await Promise.all(checkers.map((c) => this.lance(c, kingSq, INK.gold, 0.06)));
    if (scene !== this.scene) return;
    this.cue('mate', at, 1);

    const glow = lights.add({ x: at.x, y: at.y, z: 70, reach: 760, color: INK.gold, power: 9 });
    this.corona = fx.corona(at, INK.gold, 74);
    const corona = this.corona;
    king.flashInk = INK.gold;
    fx.ring(at, INK.gold, 560, 1.3, 1.3);
    fx.particles.burst({ at, count: 110, ink: INK.gold, speed: [160, 680], size: [1.4, 3.4], life: [0.8, 2.4], power: 1.5, radius: 90, drag: 1.9 });
    this.shock(at, 1.1, 0.035 * this.intensity);
    camera.shake(0.75 * this.intensity);
    this.s.board.flash(kingSq, INK.gold, 1.4, 0.8);
    if (this.intensity > 0) timeline.scale = 0.32;
    void timeline.tween(0.5, (k) => { corona.open = lerp(0.2, 1, k); corona.power = k; king.flash = 0.7 * (1 - k) ** 2; });
    void timeline.tween(1.6, (k) => { glow.power = lerp(9, 3.2, k); });
    await timeline.wait(0.14);
    timeline.scale = 1;
    await timeline.wait(0.35);
    // The king topples.
    void timeline.wait(0.42).then(() => { if (scene === this.scene) this.cue('fall', at); });
    void timeline.tween(0.62, (k) => { king.angle = lean * 1.42 * k; king.y = at.y + 14 * k; king.x = at.x + lean * 10 * k; }, (t) => {
      const a = t / 0.68;
      return a < 1 ? a * a : 1 - Math.sin((a - 1) / 0.47 * Math.PI) * 0.09;
    });
    for (const v of pieces.views) if (colorOf(v.piece) === outcome.winner) { v.inner = 1.6; v.innerInk = INK.gold; }
    await timeline.wait(0.95);
    if (scene !== this.scene) return;
    climate.set(MOODS.aftermath, 1.4);
    camera.to({ x: at.x * 0.2, y: at.y * 0.2, zoom: 1.06, angle: 0 }, 1.5);
    void timeline.tween(1.2, (k) => { corona.power = lerp(1, 0.55, k); });
    await timeline.wait(0.55);
  }

  /** A piece was chosen, by a click or at the start of a drag. */
  picked(sq: Square) { this.cue('lift', this.center(sq), 0.3); }

  /** The piece left the board in the player's hand. */
  lifted(v: PieceView) { v.claim(); this.s.pieces.toFront(v); v.blur = 0.25; }

  /** Discreet warning of an illegal move. */
  illegal(sq: Square) {
    const v = this.at.get(sq);
    if (!v) return;
    const at = this.center(sq);
    this.cue('illegal', at, 0.4);
    this.s.board.flash(sq, INK.crimson, 0.5, 5);
    void this.s.timeline.tween(0.3, (k) => { v.sway = Math.sin(k * 22) * 5 * (1 - k); }, ease.linear);
  }

  // ─── Pieces of the scene ───────────────────────────────────────────────

  private trail(v: PieceView, to: Point, ink: Rgb, power: number, dur: number) {
    const { timeline, fx } = this.s;
    const beam = fx.beam({ x: v.x, y: v.y }, to, ink, 34);
    beam.power = power;
    const x0 = v.x, y0 = v.y, length = Math.max(1, this.travel(v, to));
    // The tip of the trail is the piece itself, whatever the curve of its flight.
    void timeline.tween(dur, () => { beam.head = Math.hypot(v.x - x0, v.y - y0) / length; beam.tail = beam.head * 0.35; }, ease.linear)
      .then(() => timeline.tween(0.34, (k) => { beam.tail = lerp(0.35, 1, k); beam.power = power * (1 - k); }, ease.outQuad))
      .then(() => beam.end());
  }

  /** `settle`: the piece is still where this scene left it, and not in the player's hand. */
  private land(v: PieceView, at: Point, weight: number, settle = true) {
    const { timeline, fx } = this.s;
    if (settle) { v.place(at.x, at.y); v.height = 0; v.blur = 0; }
    void timeline.tween(0.24, (k) => { v.scale = 1 - 0.13 * weight ** 0.5 * (1 - k); }, ease.outBack);
    fx.particles.burst({ at: { x: at.x, y: at.y + 34 }, count: 5 + 14 * weight, ink: INK.ivory, speed: [40, 150 + 160 * weight], size: [1.4, 3], life: [0.25, 0.55], power: 0.35 + 0.4 * weight, radius: 26, drag: 5 });
  }

  private fadeLight(l: Light, dur: number) {
    const p = l.power;
    void this.s.timeline.tween(dur, (k) => { l.power = p * (1 - k) ** 1.6; }, ease.linear).then(() => this.s.lights.remove(l));
  }

  private shock(at: Point, reach: number, force: number) {
    if (force <= 0) return;
    const s = { at, radius: 0, force };
    this.shocks.add(s);
    void this.s.timeline.tween(0.55 + reach * 0.25, (k) => { s.radius = reach * k; s.force = force * (1 - k); }, ease.outQuad).then(() => this.shocks.delete(s));
  }

  private readonly strays = new Map<PieceView, { x: number; y: number; since: number }>();
  /** How many pieces had to be brought back by `tidy`; anything above zero points to a mistake elsewhere. */
  rescued = 0;

  /**
   * A piece must never rest away from its square, or the player would see a board that is not the one being played.
   * Called while no scene is running: whatever has been still and out of place for a moment goes home.
   */
  tidy(held: PieceView | null) {
    const { now } = this.s.timeline;
    for (const [sq, v] of this.at) {
      const c = this.center(sq), was = this.strays.get(v);
      if (v === held || (Math.hypot(v.x - c.x, v.y - c.y) < 1 && v.height < 1)) { if (was) this.strays.delete(v); continue; }
      if (!was || was.x !== v.x || was.y !== v.y) { this.strays.set(v, { x: v.x, y: v.y, since: now }); continue; }
      if (now - was.since < 0.4) continue;
      this.strays.delete(v);
      this.rescued++;
      void this.glide(v, c, 0.2, 0);
    }
  }

  update() {
    const a = this.alarm;
    if (!a) return;
    const t = this.s.timeline.now - a.born;
    const beat = 0.5 + 0.5 * Math.sin(t * 4.2 + 1.2);
    a.light.power = Math.max(4.5 * Math.exp(-t * 4), 1.2 + 1.0 * beat);
    this.s.board.flash(a.square, INK.crimson, 0.4 + 0.3 * beat, 3);
  }
}
