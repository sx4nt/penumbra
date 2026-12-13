import {
  BISHOP, BLACK, FLAG_CAPTURE, FLAG_CASTLE, FLAG_DOUBLE, FLAG_EP, KING, KNIGHT, PAWN, QUEEN, ROOK, WHITE,
  colorOf, fileOf, makePiece, moveFlags, moveFrom, movePromo, moveTo, other, packMove, parseSquare,
  rankOf, squareAt, squareName, typeOf,
  type Color, type Move, type Piece, type PieceType, type Square,
} from './types';

export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

const DIRS: [number, number][] = [[0, 1], [1, 0], [0, -1], [-1, 0], [1, 1], [1, -1], [-1, -1], [-1, 1]];
const KNIGHT_STEPS: [number, number][] = [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]];
const onBoard = (f: number, r: number) => f >= 0 && f < 8 && r >= 0 && r < 8;

const steps = (list: [number, number][]) =>
  Array.from({ length: 64 }, (_, s) =>
    list.filter(([df, dr]) => onBoard(fileOf(s) + df, rankOf(s) + dr))
      .map(([df, dr]) => squareAt(fileOf(s) + df, rankOf(s) + dr)));

export const KNIGHT_TARGETS = steps(KNIGHT_STEPS);
export const KING_TARGETS = steps(DIRS);
/** PAWN_ATTACKS[color][square]: squares attacked by a pawn of that color. */
export const PAWN_ATTACKS = [steps([[-1, 1], [1, 1]]), steps([[-1, -1], [1, -1]])];
/** RAYS[square][direction]: 0..3 straight, 4..7 diagonal. */
export const RAYS: Square[][][] = Array.from({ length: 64 }, (_, s) =>
  DIRS.map(([df, dr]) => {
    const ray: Square[] = [];
    for (let f = fileOf(s) + df, r = rankOf(s) + dr; onBoard(f, r); f += df, r += dr) ray.push(squareAt(f, r));
    return ray;
  }));

// Zobrist keys in two 32-bit integers, with a fixed seed for reproducible results.
let seed = 0x9e3779b9;
const rand32 = () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return (t ^ (t >>> 14)) | 0;
};
const keys = (n: number) => Int32Array.from({ length: n }, rand32);
const PIECE_LO = keys(16 * 64), PIECE_HI = keys(16 * 64);
const CASTLE_LO = keys(16), CASTLE_HI = keys(16);
const EP_LO = keys(8), EP_HI = keys(8);
const SIDE_LO = rand32(), SIDE_HI = rand32();

/** Castling rights kept when something leaves or reaches each square. */
const CASTLE_KEEP = new Uint8Array(64).fill(15);
CASTLE_KEEP[0] = 15 & ~2; CASTLE_KEEP[7] = 15 & ~1; CASTLE_KEEP[4] = 15 & ~3;
CASTLE_KEEP[56] = 15 & ~8; CASTLE_KEEP[63] = 15 & ~4; CASTLE_KEEP[60] = 15 & ~12;

const LETTERS = ' PNBRQK';
const PROMOTIONS: PieceType[] = [QUEEN, KNIGHT, ROOK, BISHOP];

interface Undo { move: Move; captured: Piece; castling: number; ep: number; half: number; lo: number; hi: number }

export class Position {
  readonly board = new Int8Array(64);
  side: Color = WHITE;
  /** Bits: 1 = K, 2 = Q, 4 = k, 8 = q. */
  castling = 0;
  /** En passant square; only set when an enemy pawn is in place to capture. */
  ep = -1;
  half = 0;
  full = 1;
  readonly kings: [Square, Square] = [-1, -1];
  lo = 0;
  hi = 0;
  private readonly stack: Undo[] = [];

  static fromFen(fen: string): Position {
    const [placement, side, castling = '-', ep = '-', half = '0', full = '1'] = fen.trim().split(/\s+/);
    const pos = new Position();
    const rows = placement.split('/');
    if (rows.length !== 8) throw new Error(`Invalid FEN: ${fen}`);
    rows.forEach((row, i) => {
      let file = 0;
      for (const ch of row) {
        if (ch >= '1' && ch <= '8') { file += Number(ch); continue; }
        const type = LETTERS.indexOf(ch.toUpperCase());
        if (type < 1 || file > 7) throw new Error(`Invalid FEN: ${fen}`);
        pos.put(squareAt(file++, 7 - i), makePiece(ch === ch.toUpperCase() ? WHITE : BLACK, type as PieceType));
      }
      if (file !== 8) throw new Error(`Invalid FEN: ${fen}`);
    });
    if (pos.kings[0] < 0 || pos.kings[1] < 0) throw new Error(`FEN without a king: ${fen}`);
    if (side === 'b') { pos.side = BLACK; pos.lo ^= SIDE_LO; pos.hi ^= SIDE_HI; }
    for (const ch of castling) pos.castling |= [1, 2, 4, 8]['KQkq'.indexOf(ch)] ?? 0;
    pos.lo ^= CASTLE_LO[pos.castling]; pos.hi ^= CASTLE_HI[pos.castling];
    if (ep !== '-') pos.setEp(parseSquare(ep));
    pos.half = Number(half);
    pos.full = Number(full);
    return pos;
  }

  toFen(): string {
    const rows: string[] = [];
    for (let r = 7; r >= 0; r--) {
      let row = '', empty = 0;
      for (let f = 0; f < 8; f++) {
        const p = this.board[squareAt(f, r)];
        if (!p) { empty++; continue; }
        if (empty) { row += empty; empty = 0; }
        const ch = LETTERS[typeOf(p)];
        row += colorOf(p) === WHITE ? ch : ch.toLowerCase();
      }
      rows.push(row + (empty || ''));
    }
    const castling = [...'KQkq'].filter((_, i) => this.castling & (1 << i)).join('') || '-';
    return [rows.join('/'), this.side === WHITE ? 'w' : 'b', castling, this.ep < 0 ? '-' : squareName(this.ep), this.half, this.full].join(' ');
  }

  /** Identity of the position for the repetition rule (ignores counters). */
  key(): string {
    // En passant only tells positions apart if the capture is actually legal.
    const epLegal = this.ep >= 0 && this.legalMoves().some((m) => moveFlags(m) & FLAG_EP);
    const parts = this.toFen().split(' ');
    return `${parts[0]} ${parts[1]} ${parts[2]} ${epLegal ? parts[3] : '-'}`;
  }

  private put(s: Square, p: Piece) {
    this.board[s] = p;
    this.lo ^= PIECE_LO[p * 64 + s]; this.hi ^= PIECE_HI[p * 64 + s];
    if ((p & 7) === KING) this.kings[p >> 3] = s;
  }

  private lift(s: Square) {
    const p = this.board[s];
    this.board[s] = 0;
    this.lo ^= PIECE_LO[p * 64 + s]; this.hi ^= PIECE_HI[p * 64 + s];
  }

  private setEp(s: number) {
    if (s >= 0 && !PAWN_ATTACKS[other(this.side)][s].some((a) => this.board[a] === makePiece(this.side, PAWN))) s = -1;
    this.ep = s;
    if (s >= 0) { this.lo ^= EP_LO[s & 7]; this.hi ^= EP_HI[s & 7]; }
  }

  attacked(s: Square, by: Color): boolean {
    const b = this.board;
    const base = by << 3;
    for (const t of PAWN_ATTACKS[by ^ 1][s]) if (b[t] === (PAWN | base)) return true;
    for (const t of KNIGHT_TARGETS[s]) if (b[t] === (KNIGHT | base)) return true;
    for (const t of KING_TARGETS[s]) if (b[t] === (KING | base)) return true;
    for (let d = 0; d < 8; d++) {
      const slider = (d < 4 ? ROOK : BISHOP) | base;
      for (const t of RAYS[s][d]) {
        const p = b[t];
        if (!p) continue;
        if (p === slider || p === (QUEEN | base)) return true;
        break;
      }
    }
    return false;
  }

  /** Squares from which pieces of `by` attack `s`. */
  attackers(s: Square, by: Color): Square[] {
    const b = this.board;
    const base = by << 3;
    const out: Square[] = [];
    for (const t of PAWN_ATTACKS[by ^ 1][s]) if (b[t] === (PAWN | base)) out.push(t);
    for (const t of KNIGHT_TARGETS[s]) if (b[t] === (KNIGHT | base)) out.push(t);
    for (const t of KING_TARGETS[s]) if (b[t] === (KING | base)) out.push(t);
    for (let d = 0; d < 8; d++) {
      const t = RAYS[s][d].find((q) => b[q]);
      if (t !== undefined && (b[t] === ((d < 4 ? ROOK : BISHOP) | base) || b[t] === (QUEEN | base))) out.push(t);
    }
    return out;
  }

  inCheck(c: Color = this.side) { return this.attacked(this.kings[c], other(c)); }

  /** Moves that follow how the pieces move but may leave one's own king in check. */
  pseudoMoves(noisyOnly = false): Move[] {
    const out: Move[] = [];
    const { board: b, side } = this;
    const push = side === WHITE ? 8 : -8;
    const startRank = side === WHITE ? 1 : 6;
    const lastRank = side === WHITE ? 7 : 0;
    for (let s = 0; s < 64; s++) {
      const p = b[s];
      if (!p || p >> 3 !== side) continue;
      const t = p & 7;
      if (t === PAWN) {
        const pawnMove = (to: Square, flags: number) => {
          if (rankOf(to) === lastRank) for (const promo of PROMOTIONS) out.push(packMove(s, to, promo, flags));
          else out.push(packMove(s, to, 0, flags));
        };
        for (const to of PAWN_ATTACKS[side][s]) {
          if (b[to] && b[to] >> 3 !== side) pawnMove(to, FLAG_CAPTURE);
          else if (to === this.ep) out.push(packMove(s, to, 0, FLAG_CAPTURE | FLAG_EP));
        }
        const one = s + push;
        if (!b[one] && (!noisyOnly || rankOf(one) === lastRank)) {
          pawnMove(one, 0);
          if (rankOf(s) === startRank && !b[one + push]) out.push(packMove(s, one + push, 0, FLAG_DOUBLE));
        }
        continue;
      }
      if (t === KNIGHT || t === KING) {
        for (const to of (t === KNIGHT ? KNIGHT_TARGETS : KING_TARGETS)[s]) {
          if (!b[to]) { if (!noisyOnly) out.push(packMove(s, to)); }
          else if (b[to] >> 3 !== side) out.push(packMove(s, to, 0, FLAG_CAPTURE));
        }
        if (t === KING && !noisyOnly) this.castles(s, out);
        continue;
      }
      for (let d = t === BISHOP ? 4 : 0, end = t === ROOK ? 4 : 8; d < end; d++) {
        for (const to of RAYS[s][d]) {
          if (!b[to]) { if (!noisyOnly) out.push(packMove(s, to)); continue; }
          if (b[to] >> 3 !== side) out.push(packMove(s, to, 0, FLAG_CAPTURE));
          break;
        }
      }
    }
    return out;
  }

  private castles(king: Square, out: Move[]) {
    const { board: b, side } = this;
    const rights = this.castling >> (side * 2);
    const enemy = other(side);
    if (!(rights & 3) || this.attacked(king, enemy)) return;
    // The king's destination is checked by the legality filter; here only the square it crosses matters.
    if (rights & 1 && !b[king + 1] && !b[king + 2] && !this.attacked(king + 1, enemy)) out.push(packMove(king, king + 2, 0, FLAG_CASTLE));
    if (rights & 2 && !b[king - 1] && !b[king - 2] && !b[king - 3] && !this.attacked(king - 1, enemy)) out.push(packMove(king, king - 2, 0, FLAG_CASTLE));
  }

  legalMoves(): Move[] {
    return this.pseudoMoves().filter((m) => {
      this.make(m);
      const ok = !this.inCheck(other(this.side));
      this.unmake();
      return ok;
    });
  }

  make(m: Move) {
    const from = moveFrom(m), to = moveTo(m), promo = movePromo(m), flags = moveFlags(m);
    const side = this.side;
    const piece = this.board[from];
    const capSq = flags & FLAG_EP ? to + (side === WHITE ? -8 : 8) : to;
    const captured = flags & FLAG_CAPTURE ? this.board[capSq] : 0;
    this.stack.push({ move: m, captured, castling: this.castling, ep: this.ep, half: this.half, lo: this.lo, hi: this.hi });

    if (this.ep >= 0) { this.lo ^= EP_LO[this.ep & 7]; this.hi ^= EP_HI[this.ep & 7]; }
    if (captured) this.lift(capSq);
    this.lift(from);
    this.put(to, promo ? makePiece(side, promo) : piece);
    if (flags & FLAG_CASTLE) {
      const [rf, rt] = rookPath(to);
      const rook = this.board[rf];
      this.lift(rf);
      this.put(rt, rook);
    }
    const rights = this.castling & CASTLE_KEEP[from] & CASTLE_KEEP[to];
    if (rights !== this.castling) {
      this.lo ^= CASTLE_LO[this.castling] ^ CASTLE_LO[rights];
      this.hi ^= CASTLE_HI[this.castling] ^ CASTLE_HI[rights];
      this.castling = rights;
    }
    this.half = captured || (piece & 7) === PAWN ? 0 : this.half + 1;
    if (side === BLACK) this.full++;
    this.side = other(side);
    this.lo ^= SIDE_LO; this.hi ^= SIDE_HI;
    this.setEp(flags & FLAG_DOUBLE ? (from + to) >> 1 : -1);
  }

  unmake() {
    const u = this.stack.pop();
    if (!u) throw new Error('Nothing to undo');
    const from = moveFrom(u.move), to = moveTo(u.move), flags = moveFlags(u.move);
    this.side = other(this.side);
    const side = this.side;
    const piece = movePromo(u.move) ? makePiece(side, PAWN) : this.board[to];
    this.board[to] = 0;
    this.board[from] = piece;
    if ((piece & 7) === KING) this.kings[side] = from;
    if (u.captured) this.board[flags & FLAG_EP ? to + (side === WHITE ? -8 : 8) : to] = u.captured;
    if (flags & FLAG_CASTLE) {
      const [rf, rt] = rookPath(to);
      this.board[rf] = this.board[rt];
      this.board[rt] = 0;
    }
    this.castling = u.castling; this.ep = u.ep; this.half = u.half; this.lo = u.lo; this.hi = u.hi;
    if (side === BLACK) this.full--;
  }

  /** Passes the turn (used only by the search). */
  makeNull() {
    this.stack.push({ move: 0, captured: 0, castling: this.castling, ep: this.ep, half: this.half, lo: this.lo, hi: this.hi });
    if (this.ep >= 0) { this.lo ^= EP_LO[this.ep & 7]; this.hi ^= EP_HI[this.ep & 7]; this.ep = -1; }
    this.side = other(this.side);
    this.lo ^= SIDE_LO; this.hi ^= SIDE_HI;
  }

  unmakeNull() {
    const u = this.stack.pop()!;
    this.side = other(this.side);
    this.ep = u.ep; this.lo = u.lo; this.hi = u.hi;
  }

  /** Neither side can give mate by any sequence of moves (standard cases). */
  insufficientMaterial(): boolean {
    let knights = 0;
    const bishops = new Set<number>();
    for (let s = 0; s < 64; s++) {
      const t = this.board[s] & 7;
      if (!t || t === KING) continue;
      if (t === KNIGHT) knights++;
      else if (t === BISHOP) bishops.add((fileOf(s) + rankOf(s)) & 1);
      else return false;
    }
    return knights ? knights === 1 && bishops.size === 0 : bishops.size <= 1;
  }

  /** `c` has no material to give mate even with the opponent's help. */
  cannotWin(c: Color): boolean {
    const mine: number[] = [];
    let enemyHelpers = false;
    for (const p of this.board) {
      if (!p || (p & 7) === KING) continue;
      if (p >> 3 === c) mine.push(p & 7); else enemyHelpers = true;
    }
    if (mine.length === 0 || this.insufficientMaterial()) return true;
    return mine.length === 1 && (mine[0] === KNIGHT || mine[0] === BISHOP) && !enemyHelpers;
  }
}

/** The rook's origin and destination, from the king's final square. */
export const rookPath = (kingTo: Square): [Square, Square] =>
  fileOf(kingTo) === 6 ? [kingTo + 1, kingTo - 1] : [kingTo - 2, kingTo + 1];
