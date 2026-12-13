import { fileOf, rankOf, squareAt, type Square } from '../core/types';

/** The world has its origin at the center of the board, y down, and each square measures 100 units. */
export const CELL = 100;
export const HALF = CELL * 4;
export interface Point { x: number; y: number }

export class Orientation {
  flipped = false;

  cell(s: Square): { col: number; row: number } {
    return this.flipped ? { col: 7 - fileOf(s), row: rankOf(s) } : { col: fileOf(s), row: 7 - rankOf(s) };
  }

  center(s: Square): Point {
    const { col, row } = this.cell(s);
    return { x: (col - 3.5) * CELL, y: (row - 3.5) * CELL };
  }

  squareAt(p: Point): Square | null {
    const col = Math.floor(p.x / CELL) + 4, row = Math.floor(p.y / CELL) + 4;
    if (col < 0 || col > 7 || row < 0 || row > 7) return null;
    return this.flipped ? squareAt(7 - col, row) : squareAt(col, 7 - row);
  }
}

/** Squares between two aligned pieces, ends included; only the ends if they are not aligned (knight). */
export function squaresAlong(a: Square, b: Square): Square[] {
  const df = fileOf(b) - fileOf(a), dr = rankOf(b) - rankOf(a);
  const n = Math.max(Math.abs(df), Math.abs(dr));
  if (n === 0 || (df && dr && Math.abs(df) !== Math.abs(dr))) return [a, b];
  return Array.from({ length: n + 1 }, (_, i) => squareAt(fileOf(a) + Math.sign(df) * i, rankOf(a) + Math.sign(dr) * i));
}
