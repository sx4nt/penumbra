import { Game } from '../core/game';
import { Position } from '../core/position';
import { parseSquare, type Move } from '../core/types';
import { Searcher } from './search';

/** Its name and description live in the translation files, under `levels`. */
export type LevelKey = 'beginner' | 'casual' | 'club' | 'experienced' | 'strong' | 'ruthless' | 'maximum';

export interface Level {
  id: number;
  key: LevelKey;
  /** Rating on this game's own scale; the gaps come from games between the levels. */
  elo: number;
  depth: number;
  timeMs: number;
  /** Deviation, in centipawns, added to the evaluation of each move. */
  noise: number;
  /** Chance of playing without thinking. */
  slip: number;
  book: boolean;
}

/*
 * The ratings come from games between neighbouring levels (tests/arena.mjs). Similar programs punish each other's mistakes
 * far more than people do, so the measured gaps are multiplied by 0.6. The anchor is Beginner at 500.
 * Measured gaps between neighbours, from the bottom up: 417, 352, 400, 552, 446, 585 (30 to 126 games per pair).
 */
export const LEVELS: Level[] = [
  { id: 0, key: 'beginner', elo: 500, depth: 1, timeMs: 300, noise: 170, slip: 0.2, book: false },
  { id: 1, key: 'casual', elo: 750, depth: 1, timeMs: 500, noise: 85, slip: 0.06, book: false },
  { id: 2, key: 'club', elo: 960, depth: 2, timeMs: 700, noise: 95, slip: 0.03, book: true },
  { id: 3, key: 'experienced', elo: 1200, depth: 2, timeMs: 900, noise: 50, slip: 0.01, book: true },
  { id: 4, key: 'strong', elo: 1530, depth: 3, timeMs: 1200, noise: 24, slip: 0, book: true },
  { id: 5, key: 'ruthless', elo: 1800, depth: 4, timeMs: 1500, noise: 0, slip: 0, book: true },
  { id: 6, key: 'maximum', elo: 2150, depth: 40, timeMs: 1800, noise: 0, slip: 0, book: true },
];

/** First moves of well-known openings, to vary the games. */
const LINES = [
  'e2e4 e7e5 g1f3 b8c6 f1b5 a7a6 b5a4 g8f6 e1g1', 'e2e4 e7e5 g1f3 b8c6 f1c4 f8c5 c2c3 g8f6', 'e2e4 e7e5 g1f3 b8c6 d2d4 e5d4 f3d4 g8f6',
  'e2e4 e7e5 g1f3 g8f6 f3e5 d7d6 e5f3 f6e4', 'e2e4 e7e5 b1c3 g8f6 f2f4 d7d5', 'e2e4 c7c5 g1f3 d7d6 d2d4 c5d4 f3d4 g8f6 b1c3 a7a6',
  'e2e4 c7c5 g1f3 b8c6 d2d4 c5d4 f3d4 g7g6', 'e2e4 c7c5 c2c3 d7d5 e4d5 d8d5 d2d4', 'e2e4 e7e6 d2d4 d7d5 b1c3 g8f6 c1g5', 'e2e4 e7e6 d2d4 d7d5 e4e5 c7c5 c2c3 b8c6',
  'e2e4 c7c6 d2d4 d7d5 b1c3 d5e4 c3e4 c8f5', 'e2e4 c7c6 d2d4 d7d5 e4e5 c8f5 g1f3 e7e6', 'e2e4 d7d5 e4d5 d8d5 b1c3 d5a5 d2d4', 'e2e4 d7d6 d2d4 g8f6 b1c3 g7g6',
  'd2d4 d7d5 c2c4 e7e6 b1c3 g8f6 c1g5 f8e7', 'd2d4 d7d5 c2c4 c7c6 g1f3 g8f6 b1c3 d5c4', 'd2d4 d7d5 c2c4 d5c4 g1f3 g8f6 e2e3', 'd2d4 d7d5 g1f3 g8f6 c1f4 c7c5 e2e3',
  'd2d4 g8f6 c2c4 e7e6 b1c3 f8b4 e2e3 e8g8', 'd2d4 g8f6 c2c4 g7g6 b1c3 f8g7 e2e4 d7d6 g1f3 e8g8', 'd2d4 g8f6 c2c4 g7g6 b1c3 d7d5 c4d5 f6d5', 'd2d4 g8f6 c2c4 e7e6 g1f3 b7b6 g2g3 c8b7',
  'c2c4 e7e5 b1c3 g8f6 g1f3 b8c6', 'c2c4 g8f6 b1c3 e7e6 g1f3 d7d5', 'g1f3 d7d5 g2g3 g8f6 f1g2 c7c6 e1g1', 'g1f3 g8f6 c2c4 g7g6 g2g3 f8g7',
];

let book: Map<string, Move[]> | null = null;
export function bookMoves(key: string): Move[] {
  if (!book) {
    book = new Map();
    for (const line of LINES) {
      const g = new Game();
      for (const u of line.split(' ')) {
        const m = g.find(parseSquare(u), parseSquare(u.slice(2)));
        if (m === undefined) throw new Error(`Invalid opening line: ${line}`);
        const k = g.position.key();
        book.set(k, [...(book.get(k) ?? []), m]);
        g.play(m);
      }
    }
  }
  return book.get(key) ?? [];
}

const gaussian = (rnd: () => number) => Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * Math.PI * rnd());

/** Chooses a move with the strength and the flaws of the level. */
export function chooseMove(searcher: Searcher, fen: string, level: Level, past: readonly number[], timeMs = level.timeMs, rnd: () => number = Math.random): Move {
  const pos = Position.fromFen(fen);
  const legal = pos.legalMoves();
  if (legal.length === 1) return legal[0];
  if (level.book) {
    const options = bookMoves(pos.key());
    if (options.length) return options[Math.floor(rnd() * options.length)];
  }
  if (rnd() < level.slip) return legal[Math.floor(rnd() * legal.length)];
  if (level.noise === 0) return searcher.search(pos, { depth: level.depth, timeMs }, past).move;
  return searcher.scoreMoves(pos, level.depth, past)
    .map(({ move, score }) => ({ move, score: score + gaussian(rnd) * level.noise }))
    .reduce((a, b) => (b.score > a.score ? b : a)).move;
}
