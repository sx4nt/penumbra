import { createRequire } from 'node:module';
import net from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';

const { Lan, PORT, parseAddress, adapters } = createRequire(import.meta.url)('../electron/lan.cjs');

const open = [];
function peer() {
  const events = [];
  const lan = new Lan((t, d) => events.push([t, d]), '127.0.0.1');
  open.push(lan);
  const until = async (type, ok = () => true) => {
    for (let i = 0; i < 400; i++) {
      const e = events.find(([t, d]) => t === type && ok(d));
      if (e) return e[1];
      await new Promise((r) => setTimeout(r, 25));
    }
    throw new Error(`never arrived: ${type}`);
  };
  return { lan, events, until };
}
afterEach(() => { for (const l of open.splice(0)) l.stop(); });

describe('network transport', () => {
  it('checks addresses', () => {
    expect(parseAddress(' 26.1.2.3 ')).toEqual({ host: '26.1.2.3', port: PORT });
    expect(parseAddress('192.168.0.7:47625')).toEqual({ host: '192.168.0.7', port: 47625 });
    for (const bad of ['', 'abc', '1.2.3', '300.1.1.1', '1.2.3.4:0', '1.2.3.4:99999', 'http://1.2.3.4', null]) expect(parseAddress(bad)).toBeNull();
  });
  it('works out each adapter\'s broadcast address', () => { for (const a of adapters()) expect(a.broadcast).toMatch(/^\d+(\.\d+){3}$/); });

  it('finds, connects, talks and notices the other side leaving', async () => {
    const a = peer(), b = peer();
    const { port } = await a.lan.host({ id: 'x', name: 'Ana' });
    b.lan.find(true);
    const [game] = await b.until('found', (d) => d.length > 0);
    expect(game).toMatchObject({ id: 'x', name: 'Ana', port, address: '127.0.0.1' });
    const { id } = await b.lan.join(`${game.address}:${game.port}`);
    const { id: at } = await a.until('open');
    b.lan.send(id, { t: 'oi', texto: 'ação\n"x"' });
    expect(await a.until('message')).toEqual({ id: at, message: { t: 'oi', texto: 'ação\n"x"' } });
    b.lan.send(id, { t: 'tchau' }); b.lan.drop(id);
    await a.until('message', (d) => d.message.t === 'tchau'); await a.until('close');
  });

  it('says why it did not connect', async () => {
    const b = peer();
    expect(await b.lan.join('nada')).toEqual({ error: 'address' });
    expect(await b.lan.join('127.0.0.1:47999')).toEqual({ error: 'refused' });
  });

  it('cuts off whoever sends garbage or endless lines, and keeps serving', async () => {
    const a = peer();
    const { port } = await a.lan.host(null);
    for (const junk of ['{"t":\n', 'x'.repeat(200000)]) {
      const s = net.connect(port, '127.0.0.1'); s.on('error', () => {}); s.write(junk);
      await new Promise((r) => s.on('close', r));
    }
    expect(a.events.some(([t]) => t === 'message')).toBe(false);
    expect(await peer().lan.join(`127.0.0.1:${port}`)).toHaveProperty('id');
  });

  it('with the port taken, uses the next one', async () => {
    const a = peer(), b = peer();
    const one = await a.lan.host(null), two = await b.lan.host(null);
    expect(two.port).toBe(one.port + 1); expect(two.standard).toBe(false);
  });

  it('notices a silent opponent', async () => {
    const a = peer();
    const { port } = await a.lan.host(null);
    const s = net.connect(port, '127.0.0.1'); s.on('error', () => {});
    const t = Date.now();
    await a.until('close'); expect(Date.now() - t).toBeGreaterThan(7000); s.destroy();
  });
});
