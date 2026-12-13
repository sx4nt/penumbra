import { describe, expect, it } from 'vitest';
import { isBrilliant } from '../src/ai/judge';
import { LEVELS, chooseMove } from '../src/ai/levels';
import { MATE, Searcher, exchange } from '../src/ai/search';
import { Game } from '../src/core/game';
import { Position } from '../src/core/position';
import { moveName, parseSquare } from '../src/core/types';

const best = (fen: string, depth = 6, timeMs = 3000) => {
  const r = new Searcher().search(Position.fromFen(fen), { depth, timeMs });
  return { ...r, name: moveName(r.move) };
};
const find = (fen: string, u: string) => new Game(fen).find(parseSquare(u), parseSquare(u.slice(2)))!;

describe('search', () => {
  it('mate in 1', () => expect(best('6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1').name).toBe('d1d8'));
  it('mate in 2 with a sacrifice (smothered mate)', () => {
    const r = best('6rk/5Npp/8/8/8/1Q6/6PP/7K w - - 0 1');
    expect(r.score).toBeGreaterThan(MATE - 10);
  });
  it('defends against mate', () => {
    const g = new Game('6k1/5ppp/8/8/8/8/5PPP/3R2K1 b - - 0 1');
    g.play(best(g.position.toFen()).move);
    expect(Math.max(...new Searcher().scoreMoves(g.position, 1).map((m) => m.score))).toBeLessThan(MATE - 10);
  });
  it('takes a loose piece and leaves a defended one', () => {
    expect(best('4k3/8/8/3n4/8/8/8/3RK3 w - - 0 1', 4).name).toBe('d1d5');
    expect(best('4k3/8/2p5/3p4/8/8/3Q4/4K3 w - - 0 1', 4).name).not.toBe('d2d5');
  });
  it('avoids stalemate when winning', () => {
    const g = new Game('7k/8/5K2/6Q1/8/8/8/8 w - - 0 1');
    g.play(best(g.position.toFen()).move);
    expect(g.outcome()?.reason).not.toBe('stalemate');
  });
  it('exchange balance', () => {
    const fen = '4k3/8/2p5/3p4/8/2N5/8/3RK3 w - - 0 1';
    expect(exchange(Position.fromFen(fen), find(fen, 'c3d5'))).toBe(100 - 320 + 100);
    const protectedPawn = '4k3/8/2p5/3p4/8/8/8/3RK3 w - - 0 1';
    expect(exchange(Position.fromFen(protectedPawn), find(protectedPawn, 'd1d5'))).toBe(100 - 500);
  });
  it('respects the time and gives the position back intact', () => {
    const pos = Position.fromFen('r1bqkb1r/pppp1ppp/2n2n2/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4');
    const fen = pos.toFen(), t = performance.now();
    new Searcher().search(pos, { depth: 40, timeMs: 300 });
    expect(performance.now() - t).toBeLessThan(420);
    expect(pos.toFen()).toBe(fen);
  });
  it('mates with rook and king', () => {
    const g = new Game('8/8/8/4k3/8/8/8/R3K3 w - - 0 1');
    const s = new Searcher();
    const past: number[] = [];
    while (!g.outcome() && g.records.length < 100) {
      const r = s.search(g.position, { depth: 8, timeMs: 120 }, past);
      past.push(g.position.lo, g.position.hi);
      g.play(r.move);
    }
    expect(g.outcome()?.reason).toBe('checkmate');
  }, 30000);
});

describe('levels', () => {
  it('all of them play legal moves in varied positions', () => {
    for (const fen of ['rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', '8/PPP4k/8/8/8/8/4Kppp/8 w - - 0 1', '7k/8/8/8/8/5Q2/8/K7 b - - 0 1']) {
      for (const l of LEVELS) expect(Position.fromFen(fen).legalMoves()).toContain(chooseMove(new Searcher(), fen, l, [], 60));
    }
  });
});

describe('brilliant move', () => {
  const judge = (fen: string, u: string) => isBrilliant(new Searcher(), fen, find(fen, u), []);
  it.each([
    ['smothered mate: queen given up on g8', '5r1k/6pp/7N/8/2Q5/8/6PP/7K w - - 0 1', 'c4g8', true],
    ['Légal\'s mate', 'rn1qkbnr/ppp2p1p/3p2p1/4p3/2B1P1b1/2N2N2/PPPP1PPP/R1BQK2R w KQkq - 0 5', 'f3e5', true],
    ['an ordinary capture', '4k3/8/8/3n4/8/8/8/3RK3 w - - 0 1', 'd1d5', false],
    ['gives a piece for nothing', 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', 'b1a3', false],
    ['mistake: loose queen', 'rnbqkbnr/ppp1pppp/8/3p4/8/4P3/PPPP1PPP/RNBQKBNR w KQkq - 0 2', 'd1g4', false],
    ['a queen trade', 'rnb1kbnr/ppp2ppp/8/3qp3/3Q4/8/PPP1PPPP/RNB1KBNR w KQkq - 0 1', 'd4d5', false],
  ])('%s', (_n, fen, u, expected) => expect(judge(fen, u)).toBe(expected), 15000);
});
