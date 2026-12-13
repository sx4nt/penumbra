import { describe, expect, it } from 'vitest';
import { grade, type Grade } from '../src/ai/grade';
import { LEVELS, chooseMove } from '../src/ai/levels';
import { Searcher } from '../src/ai/search';
import { Game } from '../src/core/game';
import { parseSquare } from '../src/core/types';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const judge = (fen: string, u: string) => grade(new Searcher(), fen, new Game(fen).find(parseSquare(u), parseSquare(u.slice(2)))!, []);

describe('move ratings', () => {
  it.each<[string, string, string, (Grade | null)[]]>([
    ['a known opening', START, 'e2e4', ['book']],
    ['mate in 1', '6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1', 'd1d8', ['best']],
    ['walks into the fool\'s mate', 'rnbqkbnr/pppp1ppp/8/4p3/8/5P2/PPPPP1PP/RNBQKBNR w KQkq - 0 2', 'g2g4', ['blunder']],
    ['queen given away', 'rnbqkbnr/ppp1pppp/8/3p4/8/4P3/PPPP1PPP/RNBQKBNR w KQkq - 0 2', 'd1g4', ['blunder']],
    ['captures a loose piece', '4k3/8/8/3n4/8/8/8/3RK3 w - - 0 1', 'd1d5', ['best']],
    ['ignores the loose piece', 'r3k3/p4ppp/8/3n4/8/8/P4PPP/3RK3 w - - 0 1', 'a2a3', ['mistake', 'blunder']],
    ['with a huge advantage, letting a pawn go is not a mistake', '4k3/8/8/8/p7/8/8/QR2K3 w - - 0 1', 'e1e2', ['best', 'excellent', 'good']],
    ['stalemates a lost opponent', '7k/8/5K2/6Q1/8/8/8/8 w - - 0 1', 'g5g6', ['blunder']],
    ['the only legal move', '7k/8/8/8/8/8/6q1/7K w - - 0 1', 'h1g2', [null]],
    ['a sacrifice that mates', '5r1k/6pp/7N/8/2Q5/8/6PP/7K w - - 0 1', 'c4g8', ['brilliant']],
  ])('%s', (_n, fen, u, expected) => {
    const g = new Game(fen);
    if (g.find(parseSquare(u), parseSquare(u.slice(2))) === undefined) throw new Error(`exemplo ilegal: ${u}`);
    expect(expected).toContain(judge(fen, u));
  }, 15000);

  it('tells strong play from random play', () => {
    let seed = 11; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const s = new Searcher(), g = new Searcher();
    const bad = (strong: boolean) => {
      const game = new Game(), count: Record<string, number> = {};
      for (let i = 0; i < 36 && !game.outcome(); i++) {
        const fen = game.position.toFen(), legal = game.position.legalMoves();
        const move = strong ? chooseMove(s, fen, { ...LEVELS[6], book: false }, [], 400, rnd) : legal[Math.floor(rnd() * legal.length)];
        const r = grade(g, fen, move, [], 300); count[String(r)] = (count[String(r)] ?? 0) + 1;
        game.play(move);
      }
      console.log(strong ? 'forte' : 'acaso', JSON.stringify(count));
      return ((count.mistake ?? 0) + (count.blunder ?? 0)) / 36;
    };
    expect(bad(true)).toBeLessThan(0.06); expect(bad(false)).toBeGreaterThan(0.25);
  }, 90000);
});
