import type { Position } from '../core/position';
import { FLAG_CAPTURE, FLAG_EP, KING, PAWN, moveFlags, moveFrom, movePromo, moveTo, other, type Move, type Square } from '../core/types';
import { VALUE, evaluate } from './evaluate';

export const MATE = 30000;
const INF = 32000;
const MAX_PLY = 64;
const TT_BITS = 19;
const TT_MASK = (1 << TT_BITS) - 1;
const EXACT = 1, LOWER = 2, UPPER = 3;

export interface SearchLimits { depth: number; timeMs: number }
export interface SearchResult { move: Move; score: number; depth: number; nodes: number }

class Timeout extends Error {}

/** Alpha-beta with iterative deepening. Holds no game state. */
export class Searcher {
  private readonly ttLo = new Int32Array(1 << TT_BITS);
  private readonly ttHi = new Int32Array(1 << TT_BITS);
  private readonly ttMove = new Int32Array(1 << TT_BITS);
  /** Score (16 bits) | depth (8) | type (2). */
  private readonly ttInfo = new Int32Array(1 << TT_BITS);
  private readonly killers = new Int32Array(MAX_PLY * 2 + 4);
  private readonly history = new Int32Array(16 * 64);
  private nodes = 0;
  private deadline = Infinity;
  private path: number[] = [];

  constructor(private readonly now: () => number = () => performance.now()) {}

  /** `past`: keys (lo, hi) of the game's earlier positions, to recognise repetitions. */
  search(pos: Position, limits: SearchLimits, past: readonly number[] = []): SearchResult {
    this.begin(limits.timeMs, past);
    let moves = pos.legalMoves();
    if (!moves.length) throw new Error('No legal moves');
    let best: SearchResult = { move: moves[0], score: 0, depth: 0, nodes: 0 };
    const start = this.now();
    for (let depth = 1; depth <= limits.depth; depth++) {
      try {
        const r = this.root(pos, moves, depth);
        best = { ...r, depth, nodes: this.nodes };
        moves = [r.move, ...moves.filter((m) => m !== r.move)];
      } catch (e) {
        if (!(e instanceof Timeout)) throw e;
        break;
      }
      if (Math.abs(best.score) > MATE - 100 || moves.length === 1 || this.now() - start > limits.timeMs * 0.55) break;
    }
    return best;
  }

  /** Exact score of each move, to choose with deliberate imprecision. */
  scoreMoves(pos: Position, depth: number, past: readonly number[] = []): { move: Move; score: number }[] {
    this.begin(Infinity, past);
    return pos.legalMoves().map((move) => {
      this.enter(pos, move);
      const score = -this.node(pos, depth - 1, -INF, INF, 1, true);
      this.leave(pos);
      return { move, score };
    }).sort((a, b) => b.score - a.score);
  }

  private begin(timeMs: number, past: readonly number[]) {
    this.nodes = 0;
    this.deadline = this.now() + timeMs;
    this.path = [...past];
    this.killers.fill(0);
    for (let i = 0; i < this.history.length; i++) this.history[i] >>= 2;
  }

  private enter(pos: Position, m: Move) { this.path.push(pos.lo, pos.hi); pos.make(m); }
  private leave(pos: Position) { pos.unmake(); this.path.length -= 2; }

  private repeated(pos: Position): boolean {
    for (let i = this.path.length - 4, k = 2; i >= 0 && k <= pos.half; i -= 4, k += 2) {
      if (this.path[i] === pos.lo && this.path[i + 1] === pos.hi) return true;
    }
    return false;
  }

  private root(pos: Position, moves: Move[], depth: number): { move: Move; score: number } {
    let alpha = -INF, best = moves[0];
    const depthBase = this.path.length;
    try {
      for (let i = 0; i < moves.length; i++) {
        this.enter(pos, moves[i]);
        let score = i === 0 ? INF : -this.node(pos, depth - 1, -alpha - 1, -alpha, 1, true);
        if (score > alpha) score = -this.node(pos, depth - 1, -INF, -alpha, 1, true);
        this.leave(pos);
        if (score > alpha) { alpha = score; best = moves[i]; }
      }
    } catch (e) {
      // Out of time in the middle of the tree: gives the position back as it was.
      while (this.path.length > depthBase) this.leave(pos);
      throw e;
    }
    return { move: best, score: alpha };
  }

  private tick() {
    if ((++this.nodes & 1023) === 0 && this.now() > this.deadline) throw new Timeout();
  }

  private node(pos: Position, depth: number, alpha: number, beta: number, ply: number, allowNull: boolean): number {
    if (pos.half >= 100 || this.repeated(pos) || pos.insufficientMaterial()) return 0;
    const check = pos.inCheck();
    if (check) depth++;
    if (depth <= 0) return this.quiet(pos, alpha, beta, ply);
    this.tick();
    if (ply >= MAX_PLY) return evaluate(pos);
    // No mate can be faster than one already found.
    alpha = Math.max(alpha, -MATE + ply);
    beta = Math.min(beta, MATE - ply - 1);
    if (alpha >= beta) return alpha;

    const slot = pos.lo & TT_MASK;
    let hint = 0;
    if (this.ttLo[slot] === pos.lo && this.ttHi[slot] === pos.hi) {
      hint = this.ttMove[slot];
      const info = this.ttInfo[slot];
      if (((info >> 2) & 255) >= depth && beta - alpha === 1) {
        let s = info >> 10;
        if (s > MATE - 200) s -= ply; else if (s < -MATE + 200) s += ply;
        const kind = info & 3;
        if (kind === EXACT || (kind === LOWER && s >= beta) || (kind === UPPER && s <= alpha)) return s;
      }
    }

    const still = check ? 0 : evaluate(pos);
    if (!check && beta - alpha === 1) {
      if (depth <= 3 && still - 120 * depth >= beta) return still;
      if (allowNull && depth >= 3 && still >= beta && this.hasPieces(pos)) {
        this.path.push(pos.lo, pos.hi);
        pos.makeNull();
        const s = -this.node(pos, depth - 3, -beta, -beta + 1, ply + 1, false);
        pos.unmakeNull();
        this.path.length -= 2;
        if (s >= beta) return beta;
      }
    }

    const moves = this.order(pos, pos.pseudoMoves(), hint, ply);
    const side = pos.side;
    let best = -INF, bestMove = 0, legal = 0;
    const alpha0 = alpha;
    for (let i = 0; i < moves.length; i++) {
      const m = pick(moves, this.scores, i, ply);
      const noisy = moveFlags(m) & FLAG_CAPTURE || movePromo(m);
      this.enter(pos, m);
      if (pos.inCheck(side)) { this.leave(pos); continue; }
      legal++;
      if (!check && !noisy && depth <= 2 && legal > 1 && still + 140 * depth <= alpha && !pos.inCheck()) {
        this.leave(pos);
        best = Math.max(best, still);
        continue;
      }
      let s: number;
      if (legal === 1) s = -this.node(pos, depth - 1, -beta, -alpha, ply + 1, true);
      else {
        const cut = depth >= 3 && legal > 3 && !noisy && !check ? (legal > 12 ? 2 : 1) : 0;
        s = -this.node(pos, depth - 1 - cut, -alpha - 1, -alpha, ply + 1, true);
        if (s > alpha && cut) s = -this.node(pos, depth - 1, -alpha - 1, -alpha, ply + 1, true);
        if (s > alpha && s < beta) s = -this.node(pos, depth - 1, -beta, -alpha, ply + 1, true);
      }
      this.leave(pos);
      if (s > best) { best = s; bestMove = m; }
      if (s > alpha) alpha = s;
      if (alpha >= beta) {
        if (!noisy) {
          if (this.killers[ply * 2] !== m) { this.killers[ply * 2 + 1] = this.killers[ply * 2]; this.killers[ply * 2] = m; }
          this.history[pos.board[moveFrom(m)] * 64 + moveTo(m)] += depth * depth;
        }
        break;
      }
    }
    if (!legal) return check ? -MATE + ply : 0;

    const kind = best >= beta ? LOWER : best > alpha0 ? EXACT : UPPER;
    let stored = best;
    if (stored > MATE - 200) stored += ply; else if (stored < -MATE + 200) stored -= ply;
    this.ttLo[slot] = pos.lo; this.ttHi[slot] = pos.hi; this.ttMove[slot] = bestMove;
    this.ttInfo[slot] = (stored << 10) | (Math.min(255, depth) << 2) | kind;
    return best;
  }

  /** Captures and promotions only, until the position settles. */
  private quiet(pos: Position, alpha: number, beta: number, ply: number): number {
    this.tick();
    const still = evaluate(pos);
    if (still >= beta || ply >= MAX_PLY) return still;
    if (still > alpha) alpha = still;
    const moves = this.order(pos, pos.pseudoMoves(true), 0, ply);
    const side = pos.side;
    let best = still;
    for (let i = 0; i < moves.length; i++) {
      const m = pick(moves, this.scores, i, ply);
      const gain = VALUE[moveFlags(m) & FLAG_EP ? PAWN : pos.board[moveTo(m)] & 7] + (movePromo(m) ? VALUE[movePromo(m)] - 100 : 0);
      if (still + gain + 180 < alpha) continue;
      if (!movePromo(m) && gain < VALUE[pos.board[moveFrom(m)] & 7] && exchange(pos, m) < 0) continue;
      pos.make(m);
      if (pos.inCheck(side)) { pos.unmake(); continue; }
      let s: number;
      try { s = -this.quiet(pos, -beta, -alpha, ply + 1); } finally { pos.unmake(); }
      if (s > best) best = s;
      if (s > alpha) alpha = s;
      if (alpha >= beta) break;
    }
    return best;
  }

  private readonly scores: Int32Array[] = Array.from({ length: MAX_PLY + 2 }, () => new Int32Array(256));

  private order(pos: Position, moves: Move[], hint: Move, ply: number): Move[] {
    const out = this.scores[Math.min(ply, MAX_PLY)];
    for (let i = 0; i < moves.length; i++) {
      const m = moves[i];
      const victim = moveFlags(m) & FLAG_CAPTURE ? VALUE[moveFlags(m) & FLAG_EP ? PAWN : pos.board[moveTo(m)] & 7] : 0;
      out[i] = m === hint ? 1e9
        : victim || movePromo(m) ? 1e8 + victim * 16 + VALUE[movePromo(m)] - (VALUE[pos.board[moveFrom(m)] & 7] >> 3)
        : m === this.killers[ply * 2] ? 9e7 : m === this.killers[ply * 2 + 1] ? 8e7
        : Math.min(7e7, this.history[pos.board[moveFrom(m)] * 64 + moveTo(m)]);
    }
    return moves;
  }

  private hasPieces(pos: Position) {
    for (const p of pos.board) if (p && p >> 3 === pos.side && (p & 7) !== PAWN && (p & 7) !== KING) return true;
    return false;
  }
}

/** Brings the best remaining move to position `i` (lazy sorting). */
function pick(moves: Move[], tables: Int32Array[], i: number, ply: number): Move {
  const s = tables[Math.min(ply, MAX_PLY)];
  let b = i;
  for (let j = i + 1; j < moves.length; j++) if (s[j] > s[b]) b = j;
  if (b !== i) {
    const m = moves[i]; moves[i] = moves[b]; moves[b] = m;
    const t = s[i]; s[i] = s[b]; s[b] = t;
  }
  return moves[i];
}

/** Material balance, for the side to move, of the exchange sequence started by `m`. */
export function exchange(pos: Position, m: Move): number {
  const to = moveTo(m);
  const victim = VALUE[moveFlags(m) & FLAG_EP ? PAWN : pos.board[to] & 7];
  pos.make(m);
  try { return victim - recapture(pos, to); } finally { pos.unmake(); }
}

/** The best the side to move gets by always taking on `sq` with its cheapest piece (or not taking). */
export function recapture(pos: Position, sq: Square): number {
  const side = pos.side;
  const victim = VALUE[pos.board[sq] & 7];
  const options = pos.attackers(sq, side).sort((a, b) => order(pos, a) - order(pos, b));
  for (const from of options) {
    const m = from | (sq << 6) | (FLAG_CAPTURE << 15);
    pos.make(m);
    const legal = !pos.inCheck(other(pos.side));
    const gain = legal ? victim - recapture(pos, sq) : 0;
    pos.unmake();
    if (legal) return Math.max(0, gain);
  }
  return 0;
}
const order = (pos: Position, s: Square) => VALUE[pos.board[s] & 7] || 10000;
