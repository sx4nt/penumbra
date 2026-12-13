import type { MoveRecord } from '../core/game';
import { KNIGHT, typeOf, type PieceType } from '../core/types';

/** How a move should be staged. Pure function: the same move always yields the same scene. */
export interface Drama {
  /** 0 = calm move, 1 = the biggest blow possible. */
  power: number;
  /** The piece spins in the air before striking. */
  spin: boolean;
  /** Height of the flight's arc. */
  arc: number;
}

const WEIGHT: Record<PieceType, number> = { 1: 0.12, 2: 0.34, 3: 0.34, 4: 0.52, 5: 0.85, 6: 0 };

export function dramaOf(r: MoveRecord): Drama {
  let power = r.captured ? 0.2 + WEIGHT[typeOf(r.captured)] * 0.6 : 0;
  // A smaller piece taking a bigger one is tastier.
  if (r.captured && WEIGHT[typeOf(r.captured)] > WEIGHT[typeOf(r.piece)] + 0.1) power += 0.12;
  if (r.check) power += 0.16;
  if (r.promotion) power += 0.2;
  if (r.mate) power = 1;
  power = Math.min(1, power);
  return { power, spin: r.mate || (!!r.captured && power >= 0.5), arc: typeOf(r.piece) === KNIGHT ? 58 : r.captured ? 40 : 13 };
}
