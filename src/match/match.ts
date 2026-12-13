import { Game, type MoveRecord, type Outcome } from '../core/game';
import { other, type Color, type Move } from '../core/types';
import { Clock, type TimeControl } from './clock';

export interface TurnContext {
  fen: string;
  /** Keys (lo, hi) of earlier positions, for whoever needs to recognise repetitions. */
  past: readonly number[];
  remainingMs: number | null;
  incrementMs: number;
}

/**
 * Where a color's moves come from: a person at this computer, the AI or an opponent at another computer.
 */
export interface MoveSource {
  readonly kind: 'human' | 'computer' | 'remote';
  request(turn: TurnContext): Promise<Move>;
  /** The requested move is no longer needed. The pending promise may never resolve. */
  cancel(): void;
  dispose(): void;
}

export class HumanSource implements MoveSource {
  readonly kind = 'human';
  private resolve: ((m: Move) => void) | null = null;
  /** Consulted as soon as the turn arrives: if a move was set up in advance, it goes in at once. */
  ahead: () => Move | undefined = () => undefined;
  request() {
    const ready = this.ahead();
    return ready !== undefined ? Promise.resolve(ready) : new Promise<Move>((r) => { this.resolve = r; });
  }
  get waiting() { return this.resolve !== null; }
  submit(m: Move) { const r = this.resolve; this.resolve = null; r?.(m); }
  cancel() { this.resolve = null; }
  dispose() { this.cancel(); }
}

/** Moves of an opponent at another computer. Whatever arrives early waits in line. */
export class RemoteSource implements MoveSource {
  readonly kind = 'remote';
  private readonly queue: Move[] = [];
  private resolve: ((m: Move) => void) | null = null;
  request() {
    return new Promise<Move>((r) => {
      const next = this.queue.shift();
      if (next !== undefined) r(next); else this.resolve = r;
    });
  }
  deliver(m: Move) { const r = this.resolve; this.resolve = null; if (r) r(m); else this.queue.push(m); }
  cancel() { this.resolve = null; }
  dispose() { this.cancel(); }
}

export interface MatchEvents {
  move(r: MoveRecord): void;
  undo(): void;
  end(o: Outcome): void;
}

/** Runs a game: turns, clock, pause, undo and ending. Knows nothing about the screen. */
export class Match {
  readonly game: Game;
  readonly clock: Clock | null;
  outcome: Outcome | null = null;
  private token = 0;
  private paused = false;
  private wake: (() => void) | null = null;
  private readonly past: number[] = [];

  constructor(
    private readonly sources: [MoveSource, MoveSource], time: TimeControl | null,
    private readonly events: MatchEvents, now?: () => number, fen?: string,
  ) {
    this.game = new Game(fen);
    this.clock = time && new Clock(time, now);
  }

  get turn() { return this.game.turn; }
  /** Keys of the positions before the last move. */
  get pastBeforeLast(): readonly number[] { return this.past.slice(0, -2); }
  get isPaused() { return this.paused; }
  sourceOf(c: Color) { return this.sources[c]; }
  /** Against the computer there is a single human color; between two people, `null`. */
  get soleHuman(): Color | null {
    const humans = ([0, 1] as Color[]).filter((c) => this.sources[c].kind === 'human');
    return humans.length === 1 ? humans[0] : null;
  }

  start() { if (!this.paused) this.clock?.run(this.turn); void this.loop(); }

  private async loop() {
    const token = ++this.token;
    while (!this.outcome) {
      const p = this.game.position;
      const move = await this.sources[this.turn].request({
        fen: p.toFen(), past: [...this.past],
        remainingMs: this.clock?.remaining(this.turn) ?? null, incrementMs: this.clock?.control.incrementMs ?? 0,
      });
      if (token !== this.token) return;
      while (this.paused) { await new Promise<void>((r) => { this.wake = r; }); if (token !== this.token) return; }
      this.poll();
      if (this.outcome) return;
      const mover = this.turn, { lo, hi } = p;
      const record = this.game.play(move);
      this.past.push(lo, hi);
      this.clock?.punch(mover);
      const outcome = this.game.outcome();
      if (outcome) this.clock?.stop();
      this.events.move(record);
      if (outcome) this.finish(outcome);
    }
  }

  /** Checks whether a flag has fallen; the interface calls it every frame. */
  poll() {
    const flag = this.outcome || this.paused ? null : this.clock?.flagged() ?? null;
    // The time of an opponent at another computer is theirs to declare: here the count includes network delay.
    if (flag === null || this.sources[flag].kind === 'remote') return;
    const rival = other(flag);
    this.finish(this.game.position.cannotWin(rival) ? { winner: null, reason: 'timeout-material' } : { winner: rival, reason: 'timeout' });
  }

  pause() {
    if (this.paused || this.outcome) return;
    this.paused = true;
    this.clock?.stop();
  }

  resume() {
    if (!this.paused) return;
    this.paused = false;
    if (!this.outcome) this.clock?.run(this.turn);
    this.wake?.();
    this.wake = null;
  }

  /** How many moves go back: to the person's turn against the computer, one between two people. */
  private get undoPlies() {
    const n = this.game.records.length, human = this.soleHuman;
    if (human === null) return Math.min(1, n);
    const back = this.turn === human ? 2 : 1;
    return n >= back ? back : 0;
  }
  get canUndo() { return !this.outcome && this.undoPlies > 0; }

  undo(): boolean {
    const plies = this.canUndo ? this.undoPlies : 0;
    if (!plies) return false;
    this.token++;
    for (const s of this.sources) s.cancel();
    for (let i = 0; i < plies; i++) this.game.undo();
    this.past.length -= plies * 2;
    this.clock?.rewind(plies);
    this.events.undo();
    this.start();
    return true;
  }

  resign(c: Color) { this.finish({ winner: other(c), reason: 'resign' }); }
  agreeDraw() { this.finish({ winner: null, reason: 'agreement' }); }

  /** Ending decided at the other side of the network. */
  conclude(o: Outcome) { this.finish(o); }

  private finish(o: Outcome) {
    if (this.outcome) return;
    this.outcome = o;
    this.token++;
    this.clock?.stop();
    for (const s of this.sources) s.cancel();
    this.events.end(o);
  }

  dispose() {
    this.token++;
    this.clock?.stop();
    for (const s of this.sources) s.dispose();
  }
}

