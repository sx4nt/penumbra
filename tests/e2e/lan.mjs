/**
 * Two copies of the app play each other. A middleman drops the connection on purpose.
 * Usage: npm run build && npm run e2e:lan   or   npm run e2e:lan -- release/win-unpacked/Penumbra.exe
 * With `--shots=folder`, keeps images of the screens.
 */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import net from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { _electron } from 'playwright-core';

const params = process.argv.slice(2);
const exe = params.find((a) => !a.startsWith('--'));
const shots = params.find((a) => a.startsWith('--shots='))?.slice(8);
const errors = [];
const profiles = [];

class Player {
  constructor(name) { this.name = name; }
  async open() {
    const profile = mkdtempSync(join(tmpdir(), 'penumbra-e2e-'));
    profiles.push(profile);
    const args = ['--debug-hooks', '--no-update-check', '--system-language=pt-BR', '--lan-bind=127.0.0.1', `--user-data-dir=${profile}`];
    this.app = await _electron.launch(exe ? { executablePath: resolve(exe), args } : { executablePath: createRequire(import.meta.url)('electron'), args: ['.', ...args] });
    this.page = await this.app.firstWindow();
    this.page.on('console', (m) => { if (m.type() === 'error') errors.push(`${this.name}: ${m.text()}`); });
    this.page.on('pageerror', (e) => errors.push(`${this.name}: ${e.stack}`));
    await this.page.waitForSelector('.menu-list', { timeout: 30000 });
    await this.page.waitForTimeout(700);
  }
  button(name) { return this.page.locator('.screen:not(.leave):not(.covered)').getByRole('button', { name, exact: true }).last().click(); }
  async network() {
    await this.button('Dois jogadores'); await this.page.locator('.modes button', { hasText: 'Em rede' }).click();
    await this.page.getByRole('textbox', { name: 'Seu nome' }).fill(this.name);
  }
  async create({ side, time }) {
    await this.button('Abrir partida');
    await this.page.getByRole('radio', { name: side, exact: true }).click();
    await this.page.getByRole('radio', { name: time, exact: true }).click();
    await this.button('Abrir');
    await this.page.getByRole('heading', { name: 'Esperando seu amigo' }).waitFor();
  }
  async address(text) { await this.page.getByRole('textbox', { name: 'Endereço do seu amigo' }).fill(text); await this.button('Entrar'); }
  state() {
    return this.page.evaluate(() => {
      const s = window.penumbra.app.session, c = s?.match.clock;
      return s && { human: s.human, sans: s.match.game.records.map((r) => r.san).join(' '), fen: s.match.game.position.toFen(), outcome: s.match.outcome, paused: s.match.isPaused, left: c && [c.remaining(0), c.remaining(1)] };
    });
  }
  skins() { return this.page.evaluate(() => { const v = [...window.penumbra.stage.director.at.values()], of = (c) => [...new Set(v.filter((x) => x.piece >> 3 === c).map((x) => x.skin))]; return { white: of(0), black: of(1) }; }); }
  started(n = 0) { return this.page.waitForFunction((k) => { const s = window.penumbra.app.session; return s?.lan && s.match.game.records.length === k && !s.match.outcome && !s.match.isPaused; }, n, { timeout: 20000 }); }
  ready() { return this.page.waitForFunction(() => { const m = window.penumbra.app.session.match; return m.sourceOf(m.turn).waiting; }, null, { timeout: 15000 }); }
  async click(sq) {
    const p = await this.page.evaluate((i) => window.penumbra.stage.squareOnScreen(i), (sq.charCodeAt(1) - 49) * 8 + sq.charCodeAt(0) - 97);
    await this.page.mouse.click(p.x, p.y);
  }
  async play(u) { await this.ready(); await this.click(u.slice(0, 2)); await this.click(u.slice(2, 4)); }
  result() { return this.page.waitForSelector('.result:not(.leave) h1', { timeout: 25000 }).then((h) => h.textContent()); }
  async shot(name) { if (shots) await this.page.screenshot({ path: join(shots, `${name}.png`) }); }
}

/** The wire between the two, which can be cut and reconnected. */
function cable(target) {
  const live = new Set();
  let up = true;
  const server = net.createServer((a) => {
    if (!up) return a.destroy();
    const b = net.connect(target, '127.0.0.1');
    for (const s of [a, b]) { live.add(s); s.on('error', () => {}); s.on('close', () => { live.delete(s); a.destroy(); b.destroy(); }); }
    a.pipe(b); b.pipe(a);
  });
  return new Promise((r) => server.listen(0, '127.0.0.1', () => r({
    port: server.address().port, close: () => { server.close(); for (const s of live) s.destroy(); },
    cut() { up = false; for (const s of live) s.destroy(); }, mend() { up = true; },
    /** Nobody says it dropped: the data just stops flowing. */
    freeze() { for (const s of live) { s.unpipe(); s.pause(); } up = true; },
  })));
}

const ana = new Player('Ana'), leo = new Player('Leo');
let wire;
const both = (fn) => Promise.all([fn(ana), fn(leo)]);
const exchange = async (moves, first = ana, second = leo, from = 0) => {
  for (const [i, u] of moves.entries()) {
    await (i % 2 ? second : first).play(u);
    await both((p) => p.page.waitForFunction((n) => window.penumbra.app.session.match.game.records.length === n, from + i + 1, { timeout: 10000 }));
  }
};
const agree = async () => {
  const [a, b] = await both((p) => p.state());
  assert.equal(a.fen, b.fen); assert.equal(a.sans, b.sans);
  if (a.left) for (const c of [0, 1]) assert.ok(Math.abs(a.left[c] - b.left[c]) < 600, `clocks: ${a.left} and ${b.left}`);
  return a;
};

const tests = {
  async 'ratings turned on in the settings (must not show up over the network)'() {
    await leo.button('Configurações'); await leo.page.getByRole('switch', { name: /Indicador de lances/ }).click(); await leo.button('Pronto'); await leo.page.waitForTimeout(300);
  },
  async 'each one wears a skin of their own'() {
    for (const [p, skin, name] of [[ana, 'frost', 'Geada'], [leo, 'shades', 'Vultos']]) {
      await p.page.evaluate((id) => { localStorage.setItem('penumbra.collection', JSON.stringify({ owned: ['original', id], worn: 'original', boxes: 0, points: 0 })); }, skin);
      await p.page.reload(); await p.page.waitForSelector('.menu-list'); await p.page.waitForTimeout(700);
      await p.page.getByRole('button', { name: /^Coleção/ }).click(); await p.page.waitForTimeout(400);
      await p.page.getByRole('radio', { name: new RegExp(`^${name},`) }).click(); await p.button('Voltar'); await p.page.waitForTimeout(500);
    }
  },
  async 'says so when the address is wrong or there is no game'() {
    await leo.network();
    await leo.address('abc'); await leo.page.getByText('Esse endereço não parece certo').waitFor();
    await leo.address('127.0.0.1:47999'); await leo.page.getByText('não há partida aberta').waitFor();
    await leo.shot('rede-erro');
  },
  async 'the game shows up in the list and both start with opposite colors'() {
    await ana.network(); await ana.create({ side: 'Brancas', time: '5 minutos' }); await ana.shot('esperando');
    const row = leo.page.locator('.found button', { hasText: 'Ana' }); await row.waitFor({ timeout: 10000 }); await leo.shot('rede-lista');
    assert.match(await row.textContent(), /pretas, 5 min/);
    await row.click(); await both((p) => p.started());
    assert.equal((await ana.state()).human, 0); assert.equal((await leo.state()).human, 1);
    assert.equal(await leo.page.locator('.plate h3').first().textContent().then((t) => ['Ana', 'Você'].includes(t)), true);
    await ana.ready(); await leo.page.waitForTimeout(1500);
    assert.deepEqual(await both((p) => p.skins()), [{ white: ['frost'], black: ['shades'] }, { white: ['frost'], black: ['shades'] }], 'both screens show both skins');
  },
  async 'moves, en passant and clocks equal on both sides'() {
    await exchange(['e2e4', 'a7a6', 'e4e5', 'd7d5', 'e5d6', 'e7d6']);
    assert.equal(await leo.page.evaluate(() => localStorage.getItem('penumbra.settings').includes('"grades":true') && document.querySelectorAll('.badge').length), 0, 'no ratings over the network');
    const s = await agree(); assert.equal(s.sans, 'e4 a6 e5 d5 exd6 exd6');
    await leo.page.waitForTimeout(800); await leo.shot('game-black');
  },
  async 'each one only moves their own pieces, and there is no undo'() {
    await leo.click('a6'); await leo.click('a5'); await leo.page.keyboard.press('u'); await ana.page.keyboard.press('Control+z'); await ana.page.waitForTimeout(400);
    assert.equal((await agree()).sans.split(' ').length, 6);
  },
  async 'premove over the network: both see the same game'() {
    // White (Ana) to move. Leo sets up a move; Ana moves and already sets up hers.
    await leo.click('g8'); await leo.click('f6'); await ana.play('g1f3');
    await both((p) => p.page.waitForFunction(() => window.penumbra.app.session.match.game.records.length === 8, null, { timeout: 8000 }));
    const count = (n) => both((p) => p.page.waitForFunction((k) => window.penumbra.app.session.match.game.records.length === k, n, { timeout: 8000 }));
    await leo.click('f8'); await leo.click('e7'); await ana.play('f1e2'); await count(10);
    await leo.page.waitForTimeout(700); await leo.click('e8'); await leo.click('g8'); await ana.play('e1g1'); await count(12);
    assert.equal((await agree()).sans.split(' ').slice(6).join(' '), 'Nf3 Nf6 Be2 Be7 O-O O-O');
  },
  async 'draw offered, declined, offered again and accepted'() {
    await ana.page.keyboard.press('Escape'); await ana.button('Manual'); await ana.page.getByRole('heading', { name: 'Marcas no tabuleiro' }).waitFor(); await ana.button('Entendi'); await ana.shot('menu-rede'); await ana.button('Propor empate');
    await leo.page.getByText('Ana propõe empate.').waitFor(); await leo.shot('proposta'); await leo.button('Recusar');
    await ana.page.getByText('Leo recusou o empate.').waitFor();
    await leo.page.keyboard.press('Escape'); await leo.button('Propor empate');
    await ana.page.getByText('Leo propõe empate.').waitFor(); await ana.button('Aceitar');
    assert.deepEqual(await both((p) => p.result()), ['Empate', 'Empate']);
  },
  async 'rematch with colors swapped and checkmate'() {
    await leo.button('Revanche'); await ana.page.getByText('Leo quer revanche.').waitFor(); await ana.page.waitForTimeout(600); await ana.shot('revanche');
    await ana.button('Revanche'); await both((p) => p.started());
    assert.equal((await leo.state()).human, 0); await leo.page.waitForTimeout(2000);
    assert.deepEqual(await both((p) => p.skins()), [{ white: ['shades'], black: ['frost'] }, { white: ['shades'], black: ['frost'] }], 'the skin follows its owner to the other color');
    await exchange(['f2f3', 'e7e5', 'g2g4', 'd8h4'], leo, ana);
    assert.deepEqual(await both((p) => p.result()), ['Vitória', 'Derrota']);
    await ana.page.waitForTimeout(500); await ana.button('Menu'); await leo.page.getByText('Ana não está mais na sala.').waitFor();
    await leo.button('Menu'); await leo.page.waitForSelector('.menu-list');
  },
  async 'drop: the clocks stop, the game comes back by itself and continues'() {
    await ana.page.waitForTimeout(400); await ana.network(); await ana.create({ side: 'Brancas', time: '10 minutos' });
    wire = await cable(47624);
    await leo.page.waitForTimeout(400); await leo.network(); await leo.address(`127.0.0.1:${wire.port}`); await both((p) => p.started());
    await exchange(['d2d4', 'd7d5']);
    wire.cut(); await both((p) => p.page.getByRole('heading', { name: 'Conexão perdida' }).waitFor()); await leo.page.waitForTimeout(400); await leo.shot('queda');
    const before = await ana.state(); await ana.page.keyboard.press('Escape'); await ana.page.waitForTimeout(2500); const after = await ana.state();
    assert.deepEqual(before.left, after.left); assert.ok(after.paused, 'Esc does not close the message');
    wire.mend(); await both((p) => p.started(2)); await agree();
    await exchange(['c2c4', 'e7e6'], ana, leo, 2); await agree();
  },
  async 'silent drop: notices by itself and recovers the lost move'() {
    await ana.ready(); wire.freeze(); await ana.play('b1c3');
    await both((p) => p.page.getByRole('heading', { name: 'Conexão perdida' }).waitFor({ timeout: 15000 }).catch(() => {}));
    await both((p) => p.started(5)); assert.equal((await agree()).sans.split(' ').length, 5);
  },
  async 'a minimized window keeps receiving'() {
    await ana.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].minimize()); await ana.page.waitForTimeout(1500);
    await leo.play('g8f6');
    await ana.page.waitForFunction(() => window.penumbra.app.session.match.game.records.length === 6, null, { timeout: 8000, polling: 200 });
    await ana.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].restore()); await ana.page.waitForTimeout(900); await agree();
  },
  async 'time out: only the clock\'s owner declares it, and both end'() {
    await ana.page.evaluate(() => window.penumbra.app.session.match.clock.set(0, 700));
    assert.deepEqual(await both((p) => p.result()), ['Derrota', 'Vitória']);
    assert.equal((await leo.state()).outcome.reason, 'timeout');
  },
  async 'closing the game in the middle tells the opponent at once'() {
    await leo.page.waitForTimeout(500); await leo.button('Revanche'); await ana.page.waitForTimeout(500); await ana.button('Revanche'); await both((p) => p.started());
    await exchange(['e2e4'], leo, ana);
    const t = Date.now(); await ana.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close()).catch(() => {});
    assert.equal(await leo.result(), 'Vitória'); assert.ok(Date.now() - t < 7000);
    assert.equal(await leo.page.locator('.result:not(.leave) .rematch-note').textContent(), 'Ana não está mais na sala.'); assert.ok(await leo.page.getByText('Ana saiu da partida.').count()); await leo.shot('saiu');
    assert.equal(await leo.page.evaluate(() => localStorage.getItem('penumbra.profile')), null, 'network games do not count for the ELO');
  },
  async 'no errors in the console'() { assert.deepEqual(errors, []); },
};

let failed = 0;
await both((p) => p.open());
for (const [name, run] of Object.entries(tests)) {
  try { await run(); console.log(`ok    ${name}`); } catch (e) {
    failed++; console.log(`FAIL  ${name}\n      ${e.stack?.split('\n').slice(0, 8).join('\n      ')}`);
    console.log(JSON.stringify(await Promise.all([ana, leo].map((p) => p.state().catch(() => null)))), errors.slice(0, 4));
    for (const p of [ana, leo]) if (shots) await p.shot(`failure-${p.name}`).catch(() => {});
    break;
  }
}
wire?.close();
await Promise.all([ana, leo].map((p) => p.app.close().catch(() => {})));
for (const p of profiles) try { rmSync(p, { recursive: true, force: true }); } catch { /* Windows may still hold the file */ }
process.exit(failed ? 1 : 0);
