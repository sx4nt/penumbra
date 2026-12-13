import { describe, expect, it } from 'vitest';
import { Game } from '../src/core/game';
import { Position, START_FEN } from '../src/core/position';
import { moveName, parseSquare, type PieceType } from '../src/core/types';

const perft = (p: Position, d: number): number => {
  if (d === 0) return 1;
  let n = 0;
  for (const m of p.legalMoves()) { p.make(m); n += perft(p, d - 1); p.unmake(); }
  return n;
};
const play = (g: Game, line: string) => {
  for (const u of line.split(' ')) {
    const m = g.find(parseSquare(u), parseSquare(u.slice(2)), (u[4] ? '  nbrq'.indexOf(u[4]) : 0) as PieceType);
    if (m === undefined) throw new Error(`ilegal: ${u} em ${g.position.toFen()}`);
    g.play(m);
  }
  return g;
};
const names = (fen: string) => Position.fromFen(fen).legalMoves().map(moveName);

describe('move counting (perft)', () => {
  it.each([
    ['starting position', START_FEN, 4, 197281],
    ['kiwipete', 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1', 3, 97862],
    ['endings and en passant', '8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1', 4, 43238],
    ['promotions', 'r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1', 3, 9467],
    ['position 5', 'rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8', 3, 62379],
    ['position 6', 'r4rk1/1pp1qppp/p1np1n2/2b1p1B1/2B1P1b1/P1NP1N2/1PP1QPPP/R4RK1 w - - 0 10', 3, 89890],
  ])('%s', (_n, fen, depth, nodes) => expect(perft(Position.fromFen(fen), depth)).toBe(nodes));

  it('undoing restores everything, including the key', () => {
    const p = Position.fromFen('r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1');
    const before = [p.toFen(), p.lo, p.hi, ...p.kings];
    for (const m of p.legalMoves()) {
      p.make(m);
      const again = Position.fromFen(p.toFen());
      expect([again.lo, again.hi]).toEqual([p.lo, p.hi]);
      p.unmake();
      expect([p.toFen(), p.lo, p.hi, ...p.kings]).toEqual(before);
    }
  });
});

describe('castling', () => {
  it('allows both sides', () => {
    const m = names('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1');
    expect(m).toContain('e1g1'); expect(m).toContain('e1c1');
  });
  it('forbids it in check, through check and into check', () => {
    expect(names('4k3/8/8/8/4r3/8/8/R3K2R w KQ - 0 1').filter((x) => x === 'e1g1' || x === 'e1c1')).toEqual([]);
    expect(names('4k3/8/8/8/5r2/8/8/R3K2R w KQ - 0 1')).not.toContain('e1g1');
    expect(names('4k3/8/8/8/6r1/8/8/R3K2R w KQ - 0 1')).not.toContain('e1g1');
  });
  it('allows the long one with b1 attacked', () => expect(names('4k3/8/8/8/1r6/8/8/R3K3 w Q - 0 1')).toContain('e1c1'));
  it('loses the right when the rook is captured', () => {
    const g = play(new Game('r3k2r/8/8/8/8/8/6b1/R3K2R b KQkq - 0 1'), 'g2h1');
    expect(g.position.castling & 1).toBe(0);
  });
});

describe('en passant', () => {
  it('captures the right pawn and is gone on the next move', () => {
    const g = play(new Game(), 'e2e4 a7a6 e4e5 d7d5');
    const r = g.play(g.find(parseSquare('e5'), parseSquare('d6'))!);
    expect(r.enPassant).toBe(true); expect(r.capturedSquare).toBe(parseSquare('d5')); expect(r.san).toBe('exd6');
    const h = play(new Game(), 'e2e4 a7a6 e4e5 d7d5 a2a3 a6a5');
    expect(h.find(parseSquare('e5'), parseSquare('d6'))).toBeUndefined();
  });
  it('is forbidden when it exposes the king', () => expect(names('8/8/8/K2pP2r/8/8/8/4k3 w - d6 0 1')).not.toContain('e5d6'));
});

describe('end of the game', () => {
  it('fool\'s mate', () => {
    const g = play(new Game(), 'f2f3 e7e5 g2g4 d8h4');
    expect(g.outcome()).toEqual({ winner: 1, reason: 'checkmate' });
    expect(g.last!.san).toBe('Qh4#');
  });
  it('stalemate', () => expect(new Game('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1').outcome()?.reason).toBe('stalemate'));
  it('threefold repetition, and undoing cancels it', () => {
    const g = play(new Game(), 'g1f3 g8f6 f3g1 f6g8 g1f3 g8f6 f3g1');
    expect(g.outcome()).toBeNull();
    play(g, 'f6g8');
    expect(g.outcome()?.reason).toBe('repetition');
    g.undo();
    expect(g.outcome()).toBeNull();
  });
  it('fifty moves', () => {
    const g = new Game('4k3/8/8/8/8/8/4R3/4K3 w - - 99 80');
    play(g, 'e1d1');
    expect(g.outcome()?.reason).toBe('fifty');
  });
  it('mate on the hundredth half-move beats the fifty-move rule', () => {
    const g = new Game('7k/8/6K1/8/8/8/8/R7 w - - 99 80');
    play(g, 'a1a8');
    expect(g.outcome()?.reason).toBe('checkmate');
  });
  it.each([
    ['8/8/4k3/8/8/3K4/8/8 w - - 0 1', true],
    ['8/8/4k3/8/8/3KN3/8/8 w - - 0 1', true],
    ['8/8/4kb2/8/8/3KB3/8/8 w - - 0 1', true],
    ['8/8/4k1b1/8/8/3KB3/8/8 w - - 0 1', false],
    ['8/8/4k1b1/8/8/3K1B2/8/8 w - - 0 1', true],
    ['8/8/4k3/8/8/3KNN2/8/8 w - - 0 1', false],
    ['8/8/4k3/7p/8/3K4/8/8 w - - 0 1', false],
  ])('insufficient material %s', (fen, dead) => expect(Position.fromFen(fen).insufficientMaterial()).toBe(dead));
  it('time out: whoever cannot win', () => {
    const p = Position.fromFen('8/8/4k3/7p/8/3K4/8/8 w - - 0 1');
    expect(p.cannotWin(0)).toBe(true); expect(p.cannotWin(1)).toBe(false);
  });
});

describe('notation and protection', () => {
  it('disambiguates by file, rank and square', () => {
    expect(play(new Game('4k3/8/8/8/8/8/8/R4RK1 w - - 0 1'), 'a1d1').last!.san).toBe('Rad1');
    expect(play(new Game('R7/4k3/8/8/8/8/4K3/R7 w - - 0 1'), 'a1a4').last!.san).toBe('R1a4');
    expect(play(new Game('1k6/8/8/8/4Q2Q/8/8/K6Q w - - 0 1'), 'h4e1').last!.san).toBe('Qh4e1');
  });
  it('does not disambiguate because of a pinned piece', () =>
    expect(play(new Game('4r1k1/8/8/8/8/2N5/4N3/4K3 w - - 0 1'), 'c3d5').last!.san).toBe('Nd5'));
  it('promotion with capture and check', () =>
    expect(play(new Game('r3k3/1P6/8/8/8/8/8/4K3 w - - 0 1'), 'b7a8q').last!.san).toBe('bxa8=Q+'));
  it('refuses an illegal move without changing the game', () => {
    const g = new Game(); const fen = g.position.toFen();
    expect(() => g.play(12 | (36 << 6))).toThrow();
    expect(g.position.toFen()).toBe(fen);
  });
});
