import type { Position } from './position';
import { moveFrom, moveTo, type Square } from './types';

export interface Target {
  to: Square;
  capture: boolean;
  /** Valid, but not shown as a suggestion. */
  quiet?: boolean;
}

/**
 * Moves that whoever is waiting can set up in advance: those that would be legal after
 * at least one reply by the opponent. Grouped by origin square.
 *
 * A destination holding one's own piece is included only if the opponent can capture it. Suggesting that square
 * would give away that the piece is under threat, so it comes marked as `quiet`.
 */
export function premoves(p: Position): Map<Square, Target[]> {
  const rival = p.side, before = Int8Array.from(p.board);
  const seen = new Set<number>();
  for (const reply of p.legalMoves()) {
    p.make(reply);
    for (const m of p.legalMoves()) seen.add(moveFrom(m) | (moveTo(m) << 6));
    p.unmake();
  }
  const out = new Map<Square, Target[]>();
  for (const key of seen) {
    const from = key & 63, to = key >> 6, there = before[to];
    const theirs = there !== 0 && there >> 3 === rival;
    const list = out.get(from) ?? [];
    list.push({ to, capture: theirs, quiet: there !== 0 && !theirs });
    out.set(from, list);
  }
  return out;
}
