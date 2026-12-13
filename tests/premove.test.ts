import { describe, expect, it } from 'vitest';
import { Position, START_FEN } from '../src/core/position';
import { premoves } from '../src/core/premove';
import { parseSquare, squareName } from '../src/core/types';
import { HumanSource, Match } from '../src/match/match';

const from = (fen: string, sq: string) => (premoves(Position.fromFen(fen)).get(parseSquare(sq)) ?? []);
const names = (fen: string, sq: string) => from(fen, sq).map((t) => squareName(t.to)).sort();
const tick = () => new Promise((r) => setTimeout(r));

describe('possible premoves', () => {
  it('opening: normal advances, and pawn captures only where a piece can arrive', () => {
    // Black moves first here; White waits.
    const fen = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';
    expect(names(fen, 'e4')).toEqual(['d5', 'e5', 'f5']);
    expect(names(fen, 'g1')).toEqual(['e2', 'f3', 'h3']);
    expect(names(fen, 'a1')).toEqual([]);
  });

  it('recapturing on one\'s own piece is valid, but not suggested', () => {
    const fen = '4k3/8/8/3p4/4P3/3P4/8/4K3 b - - 0 1';
    expect(from(fen, 'd3')).toContainEqual({ to: parseSquare('e4'), capture: false, quiet: true });
  });

  it('en passant the opponent has not allowed yet', () => {
    expect(names('4k3/3p4/8/4P3/8/8/8/4K3 b - - 0 1', 'e5')).toEqual(['d6', 'e6']);
  });

  it('castling after the enemy rook leaves the file; never if it cannot leave', () => {
    expect(names('4kr2/8/8/8/8/8/8/4K2R b K - 0 1', 'e1')).toContain('g1');
    // Wherever this bishop goes, it keeps attacking f1.
    expect(names('4k3/8/8/8/8/8/8/4Kb1R b K - 0 1', 'e1')).not.toContain('g1');
  });

  it('does not change the position', () => {
    const p = Position.fromFen(START_FEN), key = p.key();
    premoves(p);
    expect(p.key()).toBe(key); expect(p.toFen()).toBe(START_FEN);
  });

  it('is fast enough for a click, even in an open position', () => {
    const p = Position.fromFen('r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1');
    premoves(p);
    const t = performance.now();
    for (let i = 0; i < 20; i++) premoves(p);
    const each = (performance.now() - t) / 20;
    console.log(`premoves: ${each.toFixed(2)} ms`);
    expect(each).toBeLessThan(30);
  });
});

describe('running the premove', () => {
  const setup = (time: { baseMs: number; incrementMs: number } | null = null) => {
    let now = 0;
    const white = new HumanSource(), black = new HumanSource();
    const match: Match = new Match([white, black], time, { move() {}, undo() {}, end() {} }, () => now);
    const play = async (s: HumanSource, a: string, b: string) => { s.submit(match.game.find(parseSquare(a), parseSquare(b))!); await tick(); };
    const sans = () => match.game.records.map((r) => r.san).join(' ');
    match.start();
    return { white, black, match, play, sans, advance: (ms: number) => { now += ms; } };
  };

  it('goes in as soon as the opponent moves, without costing clock time', async () => {
    const t = setup({ baseMs: 60000, incrementMs: 0 });
    await t.play(t.white, 'e2', 'e4');
    let plan = true;
    t.white.ahead = () => { if (!plan) return undefined; plan = false; return t.match.game.find(parseSquare('g1'), parseSquare('f3')); };
    t.advance(5000);
    await t.play(t.black, 'e7', 'e5');
    expect(t.sans()).toBe('e4 e5 Nf3');
    expect(t.match.clock!.remaining(0)).toBe(60000); expect(t.match.clock!.remaining(1)).toBe(55000);
    expect(t.black.waiting).toBe(true); expect(t.white.waiting).toBe(false);
  });

  it('if it became impossible, the turn goes on as usual', async () => {
    const t = setup();
    await t.play(t.white, 'e2', 'e4');
    t.white.ahead = () => t.match.game.find(parseSquare('e4'), parseSquare('d5'));
    await t.play(t.black, 'e7', 'e5');
    expect(t.sans()).toBe('e4 e5'); expect(t.white.waiting).toBe(true);
    await t.play(t.white, 'd2', 'd4'); expect(t.sans()).toBe('e4 e5 d4');
  });

  it('with the game paused, waits for the return', async () => {
    const t = setup();
    await t.play(t.white, 'e2', 'e4');
    t.white.ahead = () => t.match.game.find(parseSquare('d2'), parseSquare('d4'));
    t.black.submit(t.match.game.find(parseSquare('e7'), parseSquare('e5'))!); t.match.pause();
    await tick(); expect(t.sans()).toBe('e4');
    t.match.resume(); await tick(); expect(t.sans()).toBe('e4 e5 d4');
  });
});
