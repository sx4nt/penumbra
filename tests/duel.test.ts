import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import type { Outcome } from '../src/core/game';
import { Duel, type Link } from '../src/net/duel';
import type { SkinId } from '../src/skins/catalog';
import { PROTOCOL, cleanName, parseFound, parseMessage } from '../src/net/protocol';

/** A make-believe network: delivers late and loses what was on its way when the wire drops. */
class Net {
  up = true;
  wires = new Map<number, { a: Side; b: Side; alive: boolean }>();
  hostSide: Side | null = null;
  next = 1;
  cut() { for (const [id, w] of this.wires) if (w.alive) { w.alive = false; for (const s of [w.a, w.b]) setTimeout(() => s.duel?.receive('close', { id })); } }
}
class Side implements Link {
  duel: Duel | null = null;
  sent: string[] = [];
  constructor(private net: Net) {}
  async host() { this.net.hostSide = this; return { port: 1, standard: true, addresses: [] }; }
  async join() {
    await new Promise((r) => setTimeout(r, 5));
    if (!this.net.up || !this.net.hostSide) return { error: 'refused' as const };
    const id = this.net.next++;
    this.net.wires.set(id, { a: this, b: this.net.hostSide, alive: true });
    return { id };
  }
  send(id: number, message: any) {
    this.sent.push(message.t);
    const w = this.net.wires.get(id);
    const copy = JSON.parse(JSON.stringify(message));
    setTimeout(() => { if (w?.alive) (w.a === this ? w.b : w.a).duel?.receive('message', { id, message: copy }); }, 10);
  }
  drop(id: number) { const w = this.net.wires.get(id); if (w) setTimeout(() => { if (w.alive) { w.alive = false; (w.a === this ? w.b : w.a).duel?.receive('close', { id }); } }, 20); }
  stop() { for (const [id, w] of this.net.wires) if (w.a === this || w.b === this) this.drop(id); if (this.net.hostSide === this) this.net.hostSide = null; }
  find() {} advertise() {} awake() {}
}
function player(net: Net, name: string, skin?: SkinId) {
  const log = { starts: [] as any[], moves: [] as string[], ends: [] as Outcome[], other: [] as string[] };
  const side = new Side(net);
  const duel = new Duel(side, name, {
    start: (g) => { log.starts.push(g); log.moves = []; }, move: (m) => log.moves.push(`${m.ply}:${m.from}-${m.to}`), end: (o) => log.ends.push(o),
    clock: (ms) => log.other.push(`clock ${ms}`), draw: (s) => log.other.push(`draw ${s}`), rematch: () => log.other.push('rematch'),
    lost: () => log.other.push('lost'), back: () => log.other.push('back'), gone: (w) => log.other.push(`gone ${w}`), failed: (w) => log.other.push(`failed ${w}`),
  }, skin);
  side.duel = duel;
  return { duel, side, log, play: (n: number) => { const m = { from: n % 64, to: (n + 1) % 64, promo: 0 as const, left: null }; log.moves.push(`${n}:${m.from}-${m.to}`); duel.move(m); } };
}
const pass = (ms = 100) => vi.advanceTimersByTimeAsync(ms);
async function table(side: 0 | 1 = 0) {
  const net = new Net(), ana = player(net, 'Ana', 'frost'), leo = player(net, 'Leo', 'magma');
  await ana.duel.host(side, { baseMs: 60000, incrementMs: 0 });
  void leo.duel.join('1.1.1.1'); await pass();
  return { net, ana, leo };
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe('network duel', () => {
  it('starts with opposite colors, each seeing the skin of the other, and exchanges moves', async () => {
    const { ana, leo } = await table();
    expect(ana.log.starts).toEqual([{ color: 0, opponent: 'Leo', skin: 'magma', time: { baseMs: 60000, incrementMs: 0 } }]);
    expect(leo.log.starts).toEqual([{ color: 1, opponent: 'Ana', skin: 'frost', time: { baseMs: 60000, incrementMs: 0 } }]);
    ana.play(0); await pass(); leo.play(1); await pass();
    expect(ana.log.moves).toEqual(leo.log.moves); expect(ana.log.moves).toHaveLength(2);
  });

  it('drops in the middle and continues where it stopped, even with a move lost on the way', async () => {
    for (const mover of [0, 1]) {
      const { net, ana, leo } = await table();
      ana.duel.left = () => 5000; leo.duel.left = () => 7000;
      ana.play(0); await pass(); if (mover) { leo.play(1); } else { leo.play(1); await pass(); ana.play(2); }
      net.cut(); await pass(3000);
      expect(ana.log.moves).toEqual(leo.log.moves); expect(ana.log.moves).toHaveLength(mover ? 2 : 3);
      for (const p of [ana, leo]) expect(p.log.other.filter((x) => x === 'lost' || x === 'back')).toEqual(['lost', 'back']);
      expect(ana.log.other).toContain('clock 7000'); expect(leo.log.other).toContain('clock 5000');
    }
  });

  it('random drops never make the games disagree', async () => {
    let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let round = 0; round < 15; round++) {
      const { net, ana, leo } = await table();
      for (let n = 0; n < 40; n++) {
        const p = n % 2 ? leo : ana;
        for (let i = 0; i < 50 && p.log.moves.length < n; i++) await pass(500);
        p.play(n);
        if (rnd() < 0.3) { await pass(rnd() * 25); net.cut(); if (rnd() < 0.3) { await pass(rnd() * 1600); net.cut(); } }
        await pass(rnd() * 30);
      }
      await pass(8000);
      expect(ana.log.moves).toHaveLength(40); expect(ana.log.moves).toEqual(leo.log.moves);
      expect([...ana.log.other, ...leo.log.other].some((x) => x.startsWith('gone'))).toBe(false);
    }
  });

  it('a resignation made during the drop arrives later', async () => {
    const { net, ana, leo } = await table();
    ana.play(0); await pass(); net.cut(); ana.duel.end({ winner: 1, reason: 'resign' }); await pass(4000);
    expect(leo.log.ends).toEqual([{ winner: 1, reason: 'resign' }]);
  });

  it('a draw only with an offer; declining and moving withdraw it', async () => {
    const { ana, leo } = await table();
    ana.duel.offerDraw(); await pass(); expect(leo.duel.theirs.draw).toBe(true);
    leo.duel.declineDraw(); await pass(); expect(ana.log.other).toContain('draw declined');
    ana.duel.offerDraw(); ana.play(0); await pass(); leo.play(1); await pass(); expect(ana.duel.mine.draw).toBe(false);
    leo.duel.offerDraw(); await pass(); ana.duel.end({ winner: null, reason: 'agreement' }); await pass();
    expect(leo.log.ends).toEqual([{ winner: null, reason: 'agreement' }]);
  });

  it('refuses a self-proclaimed win, a draw without an offer and a move out of turn', async () => {
    for (const bad of [{ t: 'end', winner: 1, reason: 'timeout' }, { t: 'end', winner: null, reason: 'agreement' }, { t: 'end', winner: null, reason: 'resign' }, { t: 'move', ply: 0, from: 1, to: 2, promo: 0, left: null }, { t: 'lixo' }]) {
      const { ana, leo } = await table();
      leo.side.send(1, bad); await pass();
      expect(ana.log.other).toEqual(['gone broken']); expect(ana.log.ends).toEqual([]);
    }
  });

  it('crossed endings: both keep the one from whoever opened the room', async () => {
    const { ana, leo } = await table();
    ana.duel.end({ winner: 1, reason: 'resign' }); leo.duel.end({ winner: 0, reason: 'resign' }); await pass();
    expect(ana.log.ends).toEqual([]); expect(leo.log.ends).toEqual([{ winner: 1, reason: 'resign' }]);
  });

  it('a rematch swaps the colors, even if the connection drops on the request', async () => {
    for (const drop of [false, true]) {
      const { net, ana, leo } = await table();
      ana.duel.end({ winner: 1, reason: 'resign' }); await pass();
      leo.duel.askRematch(); await pass(); ana.duel.askRematch(); if (drop) net.cut(); await pass(5000);
      expect(ana.log.starts.map((s) => s.color)).toEqual([0, 1]); expect(leo.log.starts.map((s) => s.color)).toEqual([1, 0]);
      leo.play(0); await pass(); expect(ana.log.moves).toHaveLength(1);
    }
  });

  it('full room, different version, a room that no longer exists and leaving', async () => {
    const { net, ana, leo } = await table();
    const bia = player(net, 'Bia'); void bia.duel.join('x'); await pass(); expect(bia.log.other).toEqual(['failed busy']);
    expect(leo.log.other).toEqual([]);
    const old = new Side(net); const { id } = (await Promise.all([old.join(), pass()]))[0] as { id: number }; const heard: any[] = []; old.duel = { receive: (_t: string, d: any) => heard.push(d.message) } as any;
    old.send(id, { t: 'hello', v: PROTOCOL + 1, name: 'x', seat: null }); await pass(); expect(heard[0]).toEqual({ t: 'refuse', why: 'version' });
    leo.duel.leave(); await pass(); expect(ana.log.other).toEqual(['gone left']);
    const cid = player(net, 'Cid'); void cid.duel.join('x'); await pass(); expect(cid.log.other).toEqual(['failed refused']);
  });
});

describe('messages', () => {
  it('rejects what is malformed and discards strange fields', () => {
    for (const bad of [null, 1, 'x', [], {}, { t: 'move' }, { t: 'move', ply: 0, from: -1, to: 3, promo: 0, left: 1 }, { t: 'move', ply: 0, from: 1, to: 3, promo: 6, left: 1 }, { t: 'start', game: 1, color: 2, time: null }, { t: 'start', game: 1, color: 1, time: { baseMs: 1e99, incrementMs: 0 } }, { t: 'end', winner: 0, reason: 'checkmate' }, { t: 'hello', v: 1 }]) expect(parseMessage(bad)).toBeNull();
    expect(parseMessage({ t: 'bye', x: 1 })).toEqual({ t: 'bye' });
  });
  it('cleans names', () => {
    expect(cleanName('  Ana\n‮  Maria ')).toBe('Ana Maria'); expect(cleanName('')).toBe('Jogador'); expect(cleanName(7)).toBe('Jogador');
    expect(cleanName('x'.repeat(99))).toHaveLength(16); expect(cleanName('<b>oi</b>')).toBe('<b>oi</b>');
  });
  it('filters announcements', () => {
    const ok = { id: 'a', name: 'Ana', address: '1.1.1.1', port: 5, v: 1, color: 0, time: null };
    expect(parseFound([ok, { ...ok, port: 'x' }, null, { ...ok, time: 5 }])).toEqual([ok]); expect(parseFound('x')).toEqual([]);
  });
});
