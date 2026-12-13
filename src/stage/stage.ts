import { Container, WebGLRenderer } from 'pixi.js';
import type { MoveRecord, Outcome } from '../core/game';
import { Position } from '../core/position';
import type { Color, Piece, Square } from '../core/types';
import { DEFAULT_SKIN, SKINS, type SkinId } from '../skins/catalog';
import { BoardView } from './board';
import { Camera, FRAME, type Rect } from './camera';
import { Climate, MOODS } from './climate';
import { Director, type Cue } from './director';
import { Effects } from './fx';
import { Orientation, type Point } from './geometry';
import { BoardInput, type InputRules } from './input';
import { LightRig } from './light';
import { PieceLayer, ReliefLibrary } from './pieces';
import { sceneColor } from './palette';
import { Pipeline } from './pipeline';
import { Sketch, type Plan } from './sketch';
import { Timeline } from './timeline';

export interface StageOptions {
  /** Strength of the effects: 1 full, 0.5 subtle, 0 minimal. */
  intensity: number;
  cameraMotion: boolean;
  shake: boolean;
  quality: 'high' | 'medium' | 'low';
  coordinates: boolean;
  hints: boolean;
}

const QUALITY = {
  high: { scale: 1, maxRatio: 2, bloom: 6, density: 1 },
  medium: { scale: 0.85, maxRatio: 1.25, bloom: 5, density: 0.7 },
  low: { scale: 0.65, maxRatio: 1, bloom: 3, density: 0.4 },
};

/** Position that serves as the menu's backdrop. */
const MENU_FEN = 'r1b2rk1/pp3ppp/2n1pn2/q1bp4/2P5/P1N1PN2/1PQB1PPP/R3KB1R w KQ - 0 1';

/** Collection: one of each piece, in both colors. */
const SHOWCASE = '8/8/1kqrbnp1/1KQRBNP1/8/8/8/8 w - - 0 1';
export type Wear = readonly [SkinId, SkinId];

/** Front of the stage: the rest of the game only talks to this class. */
export class Stage {
  readonly timeline = new Timeline();
  readonly camera = new Camera();
  readonly input: BoardInput;
  readonly director: Director;
  onCue: (c: Cue) => void = () => {};
  private readonly orientation = new Orientation();
  private readonly climate = new Climate();
  private readonly lights = new LightRig();
  private readonly root = new Container();
  private readonly world = new Container();
  private readonly fx: Effects;
  private readonly board: BoardView;
  private readonly pieces: PieceLayer;
  private readonly pipeline: Pipeline;
  readonly sketch: Sketch;
  private scene: 'menu' | 'game' | 'showcase' = 'menu';
  private readonly library = new ReliefLibrary();
  private options: StageOptions = { intensity: 1, cameraMotion: true, shake: true, quality: 'high', coordinates: true, hints: true };
  private queue: Promise<unknown> = Promise.resolve();
  private waiting = 0;
  /** Scenes running or in line. */
  private pending = 0;
  /** The final scene leaves the board as it wants. */
  private ended = false;
  /** A piece is waiting for a choice of the player: it stays where it was dropped. */
  choosing = false;
  private last = 0;
  private size = { width: 0, height: 0 };
  private ratio = 1;
  /** With `true`, frames only advance through `step` (visual tests). */
  manual = false;
  frameMs = 0;

  static async create(host: HTMLElement): Promise<Stage> {
    const renderer = new WebGLRenderer();
    await renderer.init({ antialias: false, background: 0x000000, powerPreference: 'high-performance', width: 64, height: 64, resolution: 1 });
    // The board labels are drawn with the game's font; it has to exist first.
    await Promise.all([document.fonts.load('600 16px "Archivo Variable"'), document.fonts.load('800 40px "Big Shoulders Stencil Variable"')]);
    return new Stage(host, renderer);
  }

  private constructor(private readonly host: HTMLElement, private readonly renderer: WebGLRenderer) {
    const { timeline, camera, climate, lights, orientation } = this;
    this.pipeline = new Pipeline(renderer);
    this.fx = new Effects(timeline);
    this.board = new BoardView(lights.group, orientation);
    this.pieces = new PieceLayer(this.library, lights.group);
    this.wear([DEFAULT_SKIN, DEFAULT_SKIN]);
    this.sketch = new Sketch(orientation, this.pieces);
    this.world.addChild(this.board.container, this.sketch.low, this.pieces.shadows, this.fx.low, this.pieces.bodies, this.sketch.high, this.fx.high);
    this.root.addChild(this.world);
    this.director = new Director({
      timeline, camera, climate, lights, orientation, fx: this.fx, board: this.board, pieces: this.pieces, pipeline: this.pipeline,
      cue: (c) => this.onCue(c),
    });
    const canvas = renderer.canvas as HTMLCanvasElement;
    canvas.className = 'stage';
    host.prepend(canvas);
    this.input = new BoardInput(canvas, camera, orientation, this.board, this.director, timeline, this.sketch);
    new ResizeObserver(() => this.resize()).observe(host);
    this.resize();
    // First frame with one of everything: shader compilation happens here, not on the first capture.
    this.fx.warm();
    this.sketch.warm();
    this.pieces.shatter(this.pieces.add(1, 0, 0), [0, 0], [0, 0, 0], 2);
    this.pieces.add(1, 0, 0);
    this.step(0);
    this.fx.clear();
    this.sketch.clear();
    this.pieces.clear();
    requestAnimationFrame(this.tick);
  }

  // ─── Configuration ─────────────────────────────────────────────────────

  configure(o: StageOptions) {
    this.options = o;
    this.director.intensity = o.intensity;
    this.camera.motion = o.cameraMotion ? Math.max(0.5, o.intensity) : 0;
    this.camera.shakeScale = o.shake ? o.intensity : 0;
    this.fx.particles.density = QUALITY[o.quality].density * (o.intensity === 0 ? 0.35 : 1);
    this.board.labelsVisible = o.coordinates;
    this.input.showHints = o.hints;
    this.resize();
  }

  private resize() {
    const { clientWidth: width, clientHeight: height } = this.host;
    if (!width || !height) return;
    const q = QUALITY[this.options.quality];
    const ratio = Math.min(window.devicePixelRatio || 1, q.maxRatio) * q.scale;
    this.size = { width, height };
    this.ratio = ratio;
    this.renderer.resize(Math.round(width * ratio), Math.round(height * ratio));
    this.pipeline.resize(width * ratio, height * ratio, q.bloom);
    this.onResize();
  }
  /** The interface answers by saying where the board should be. */
  onResize: () => void = () => {};

  setBoardArea(r: Rect, instant = false) { this.camera.setArea(r, instant); }
  squareOnScreen(sq: Square): Point & { size: number } {
    return { ...this.camera.toScreen(this.orientation.center(sq)), size: this.camera.cellPixels };
  }

  // ─── Scenes ────────────────────────────────────────────────────────────

  /**
   * Chains scenes. If one is already running, it speeds up so as not to hold the player back;
   * with `patient`, the new scene waits for the previous one to end at its normal pace.
   */
  private enqueue<T>(job: () => Promise<T>, patient = false): Promise<T> {
    const weight = patient ? 0 : 1;
    this.waiting += weight;
    this.pending++;
    this.timeline.hurry = this.waiting > 1 ? 7 : 1;
    const run = this.queue.then(async () => {
      try { return await job(); } finally {
        this.waiting -= weight;
        this.pending--;
        this.timeline.hurry = this.waiting > 1 ? 7 : 1;
      }
    });
    this.queue = run.catch((e) => console.error(e));
    return run;
  }

  /** Skins of each side from now on. The sculpting happens here, before anything moves. */
  private wear(w: Wear) {
    this.pieces.wear = w;
    for (const skin of w) for (const t of [1, 2, 3, 4, 5, 6] as const) this.library.get(t, SKINS[skin].form);
  }

  /** The collection: every piece of a skin, under a light that wanders. */
  showCollection(skin: SkinId) {
    return this.enqueue(async () => {
      this.scene = 'showcase';
      this.input.rules = null;
      this.input.cancel();
      this.erase();
      this.orient(false);
      this.wear([skin, skin]);
      this.director.set(Position.fromFen(SHOWCASE).board, null);
      this.climate.set(MOODS.showcase, 2);
    });
  }

  /** Shows another skin in the collection. */
  tryOn(skin: SkinId) {
    const id = ++this.showing;
    return this.enqueue(async () => {
      if (id !== this.showing || this.scene !== 'showcase' || this.pieces.wear[0] === skin) return;
      this.wear([skin, skin]);
      await this.director.dress();
    });
  }

  /** Opens a box and keeps the prize on show until `leave` settles. */
  unbox(skin: SkinId, leave: Promise<unknown>, revealed: () => void) {
    return this.enqueue(async () => {
      this.wear([skin, skin]);
      await this.director.unboxing.play(skin, leave, revealed);
      this.director.set(Position.fromFen(SHOWCASE).board, null);
      this.climate.set(MOODS.showcase); this.climate.cut();
    });
  }

  showMenu(wear: Wear) {
    return this.enqueue(async () => {
      this.wear(wear);
      this.scene = 'menu';
      this.input.rules = null;
      this.input.cancel();
      this.erase();
      this.orient(false);
      this.director.set(Position.fromFen(MENU_FEN).board, 0);
      this.climate.set(MOODS.menu, 2);
      this.camera.frame({ x: -120, y: 90, zoom: 2.15, angle: -0.2 });
    });
  }

  startGame(board: ArrayLike<Piece>, turn: Color, flipped: boolean, rules: InputRules, wear: Wear = [DEFAULT_SKIN, DEFAULT_SKIN]) {
    return this.enqueue(async () => {
      this.wear(wear);
      this.scene = 'game';
      this.ended = false;
      this.input.cancel();
      this.erase();
      this.input.rules = rules;
      this.orient(flipped);
      this.camera.rest(2.6);
      await this.director.deal(Int8Array.from(board), turn);
    });
  }

  private orient(flipped: boolean) {
    this.orientation.flipped = flipped;
    this.board.layoutLabels();
    this.sketch.layout();
  }

  /** `early`: premove. The player needs to see what the opponent did first. */
  playMove(r: MoveRecord, dropped = false, early = false) {
    const { plan } = this.sketch;
    return this.enqueue(() => {
      if (early && this.sketch.plan === plan) this.sketch.setPlan(null);
      return this.director.move(r, dropped);
    }, early);
  }

  /** Shows or erases the premove. */
  showPlan(p: Plan | null) { this.sketch.setPlan(p); }
  /** Tints squares with a color `#rrggbb`; `null` erases. */
  tint(squares: Square[], color: string | null) { this.sketch.setTint(squares, color === null ? null : sceneColor(color)); }
  /** Erases arrows, marks, tint and premove. */
  erase() { this.sketch.setPlan(null); this.sketch.setTint([], null); this.sketch.clear(); }
  /** Warning that the piece on this square cannot do what was asked. */
  refuse(sq: Square) { this.director.illegal(sq); }

  /** Turns the board or goes back to an earlier position. */
  showPosition(board: ArrayLike<Piece>, turn: Color | null, marks: Square[], flipped = this.orientation.flipped) {
    const snapshot = Int8Array.from(board);
    this.showing++;
    return this.enqueue(async () => {
      this.input.cancel();
      this.ended = false;
      if (flipped !== this.orientation.flipped) {
        this.board.clear();
        this.orient(flipped);
        await Promise.all([...this.director.at].map(([sq, v]) => this.director.glide(v, this.orientation.center(sq), 0.5, 40)));
      }
      await this.director.reconcile(snapshot, turn, marks);
    });
  }

  private showing = 0;

  /** Plays an earlier move again, starting from the board it was played on. */
  review(before: ArrayLike<Piece>, r: MoveRecord) {
    const snapshot = Int8Array.from(before), id = ++this.showing;
    return this.enqueue(async () => {
      // Someone clicking through the list only needs to see the last one chosen.
      if (id !== this.showing) return;
      this.input.cancel();
      this.ended = false;
      await this.director.reconcile(snapshot, null);
      if (id === this.showing) await this.director.move(r, false);
    });
  }

  /** Returns to its square a piece left in the air (promotion cancelled). */
  settle(sq: Square) {
    const v = this.director.at.get(sq);
    if (v) void this.director.glide(v, this.orientation.center(sq), 0.2, 0);
  }

  finale(o: Outcome, last?: MoveRecord) {
    this.input.cancel();
    this.erase();
    return this.enqueue(() => { this.ended = true; return this.director.finale(o, last); });
  }
  brilliant(sq: Square) { return this.director.brilliant(sq); }

  // ─── Frame ─────────────────────────────────────────────────────────────

  private tick = (t: number) => {
    requestAnimationFrame(this.tick);
    const real = Math.min(0.05, (t - this.last) / 1000 || 0);
    this.last = t;
    if (!this.manual) this.step(real);
  };

  step(real: number) {
    const begin = performance.now();
    const { camera, lights, pipeline, timeline } = this;
    const dt = timeline.advance(real);
    const now = timeline.now;
    if (this.director.unboxing.open) {
      // The box directs its own camera and lights.
    } else if (this.scene === 'showcase') {
      lights.key.x = -120 + Math.cos(now * 0.4) * 420; lights.key.y = -260 + Math.sin(now * 0.31) * 120; lights.key.z = 330; lights.key.reach = 1500;
      // The six pieces fill the part of the window the panel leaves free, whatever its shape.
      const { width, height } = this.size, scale = Math.min((width * 0.47) / 620, (Math.min(width, height) / FRAME) * 1.35);
      camera.frame({ x: (-width * 0.255) / scale + Math.sin(now * 0.17) * 10, y: -60 + Math.cos(now * 0.21) * 8, zoom: (scale * FRAME) / Math.min(width, height), angle: Math.sin(now * 0.13) * 0.008 });
    } else if (this.scene === 'menu') {
      // In the menu, the main light wanders low and the pieces move in and out of the penumbra.
      lights.key.x = -120 + Math.cos(now * 0.33) * 330; lights.key.y = 40 + Math.sin(now * 0.47) * 230; lights.key.z = 165; lights.key.reach = 900;
      camera.frame({ x: -190 + Math.sin(now * 0.13) * 26, y: 96 + Math.cos(now * 0.17) * 18, zoom: 2.05, angle: -0.2 + Math.sin(now * 0.11) * 0.015 });
    } else {
      lights.key.x += (-250 + Math.sin(now * 0.21) * 110 - lights.key.x) * Math.min(1, dt * 3);
      lights.key.y += (-330 + Math.cos(now * 0.16) * 70 - lights.key.y) * Math.min(1, dt * 3);
      lights.key.z = 620; lights.key.reach = 2300;
    }
    this.input.update(real);
    this.director.update();
    if (this.scene === 'game' && !this.pending && !this.ended && !this.choosing) this.director.tidy(this.input.held);
    this.climate.update(dt, lights, pipeline.grade);
    pipeline.grade.exposure *= this.director.unboxing.shutter;
    this.board.labelLight = this.climate.level;
    this.board.update(dt);
    this.sketch.update(real);
    this.pieces.update(dt, lights.key.x, lights.key.y);
    this.fx.update(dt);
    lights.sync();
    camera.update(real, now);
    camera.apply(this.world, this.ratio);

    const uv = (p: Point) => { const q = camera.toScreen(p); return { u: q.x / this.size.width, v: q.y / this.size.height }; };
    pipeline.shocks.clear();
    for (const s of this.director.shocks) pipeline.shocks.add({ ...uv(s.at), radius: s.radius, force: s.force });
    Object.assign(pipeline.invert, uv(this.director.invertAt));
    pipeline.render(this.root, now);
    this.frameMs = performance.now() - begin;
  }
}
