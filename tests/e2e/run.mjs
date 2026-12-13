/**
 * Really plays in the app (Electron), with mouse and keyboard, and checks what ended up on screen and in storage.
 * Usage: npm run build && npm run e2e            (development app)
 *      npm run e2e -- release/win-unpacked/Penumbra.exe   (packaged app)
 */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { _electron } from 'playwright-core';

const exe = process.argv[2] && resolve(process.argv[2]);
const profile = mkdtempSync(join(tmpdir(), 'penumbra-e2e-'));
const args = ['--debug-hooks', '--no-update-check', '--system-language=pt-BR', `--user-data-dir=${profile}`];
const launch = () => _electron.launch(exe ? { executablePath: exe, args } : { executablePath: createRequire(import.meta.url)('electron'), args: ['.', ...args] });

let app, page;
const errors = [];
async function open() {
  app = await launch();
  page = await app.firstWindow();
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(`${e.message}\n${e.stack}`));
  await page.waitForSelector('.menu-list', { timeout: 30000 });
  await page.waitForTimeout(800);
}

const index = (s) => (s.charCodeAt(1) - 49) * 8 + s.charCodeAt(0) - 97;
const at = (s) => page.evaluate((i) => window.penumbra.stage.squareOnScreen(i), index(s));
const click = async (s) => { const p = await at(s); await page.mouse.click(p.x, p.y); };
const state = () => page.evaluate(() => {
  const s = window.penumbra.app.session;
  return s && { fen: s.match.game.position.toFen(), turn: s.match.turn, plies: s.match.game.records.length, outcome: s.match.outcome, sans: s.match.game.records.map((r) => r.san) };
});
const plies = (n) => page.waitForFunction((k) => window.penumbra.app.session?.match.game.records.length === k, n, { timeout: 20000 });
const move = async (u) => {
  const { plies: n } = await state();
  await click(u.slice(0, 2)); await click(u.slice(2, 4));
  if (u[4]) await page.click(`.promote [aria-label="${{ q: 'Dama', r: 'Torre', b: 'Bispo', n: 'Cavalo' }[u[4]]}"]`);
  await plies(n + 1);
};
const button = (name) => page.getByRole('button', { name, exact: true }).last().click();
const started = () => page.waitForFunction(() => window.penumbra.app.session?.match.sourceOf(0).waiting, null, { timeout: 15000 });
const local = async (time) => {
  await button('Dois jogadores');
  if (time) await page.getByRole('radio', { name: time, exact: true }).click();
  await button('Começar'); await started();
};
const menu = async () => { await button('Menu'); await page.waitForSelector('.menu-list'); await page.waitForTimeout(300); };
const result = () => page.waitForSelector('.result h1', { timeout: 20000 }).then((h) => h.textContent());
const stored = (k) => page.evaluate((key) => JSON.parse(localStorage.getItem(key)), k);

/** A game against the computer in which the test decides when and what it plays. */
const puppet = async ({ rated = false, side = 'Brancas', time } = {}) => {
  await page.waitForTimeout(400); await button('Contra o computador'); await page.waitForTimeout(300);
  await page.getByRole('radio', { name: side, exact: true }).click();
  const toggle = page.getByRole('switch', { name: /Valendo ELO/ });
  if ((await toggle.getAttribute('aria-checked') === 'true') !== rated) await toggle.click();
  if (time) await page.getByRole('radio', { name: time, exact: true }).click();
  await button('Começar');
  await page.waitForFunction(() => window.penumbra.app.session);
  await page.evaluate(() => {
    const s = window.penumbra.app.session, m = s.match;
    m.sources[s.human ? 0 : 1].request = () => new Promise((r) => { window.rival = (a, b, q = 0) => { const v = m.game.find(a, b, q); if (v === undefined) throw new Error('the test\'s move is illegal'); r(v); }; });
  });
  await page.waitForTimeout(2200);
};
const rival = async (u) => { await page.evaluate(([a, b]) => window.rival(a, b), [index(u.slice(0, 2)), index(u.slice(2, 4))]); await page.waitForTimeout(60); };
const tap = async (u) => { await click(u.slice(0, 2)); await click(u.slice(2, 4)); };
const right = async (a, b) => { const p = await at(a), q = await at(b); await page.mouse.move(p.x, p.y); await page.mouse.down({ button: 'right' }); if (a !== b) await page.mouse.move(q.x, q.y, { steps: 5 }); await page.mouse.up({ button: 'right' }); };
const plan = () => page.evaluate(() => { const p = window.penumbra.app.session.premove, v = window.penumbra.stage.sketch.plan; return { logic: p && [p.from, p.to, p.promo], shown: v && [v.from, v.to] }; });
const planned = async (u) => { const p = await plan(); assert.deepEqual(p.shown, u && [index(u.slice(0, 2)), index(u.slice(2, 4))]); assert.deepEqual(p.logic?.slice(0, 2) ?? null, p.shown); };
const arrows = () => page.evaluate(() => { const n = (s) => 'abcdefgh'[s & 7] + ((s >> 3) + 1); return window.penumbra.stage.sketch.arrows.map((a) => n(a.from) + n(a.to) + (a.rival ? '*' : '')); });
/** What is on screen matches the game's position, with no piece left over. */
const faithful = async () => {
  await page.waitForTimeout(1500);
  const d = await page.evaluate(() => {
    const { stage, app } = window.penumbra, b = app.session.match.game.position.board, wrong = [];
    for (let i = 0; i < 64; i++) if ((stage.director.at.get(i)?.piece ?? 0) !== b[i]) wrong.push(i);
    for (const [i, v] of stage.director.at) { const c = stage.orientation.center(i); if (Math.hypot(v.x - c.x, v.y - c.y) > 1 || v.height > 1) wrong.push(`loose ${i}`); }
    return { wrong, extra: stage.pieces.views.size - stage.director.at.size, hurry: stage.timeline.hurry };
  });
  assert.deepEqual(d, { wrong: [], extra: 0, hurry: 1 });
};
const leaveMatch = async () => { await page.keyboard.press('Escape'); await button('Ir para o menu'); await page.waitForSelector('.menu-list'); };

const tests = {
  async 'illegal moves are refused; legal ones go in even during an animation'() {
    await local();
    await click('e2'); await click('e5'); await click('e7'); await click('e5');
    assert.equal((await state()).plies, 0);
    for (const u of ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4', 'g8f6', 'e1g1']) await move(u);
    assert.equal((await state()).sans.at(-1), 'O-O');
  },
  async 'drag and drop; dropping on an illegal square returns the piece'() {
    const drag = async (a, b) => { const p = await at(a), q = await at(b); await page.mouse.move(p.x, p.y); await page.mouse.down(); await page.mouse.move(q.x, q.y, { steps: 8 }); await page.mouse.up(); };
    await page.waitForTimeout(900);
    await drag('f6', 'f5'); assert.equal((await state()).plies, 7);
    await drag('f6', 'e4'); await plies(8);
  },
  async 'resizing in the middle of an effect does not misalign the click'() {
    await move('d2d4');
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1000, 640));
    await page.waitForTimeout(1200);
    await move('e5d4');
    const s = await page.evaluate(() => { const p = document.querySelector('.hud').getBoundingClientRect(); return p.right <= innerWidth && p.bottom <= innerHeight; });
    assert.ok(s, 'the panel fits in the smallest window');
  },
  async 'undo by keyboard and flip'() {
    await page.keyboard.press('Control+z'); await plies(9);
    await page.waitForTimeout(700); await page.keyboard.press('f'); await page.waitForTimeout(900);
    await move('e5d4');
    await page.keyboard.press('Escape'); await button('Ir para o menu'); await page.waitForTimeout(400);
  },
  async 'en passant, promotion and checkmate'() {
    await local();
    for (const u of ['e2e4', 'a7a6', 'e4e5', 'd7d5', 'e5d6', 'a6a5', 'd6c7', 'a5a4', 'c7b8n', 'a4a3', 'd1h5', 'a3b2', 'f1c4', 'b2a1q', 'h5f7']) await move(u);
    const s = await state();
    assert.equal(s.sans[4], 'exd6'); assert.equal(s.sans[8], 'cxb8=N'); assert.equal(s.sans[13], 'bxa1=Q');
    assert.deepEqual(s.outcome?.reason ?? null, s.sans.at(-1).endsWith('#') ? 'checkmate' : null);
    if (!s.outcome) { await page.keyboard.press('Escape'); await button('Desistir'); await page.waitForTimeout(300); await button('Desistir'); }
    assert.equal(await result(), 'Brancas');
    await button('Ver o tabuleiro'); await page.waitForTimeout(400); await page.keyboard.press('Escape');
    assert.equal(await result(), 'Brancas'); await page.waitForTimeout(400); await menu();
  },
  async 'running out of time while choosing the promotion ends the game'() {
    await local('1 minuto');
    for (const u of ['a2a4', 'b7b5', 'a4b5', 'a7a6', 'b5a6', 'h7h6', 'a6a7', 'h6h5']) await move(u);
    await click('a7'); await click('b8'); await page.waitForSelector('.promote');
    await page.evaluate(() => { window.penumbra.app.session.match.clock.left[0] = 300; });
    assert.equal(await result(), 'Pretas');
    assert.equal(await page.locator('.promote').count(), 0); assert.equal((await state()).plies, 8);
    await menu();
  },
  async 'rated game against the computer: it answers, does not undo and records the loss'() {
    await button('Contra o computador'); await page.waitForTimeout(300); await button('Começar'); await started();
    await move('e2e4'); await plies(2);
    await page.keyboard.press('u'); await page.waitForTimeout(200); assert.equal((await state()).plies, 2);
    await page.keyboard.press('Escape'); await button('Ir para o menu'); await page.waitForTimeout(300); await button('Abandonar');
    await page.waitForSelector('.menu-list');
    const p = await stored('penumbra.profile');
    assert.equal(p.losses, 1); assert.ok(p.rating < 1000);
  },
  async 'unrated: undo while the strongest level is thinking'() {
    await page.waitForTimeout(400); await button('Contra o computador'); await page.waitForTimeout(300);
    await page.getByRole('radio', { name: /^Máximo/ }).click(); await page.getByRole('switch', { name: /Valendo ELO/ }).click();
    await button('Começar'); await started();
    await move('a2a3'); await page.waitForTimeout(250); await page.keyboard.press('u'); await plies(0);
    await page.waitForTimeout(3500); assert.equal((await state()).plies, 0);
    await move('h2h4'); await plies(2); assert.equal((await state()).sans[0], 'h4');
    assert.equal((await stored('penumbra.profile')).losses, 1);
    await page.keyboard.press('Escape'); await button('Ir para o menu'); await page.waitForTimeout(300);
  },
  async 'premove: sets, replaces, cancels in two ways and goes in when the opponent moves'() {
    await puppet({ time: '5 minutos' });
    await tap('e2e4'); await plies(1); await planned(null);
    await tap('g1f3'); await planned('g1f3'); await tap('d2d4'); await planned('d2d4');
    await right('a5', 'a5'); await planned(null); assert.deepEqual(await arrows(), []);
    await tap('g1f3'); await click('a5'); await planned(null);
    await tap('g1g3'); await planned(null); assert.equal((await state()).plies, 1);
    await tap('g1f3'); const left = await page.evaluate(() => window.penumbra.app.session.match.clock.remaining(0));
    await page.waitForTimeout(700); await rival('e7e5'); await plies(3);
    assert.deepEqual((await state()).sans, ['e4', 'e5', 'Nf3']);
    assert.ok(left - await page.evaluate(() => window.penumbra.app.session.match.clock.remaining(0)) < 60, 'costs no clock time');
    await faithful(); await planned(null);
  },
  async 'premove: dragging, impossible, captured piece and recapture'() {
    const drag = async (u) => { const p = await at(u.slice(0, 2)), q = await at(u.slice(2, 4)); await page.mouse.move(p.x, p.y); await page.mouse.down(); await page.mouse.move(q.x, q.y, { steps: 6 }); await page.mouse.up(); };
    await drag('e4d5'); await planned('e4d5'); await page.waitForTimeout(400);
    await rival('b8c6'); assert.equal((await state()).plies, 4); await planned(null); await faithful();
    await tap('f3e5'); await plies(5); await tap('e5d3'); await planned('e5d3');
    await rival('c6e5'); assert.equal((await state()).plies, 6); await planned(null); await faithful();
    await tap('b1c3'); await plies(7); await tap('d2e4'); await planned(null);
    await drag('c3e4'); await planned(null); await page.waitForTimeout(400); // nothing can capture on e4 yet
    await rival('g8f6'); assert.equal((await state()).plies, 8); await planned(null);
    await tap('f1c4'); await plies(9); await page.waitForTimeout(500); await tap('c3e4'); await planned(null); await click('a5'); await drag('c3e4'); await planned('c3e4'); // clicking one's own piece switches the choice; dragging recaptures
    await rival('f6e4'); await plies(11); assert.equal((await state()).sans.at(-1), 'Nxe4'); await faithful();
  },
  async 'premove: the opponent moves with the piece in hand; pause; undo'() {
    const p = await at('d2'), q = await at('d4'); await page.mouse.move(p.x, p.y); await page.mouse.down(); await page.mouse.move(q.x, q.y, { steps: 6 });
    await rival('e5c4'); await page.waitForTimeout(700); await page.mouse.up(); await plies(13); await planned(null); await faithful();
    await click('e4'); await rival('f7f6'); await page.waitForTimeout(500); await click('g3'); await plies(15); await faithful();
    await tap('b2b3'); await planned('b2b3'); await page.keyboard.press('Escape'); await button('Continuar'); await planned('b2b3');
    await page.waitForTimeout(300); await page.keyboard.press('u'); await plies(14); await planned(null); await faithful();
    await leaveMatch();
  },
  async 'premove: promotion chosen beforehand, castling and Black starting by waiting'() {
    await puppet();
    for (const [a, b] of [['a2a4', 'b7b5'], ['a4b5', 'a7a6'], ['b5a6', 'h7h6'], ['g1f3', 'h6h5'], ['g2g3', 'h5h4'], ['f1g2', 'b8c6']]) { const n = (await state()).plies; await tap(a); await plies(n + 1); await rival(b); await plies(n + 2); }
    await tap('a6a7'); await plies(13); await tap('a7b8'); await page.click('.promote [aria-label="Cavalo"]'); await planned('a7b8');
    await rival('c6b8'); await plies(15); assert.equal((await state()).sans.at(-1), 'axb8=N'); await faithful();
    await tap('e1g1'); await planned('e1g1'); await rival('h4h3'); await plies(17); assert.equal((await state()).sans.at(-1), 'O-O'); await faithful(); await leaveMatch();
    await puppet({ side: 'Pretas' }); await tap('e7e5'); await planned('e7e5'); await page.keyboard.press('f'); await page.waitForTimeout(900); await planned('e7e5');
    await rival('e2e4'); await plies(2); await faithful(); await leaveMatch();
  },
  async 'arrows: own and opponent\'s, continuation, erasing, flipping and clearing'() {
    await puppet();
    for (const [a, b] of [['g1', 'f3'], ['e7', 'e5'], ['f3', 'e5'], ['e5', 'e4'], ['d5', 'd5']]) await right(a, b);
    assert.deepEqual(await arrows(), ['g1f3', 'e7e5*', 'f3e5', 'e5e4', 'd5d5']);
    await right('f3', 'e5'); await right('d5', 'd5'); assert.deepEqual(await arrows(), ['g1f3', 'e7e5*', 'e5e4']);
    const p = await at('a2'); await page.mouse.move(p.x, p.y); await page.mouse.down({ button: 'right' }); await page.mouse.move(p.x + 150, p.y, { steps: 3 }); await page.mouse.move(p.x, p.y, { steps: 3 }); await page.mouse.up({ button: 'right' });
    await page.mouse.move(p.x, p.y); await page.mouse.down({ button: 'right' }); await page.mouse.move(3, 3, { steps: 3 }); await page.mouse.up({ button: 'right' });
    assert.equal((await arrows()).length, 3, 'going back to the origin or leaving the board gives up the arrow');
    await page.keyboard.press('f'); await page.waitForTimeout(900); assert.equal((await arrows()).length, 3); await page.keyboard.press('f'); await page.waitForTimeout(900);
    await click('a5'); assert.deepEqual(await arrows(), []);
    await tap('e2e4'); await plies(1); await tap('g1f3'); await right('f1', 'b5'); await planned('g1f3');
    await click('a5'); assert.deepEqual(await arrows(), []); await planned('g1f3');
    await right('f1', 'b5'); await rival('e7e5'); await plies(3); assert.deepEqual(await arrows(), ['f1b5'], 'the opponent\'s move does not erase the plan');
    const a = await at('b1'), b = await at('c3'); await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move(b.x, b.y, { steps: 4 }); await page.mouse.down({ button: 'right' }); await page.mouse.up({ button: 'right' }); await page.mouse.up();
    await faithful(); await planned(null);
    await right('f1', 'b5'); await page.keyboard.press('Escape'); await button('Desistir'); await page.waitForTimeout(300); await button('Desistir'); await result();
    assert.deepEqual(await arrows(), []); await page.waitForTimeout(400); await menu();
  },
  async 'premove turned off in the settings'() {
    await button('Configurações'); await page.getByRole('switch', { name: /Lance antecipado/ }).click(); await button('Pronto');
    await puppet(); await tap('e2e4'); await plies(1); await tap('g1f3'); await planned(null); await rival('e7e5'); await page.waitForTimeout(400); assert.equal((await state()).plies, 2); await leaveMatch();
    await page.waitForTimeout(400); await button('Configurações'); await page.getByRole('switch', { name: /Lance antecipado/ }).click(); await button('Pronto'); await page.waitForTimeout(300);
  },
  async 'move ratings: off by default; when on, rate both sides and follow undo'() {
    const pins = () => page.evaluate(() => [...document.querySelectorAll('.pin .badge')].map((b) => b.title).sort());
    const tint = () => page.evaluate(() => window.penumbra.stage.sketch.tint?.squares ?? []);
    const graded = (n) => page.waitForFunction((k) => document.querySelectorAll('.moves .badge').length === k, n, { timeout: 15000 });
    await puppet(); await tap('e2e4'); await plies(1); await page.waitForTimeout(1500); assert.equal(await page.locator('.badge').count(), 0);
    await page.keyboard.press('Escape'); await button('Configurações'); await page.getByRole('switch', { name: /Indicador de lances/ }).click(); await button('Pronto'); await button('Continuar');
    await rival('f7f6'); await graded(1); await tap('d2d4'); await plies(3); await graded(2); await rival('g7g5'); await graded(3);
    assert.ok((await pins()).includes('Erro grave'), 'g5 allows mate in one'); assert.deepEqual(await tint(), [index('g7'), index('g5')]);
    const where = await page.evaluate(() => { const b = [...document.querySelectorAll('.pin .badge')].find((x) => x.title === 'Erro grave').getBoundingClientRect(), c = window.penumbra.stage.squareOnScreen(38); return [(b.x + b.width / 2 - c.x) / c.size, (b.y + b.height / 2 - c.y) / c.size]; });
    assert.ok(Math.abs(where[0] - 0.4) < 0.1 && Math.abs(where[1] + 0.4) < 0.1, `badge in the corner: ${where}`);
    await page.keyboard.press('u'); await plies(2); await graded(1); await faithful();
    await tap('a2a4'); await plies(3); await graded(2); await rival('g7g5'); await graded(3); await tap('d1h5'); assert.equal(await result(), 'Vitória');
    assert.deepEqual(await pins(), []); assert.deepEqual(await tint(), []); assert.equal(await page.locator('.moves .badge[title="Melhor lance"]').count() >= 1, true);
    await page.waitForTimeout(400); await menu();
    await button('Configurações'); await page.getByRole('switch', { name: /Indicador de lances/ }).click(); await button('Pronto'); await page.waitForTimeout(300);
  },
  async 'guide: opens from the menu and from the pause, explains every badge and returns to where it was'() {
    const open = async (n) => { await page.waitForTimeout(350); assert.equal(await page.locator('.manual .badge').count(), 8); assert.equal(await page.locator('.manual .tile').count(), 7); if (n) await page.getByText('Está desligado').waitFor(); };
    await button('Manual'); await open(true); await page.keyboard.press('Escape'); await page.waitForTimeout(300); assert.equal(await page.locator('.manual').count(), 0);
    await puppet(); await page.keyboard.press('Escape'); await button('Manual'); await open(true); await button('Entendi'); await button('Continuar'); await page.waitForTimeout(300);
    await tap('e2e4'); await plies(1); await leaveMatch(); await page.waitForTimeout(300);
  },
  async 'settings and ELO survive closing and opening; corrupted data does not stop it from opening'() {
    await button('Configurações'); await page.getByRole('radio', { name: 'Suaves', exact: true }).click(); await button('Pronto');
    await app.close(); await open();
    assert.equal((await stored('penumbra.settings')).effects, 'soft'); assert.equal((await stored('penumbra.profile')).losses, 1);
    await page.evaluate(() => { for (const k of ['settings', 'profile', 'config']) localStorage.setItem(`penumbra.${k}`, '{"level":99,"rating":'); });
    await page.reload(); await page.waitForSelector('.menu-list');
    assert.equal(await page.locator('.menu-list small').textContent(), '1000');
  },
  async 'full screen'() {
    await page.keyboard.press('F11'); await page.waitForTimeout(900);
    assert.equal(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isFullScreen()), true);
    await page.keyboard.press('F11'); await page.waitForTimeout(900);
  },
  async 'no errors in the console'() { assert.deepEqual(errors, []); },
};

let failed = 0;
await open();
for (const [name, run] of Object.entries(tests)) {
  try { await run(); console.log(`ok    ${name}`); } catch (e) {
    failed++; console.log(`FAIL  ${name}\n      ${e.stack?.split('\n').slice(0, 6).join('\n      ')}`);
    await page.screenshot({ path: join(profile, '..', 'penumbra-failure.png') }).catch(() => {});
    break;
  }
}
if (errors.length) console.log('console:', errors.slice(0, 5));
await app.close();
try { rmSync(profile, { recursive: true, force: true }); } catch { /* Windows may still hold the file */ }
process.exit(failed ? 1 : 0);
