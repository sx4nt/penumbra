import { Position } from '../core/position';
import type { Move } from '../core/types';
import { isBrilliant } from './judge';
import { bookMoves } from './levels';
import { MATE, type Searcher } from './search';

/** From best to worst. `book`: a known opening move. */
export type Grade = 'brilliant' | 'best' | 'excellent' | 'good' | 'book' | 'inaccuracy' | 'mistake' | 'blunder';

/** Winning chance, from 0 to 1, for an advantage in centipawns. */
export const chance = (score: number) => 1 / (1 + Math.exp(-0.0037 * Math.max(-2000, Math.min(2000, score))));

/**
 * Compares the move with the best one the search finds. What matters is how much winning chance it cost:
 * losing a pawn in an equal position is serious; a queen up, it barely changes anything.
 * Returns `null` when there was no choice.
 */
export function grade(searcher: Searcher, fen: string, move: Move, past: readonly number[], timeMs = 700): Grade | null {
  const pos = Position.fromFen(fen);
  if (pos.legalMoves().length < 2) return null;
  if (bookMoves(pos.key()).includes(move)) return 'book';
  if (isBrilliant(searcher, fen, move, past)) return 'brilliant';

  const best = searcher.search(pos, { depth: 8, timeMs: timeMs / 2 }, past);
  if (best.move === move) return 'best';
  const before = [pos.lo, pos.hi];
  pos.make(move);
  const score = pos.legalMoves().length
    ? -searcher.search(pos, { depth: Math.max(1, best.depth - 1), timeMs }, [...past, ...before]).score
    : pos.inCheck() ? MATE : 0;
  const loss = chance(best.score) - chance(score);
  // The two searches do not see exactly the same thing; tiny differences do not count against the move.
  if (loss <= 0.004) return 'best';
  if (loss <= 0.025) return 'excellent';
  if (loss <= 0.06) return 'good';
  if (loss <= 0.12) return 'inaccuracy';
  return loss <= 0.22 ? 'mistake' : 'blunder';
}
