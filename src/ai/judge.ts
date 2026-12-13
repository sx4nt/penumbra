import { Position } from '../core/position';
import { KING, PAWN, moveFlags, FLAG_CAPTURE, moveTo, movePromo, type Color, type Move, type Square } from '../core/types';
import { VALUE } from './evaluate';
import { MATE, recapture, type Searcher } from './search';

/** Pieces of `c` the opponent can take at a profit, and how much each would win. */
function hanging(pos: Position, c: Color): Map<Square, number> {
  const out = new Map<Square, number>();
  for (let s = 0; s < 64; s++) {
    const p = pos.board[s];
    if (!p || p >> 3 !== c || (p & 7) === KING || (p & 7) === PAWN) continue;
    const loss = recapture(pos, s);
    if (loss > 0) out.set(s, loss);
  }
  return out;
}

/**
 * A move is brilliant when it gives up material on purpose, is still
 * practically the best one, and the position was not winning anyway.
 */
export function isBrilliant(searcher: Searcher, fen: string, move: Move, past: readonly number[], timeMs = 450): boolean {
  const pos = Position.fromFen(fen);
  const side = pos.side;
  if (movePromo(move) || pos.legalMoves().length < 3) return false;
  const captured = moveFlags(move) & FLAG_CAPTURE ? VALUE[pos.board[moveTo(move)] & 7] || 100 : 0;

  const wasInCheck = pos.inCheck();
  let before = new Map<Square, number>();
  if (!wasInCheck) { pos.makeNull(); before = hanging(pos, side); pos.unmakeNull(); }
  pos.make(move);
  const after = hanging(pos, side);
  pos.unmake();
  let offered = 0;
  for (const [sq, loss] of after) if (sq === moveTo(move) || !before.has(sq)) offered = Math.max(offered, loss);
  if (offered - captured < 180) return false;

  const best = searcher.search(pos, { depth: 7, timeMs: timeMs / 2 }, past);
  let score = best.score;
  if (best.move !== move) {
    pos.make(move);
    score = -searcher.search(pos, { depth: Math.max(1, best.depth - 1), timeMs: timeMs / 2 }, [...past, 0, 0]).score;
    pos.unmake();
  }
  if (score < best.score - 45 || score < 20) return false;

  // Was the advantage already decisive without the sacrifice? Then it is not brilliant, unless it forces mate.
  const others = pos.legalMoves().filter((m) => m !== move);
  const alternative = Math.max(...others.map((m) => {
    pos.make(m);
    const s = pos.legalMoves().length ? -searcher.search(pos, { depth: 3, timeMs: 25 }).score : pos.inCheck() ? MATE : 0;
    pos.unmake();
    return s;
  }));
  const forcedMate = score > MATE - 100 && alternative < MATE - 100;
  return alternative < 700 || forcedMate;
}
