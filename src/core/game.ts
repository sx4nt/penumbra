import { Position, START_FEN, rookPath } from './position';
import {
  FLAG_CASTLE, FLAG_EP, KING, PAWN, WHITE,
  colorOf, fileOf, moveFlags, moveFrom, movePromo, moveTo, other, rankOf, squareName, typeOf,
  type Color, type Move, type Piece, type PieceType, type Square,
} from './types';

export interface MoveRecord {
  move: Move;
  ply: number;
  color: Color;
  piece: Piece;
  from: Square;
  to: Square;
  captured: Piece;
  capturedSquare: Square;
  promotion: PieceType | 0;
  /** The rook's path when the move is castling. */
  rook: [Square, Square] | null;
  enPassant: boolean;
  check: boolean;
  mate: boolean;
  /** Pieces giving check after the move. */
  checkers: Square[];
  san: string;
}

export type EndReason =
  | 'checkmate' | 'stalemate' | 'repetition' | 'fifty' | 'material' | 'timeout' | 'timeout-material' | 'resign' | 'agreement';
/** `winner: null` means a draw. */
export interface Outcome { winner: Color | null; reason: EndReason }

const SAN = '  NBRQK';

export class Game {
  readonly position: Position;
  readonly records: MoveRecord[] = [];
  private readonly keys: string[];

  constructor(readonly startFen = START_FEN) {
    this.position = Position.fromFen(startFen);
    this.keys = [this.position.key()];
  }

  get turn(): Color { return this.position.side; }
  get last(): MoveRecord | undefined { return this.records[this.records.length - 1]; }
  legalFrom(s: Square): Move[] { return this.position.legalMoves().filter((m) => moveFrom(m) === s); }

  find(from: Square, to: Square, promo: PieceType | 0 = 0): Move | undefined {
    return this.position.legalMoves().find((m) => moveFrom(m) === from && moveTo(m) === to && movePromo(m) === promo);
  }

  play(move: Move): MoveRecord {
    const pos = this.position;
    const legal = pos.legalMoves();
    if (!legal.includes(move)) throw new Error('Illegal move');
    const from = moveFrom(move), to = moveTo(move), flags = moveFlags(move);
    const piece = pos.board[from];
    const color = pos.side;
    const enPassant = !!(flags & FLAG_EP);
    const capturedSquare = enPassant ? to + (color === WHITE ? -8 : 8) : to;
    const captured = pos.board[capturedSquare];
    const body = this.sanBody(move, legal);
    pos.make(move);
    this.keys.push(pos.key());
    const checkers = pos.attackers(pos.kings[pos.side], color);
    const check = checkers.length > 0;
    const mate = check && pos.legalMoves().length === 0;
    const record: MoveRecord = {
      move, ply: this.records.length + 1, color, piece, from, to, captured, capturedSquare,
      promotion: movePromo(move), rook: flags & FLAG_CASTLE ? rookPath(to) : null, enPassant,
      check, mate, checkers, san: body + (mate ? '#' : check ? '+' : ''),
    };
    this.records.push(record);
    return record;
  }

  /** The board as it was after the first `plies` moves. */
  at(plies: number): { board: ArrayLike<Piece>; turn: Color } {
    const pos = Position.fromFen(this.startFen);
    for (const r of this.records.slice(0, plies)) pos.make(r.move);
    return { board: pos.board, turn: pos.side };
  }

  undo(): MoveRecord | undefined {
    const r = this.records.pop();
    if (r) { this.position.unmake(); this.keys.pop(); }
    return r;
  }

  /** Game end decided by the rules of the board, or `null` if the game goes on. */
  outcome(): Outcome | null {
    const pos = this.position;
    if (pos.legalMoves().length === 0) {
      return pos.inCheck() ? { winner: other(pos.side), reason: 'checkmate' } : { winner: null, reason: 'stalemate' };
    }
    if (pos.insufficientMaterial()) return { winner: null, reason: 'material' };
    const key = this.keys[this.keys.length - 1];
    if (this.keys.filter((k) => k === key).length >= 3) return { winner: null, reason: 'repetition' };
    if (pos.half >= 100) return { winner: null, reason: 'fifty' };
    return null;
  }

  private sanBody(m: Move, legal: Move[]): string {
    const from = moveFrom(m), to = moveTo(m);
    const piece = this.position.board[from];
    const type = typeOf(piece);
    const flags = moveFlags(m);
    if (flags & FLAG_CASTLE) return fileOf(to) === 6 ? 'O-O' : 'O-O-O';
    const capture = flags & 1 ? 'x' : '';
    if (type === PAWN) {
      const promo = movePromo(m);
      return (capture ? 'abcdefgh'[fileOf(from)] + 'x' : '') + squareName(to) + (promo ? '=' + SAN[promo] : '');
    }
    let origin = '';
    if (type !== KING) {
      const rivals = legal.map(moveFrom).filter((s, i) =>
        s !== from && moveTo(legal[i]) === to && this.position.board[s] === piece);
      if (rivals.length) {
        const name = squareName(from);
        if (rivals.every((s) => fileOf(s) !== fileOf(from))) origin = name[0];
        else if (rivals.every((s) => rankOf(s) !== rankOf(from))) origin = name[1];
        else origin = name;
      }
    }
    return SAN[type] + origin + capture + squareName(to);
  }
}

/** Material captured by each color, for the players' panels. */
export const capturedBy = (records: readonly MoveRecord[], c: Color): Piece[] =>
  records.filter((r) => r.captured && colorOf(r.captured) !== c).map((r) => r.captured);
