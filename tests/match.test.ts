import { describe, expect, it } from 'vitest';
import type { Outcome } from '../src/core/game';
import { parseSquare, type Move } from '../src/core/types';
import { Clock, formatClock } from '../src/match/clock';
import { HumanSource, Match, type MoveSource } from '../src/match/match';
import { FLOOR, expected, newProfile, parseProfile, rate, stakes, type RatedGame, type Score } from '../src/rating/elo';
import { defaults, parseSettings } from '../src/settings';

const flush = () => new Promise((r) => setTimeout(r));
class SlowSource implements MoveSource {
  readonly kind = 'computer';
  asked = 0; cancelled = 0;
  answers: ((m: Move) => void)[] = [];
  request() { this.asked++; return new Promise<Move>((r) => this.answers.push(r)); }
  cancel() { this.cancelled++; }
  dispose() {}
}
function setup(time: { baseMs: number; incrementMs: number } | null, computer = false, fen?: string) {
  let t = 0;
  const log = { moves: [] as string[], undos: 0, ends: [] as Outcome[] };
  const white = new HumanSource(), black = computer ? new SlowSource() : new HumanSource();
  const match = new Match([white, black], time, { move: (r) => log.moves.push(r.san), undo: () => log.undos++, end: (o) => log.ends.push(o) }, () => t, fen);
  match.start();
  const move = (u: string) => match.game.find(parseSquare(u), parseSquare(u.slice(2)))!;
  const play = async (u: string) => { const s = match.sourceOf(match.turn) as HumanSource; s.submit(move(u)); await flush(); };
  return { match, log, play, move, black: black as SlowSource, pass: (ms: number) => { t += ms; match.poll(); } };
}

describe('clock', () => {
  it('only counts down for the side to move and adds the increment', async () => {
    const { match, play, pass } = setup({ baseMs: 60000, incrementMs: 2000 });
    pass(5000); await play('e2e4');
    expect(match.clock!.remaining(0)).toBe(57000); expect(match.clock!.remaining(1)).toBe(60000);
    pass(10000); await play('e7e5');
    expect(match.clock!.remaining(1)).toBe(52000);
  });
  it('a fallen flag ends the game only once', async () => {
    const { log, play, pass } = setup({ baseMs: 1000, incrementMs: 0 });
    await play('e2e4'); pass(1500); pass(1500);
    expect(log.ends).toEqual([{ winner: 0, reason: 'timeout' }]);
  });
  it('a fallen flag against a lone king is a draw', () => {
    const { log, pass } = setup({ baseMs: 1000, incrementMs: 0 }, false, '4k3/8/8/8/8/8/4P3/4K3 w - - 0 1');
    pass(2000);
    expect(log.ends[0]).toEqual({ winner: null, reason: 'timeout-material' });
  });
  it('pause freezes the time', () => {
    const { match, pass, log } = setup({ baseMs: 1000, incrementMs: 0 });
    match.pause(); pass(5000); match.resume(); pass(400);
    expect(log.ends).toEqual([]); expect(match.clock!.remaining(0)).toBe(600);
  });
  it('undo gives the time back', async () => {
    const { match, play, pass } = setup({ baseMs: 60000, incrementMs: 1000 });
    pass(7000); await play('e2e4'); pass(3000);
    match.undo();
    expect([match.clock!.remaining(0), match.clock!.remaining(1)]).toEqual([60000, 60000]);
    expect(match.clock!.active).toBe(0);
  });
  it('formats', () => {
    expect(formatClock(600000)).toBe('10:00'); expect(formatClock(59001)).toBe('1:00'); expect(formatClock(9450)).toBe('0:09,4');
    expect(formatClock(0)).toBe('0:00,0'); expect(formatClock(3661000)).toBe('1:01:01');
  });
  it('rewinding past the history does not break', () => { const c = new Clock({ baseMs: 5, incrementMs: 0 }, () => 0); c.rewind(3); expect(c.remaining(0)).toBe(5); });
});

describe('match', () => {
  it('undoing while the AI thinks discards the old answer', async () => {
    const { match, play, black, log, move } = setup(null, true);
    await play('e2e4');
    const late = move('e7e5');
    expect(match.undo()).toBe(true);
    black.answers[0](late); await flush();
    expect(match.game.records).toHaveLength(0); expect(match.turn).toBe(0); expect(log.undos).toBe(1); expect(black.cancelled).toBeGreaterThan(0);
    await play('d2d4'); expect(log.moves).toEqual(['e4', 'd4']);
  });
  it('against the AI, undo takes back both moves', async () => {
    const { match, play, black, move } = setup(null, true);
    await play('e2e4'); black.answers[0](move('e7e5')); await flush();
    match.undo();
    expect(match.game.records).toHaveLength(0);
  });
  it('a person playing Black does not undo the AI\'s first move', async () => {
    const ai = new SlowSource(), me = new HumanSource();
    const m = new Match([ai, me], null, { move() {}, undo() {}, end() {} });
    m.start(); ai.answers[0](m.game.find(12, 28)!); await flush();
    expect(m.canUndo).toBe(false);
  });
  it('an AI move during the pause only goes in on resume', async () => {
    const { match, play, black, move, log } = setup(null, true);
    await play('e2e4'); match.pause(); black.answers[0](move('e7e5')); await flush();
    expect(log.moves).toEqual(['e4']);
    match.resume(); await flush();
    expect(log.moves).toEqual(['e4', 'e5']);
  });
  it('mate ends the game after announcing the move, and nothing else is accepted', async () => {
    const { match, play, log } = setup(null);
    for (const u of ['f2f3', 'e7e5', 'g2g4', 'd8h4']) await play(u);
    expect(log.moves.at(-1)).toBe('Qh4#'); expect(log.ends).toEqual([{ winner: 1, reason: 'checkmate' }]);
    expect(match.undo()).toBe(false); match.resign(0); expect(log.ends).toHaveLength(1);
  });
});

describe('ELO', () => {
  const g = (score: Score, opponentElo = 1000): Omit<RatedGame, 'before' | 'after'> => ({ date: '2026-12-12', opponent: 'x', opponentElo, color: 0, score, reason: 'checkmate' });
  it('expectation and standard change', () => {
    expect(expected(1000, 1000)).toBe(0.5); expect(expected(1400, 1000)).toBeCloseTo(0.909, 3);
    expect(stakes(newProfile(), 1000)).toEqual({ win: 20, draw: 0, loss: -20 });
    expect(rate(newProfile(), g(1, 1400)).rating).toBe(1036); expect(rate(newProfile(), g(1, 600)).rating).toBe(1004);
  });
  it('K drops to 20 after 30 games', () => {
    let p = newProfile();
    for (let i = 0; i < 30; i++) p = rate(p, g(0.5, p.rating));
    expect(p.rating).toBe(1000); expect(rate(p, g(1)).rating).toBe(1010); expect(p.draws).toBe(30);
  });
  it('has a floor, keeps the best and the history', () => {
    let p = rate(newProfile(), g(1));
    for (let i = 0; i < 300; i++) p = rate(p, g(0, p.rating));
    expect(p.rating).toBe(FLOOR); expect(p.peak).toBe(1020); expect(p.games).toHaveLength(200); expect(p.losses).toBe(300);
  });
  it('saved profile: comes back equal; corrupted becomes new', () => {
    const p = rate(newProfile(), g(1));
    expect(parseProfile(JSON.stringify(p))).toEqual(p);
    for (const bad of [null, '', '{', '[]', 'null', '{"rating":"x"}', JSON.stringify({ ...p, games: [null] })]) expect(parseProfile(bad)).toEqual(newProfile());
  });
});

describe('settings', () => {
  it('keeps what is valid', () => {
    expect(parseSettings('{"music":5,"effects":"nope","hints":false,"master":"1"}')).toEqual({ ...defaults(), music: 1, hints: false });
    for (const bad of [null, '', '{', 'null', '7']) expect(parseSettings(bad)).toEqual(defaults());
  });
});
