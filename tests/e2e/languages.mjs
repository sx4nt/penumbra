/**
 * Walks through every screen in every language, at the default and at the smallest window size, and checks that
 * no text is left in another language and nothing spills out of its button, column or window. Screenshots go to shots/.
 * Usage: npm run build && npm run e2e:languages            (development app)
 *        npm run e2e:languages -- release/win-unpacked/Penumbra.exe
 */
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { _electron } from 'playwright-core';

const exe = process.argv[2] && resolve(process.argv[2]);
const profile = mkdtempSync(join(tmpdir(), 'penumbra-lang-'));
const LANGS = ['pt-BR', 'en-US'], SIZES = [[1440, 860], [960, 600]];
const texts = Object.fromEntries(LANGS.map((l) => [l, JSON.parse(readFileSync(new URL(`../../src/i18n/${l}.json`, import.meta.url)))]));
const flat = (o) => Object.values(o).flatMap((v) => (typeof v === 'string' ? [v] : flat(v)));
mkdirSync('shots', { recursive: true });

let app, page, tx, lang, size;
const errors = [];
const open = async (system) => {
  const args = ['--debug-hooks', '--no-update-check', '--lan-bind=127.0.0.1', `--system-language=${system}`, `--user-data-dir=${profile}`];
  app = await _electron.launch(exe ? { executablePath: exe, args } : { executablePath: createRequire(import.meta.url)('electron'), args: ['.', ...args] });
  page = await app.firstWindow();
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(e.message));
  await page.waitForSelector('.menu-list', { timeout: 30000 });
};
const t = (key) => key.split('.').reduce((o, k) => o[k], tx);
const button = (key) => page.locator('.screen:not(.leave):not(.covered)').getByRole('button', { name: t(key), exact: true }).last().click();
const radio = (name) => page.getByRole('radio', { name, exact: true }).click();
const wait = (ms) => page.waitForTimeout(ms);
const push = (s) => app.evaluate(({ BrowserWindow }, state) => BrowserWindow.getAllWindows()[0].webContents.send('update', state), { installed: '1.3.0', ...s });

/** Looks at everything on screen right now. */
async function look(name) {
  await wait(420);
  const mine = new Set(flat(tx)), foreign = LANGS.filter((l) => l !== lang).flatMap((l) => flat(texts[l])).filter((v) => !mine.has(v) && /[a-z]{2}/i.test(v.replace(/\{\{\w+\}\}/g, '')));
  const problems = await page.evaluate(([list, languages]) => {
    const patterns = list.map((v) => new RegExp(`^${v.split(/\{\{\w+\}\}/).map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.+')}$`));
    const out = [], visible = (e) => { const c = getComputedStyle(e); return c.visibility !== 'hidden' && e.getClientRects().length > 0 && !e.closest('.leave'); };
    const check = (s, where) => { const v = s?.trim(); if (v && !languages.includes(v) && patterns.some((p) => p.test(v))) out.push(`other language in ${where}: ${v}`); };
    for (const e of document.querySelectorAll('#app *')) {
      if (!visible(e) || e.closest('svg, .badges')) continue;
      for (const n of e.childNodes) if (n.nodeType === 3) check(n.data, e.className || e.tagName);
      for (const a of ['title', 'aria-label', 'placeholder']) check(e.getAttribute(a), a);
      const r = e.getBoundingClientRect(), scroller = e.closest('.sheet, .moves, .update ul');
      const own = [...e.childNodes].some((n) => n.nodeType === 3 && n.data.trim());
      if (own && !e.matches('option')) {
        if (e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline') out.push(`text spills: ${e.textContent.trim()}`);
        if (r.right > innerWidth + 1 || r.left < -1 || (!scroller && (r.bottom > innerHeight + 1 || r.top < -1))) out.push(`outside the window: ${e.textContent.trim()}`);
        const box = e.closest('button, .option, .plate, .column'), b = box?.getBoundingClientRect();
        if (b && (r.right > b.right + 1 || r.bottom > b.bottom + 1)) out.push(`outside its button: ${e.textContent.trim()}`);
      }
      if (e.matches('.choice, .row, .acts, .tools') && e.scrollWidth > e.clientWidth + 1) out.push(`row too wide: ${e.textContent.trim()}`);
      if (e.matches('.act, .tool, .choice button') && r.height > (e.matches('.act') ? 3.9 : 2.9) * parseFloat(getComputedStyle(document.documentElement).fontSize)) if (!e.querySelector('svg')) out.push(`button broke into two lines: ${e.textContent.trim()}`);
    }
    const note = document.querySelector('.update-note:not(:empty)'), last = document.querySelector('.menu-list button:last-child');
    if (note && last && visible(note) && note.getBoundingClientRect().top < last.getBoundingClientRect().bottom) out.push('the update notice covers the menu');
    return [...new Set(out)];
  }, [foreign, ['Português', 'English']]);
  await page.screenshot({ path: `shots/${lang}-${size[0]}-${name}.png` });
  assert.deepEqual(problems, [], `${lang} ${size.join('x')} ${name}`);
}

async function walk() {
  await look('menu');
  await button('common.settings'); await look('settings');
  await page.locator('.sheet').evaluate((e) => { e.scrollTop = 9999; }); await look('settings-end'); await button('common.done'); await wait(300);
  await button('common.manual'); await look('manual'); await button('manual.close'); await wait(300);
  await button('menu.computer'); for (const l of Object.values(tx.levels)) { await page.getByRole('radio', { name: new RegExp(`^${l.name},`) }).click(); }
  await look('computer'); await page.getByRole('switch').click(); await look('computer-unrated'); await page.getByRole('switch').click(); await button('common.back'); await wait(300);
  await page.locator('.menu-list button', { hasText: t('menu.profile') }).click(); await look('profile');
  await button('profile.reset'); await look('profile-reset'); await button('common.cancel'); await wait(250); await button('common.done'); await wait(300);
  await page.locator('.menu-list button', { hasText: t('menu.collection') }).click(); await wait(900); await look('collection');
  await page.getByRole('radio').nth(6).click(); await wait(300); await look('collection-locked');
  if (await page.getByRole('button', { name: t('collection.open'), exact: true }).isEnabled()) { await button('collection.open'); await page.waitForSelector('.prize h1', { timeout: 15000 }); await wait(700); await look('prize'); await button('collection.keep'); await wait(900); }
  await look('collection-empty'); await button('common.back'); await wait(500);
  const mode = (k) => page.locator('.screen:not(.leave) .modes button', { hasText: t(k) }).click();
  await button('menu.two'); await look('two-players'); await mode('two.network'); await look('network'); await page.getByRole('textbox', { name: t('lan.address') }).fill('abc'); await button('lan.join'); await look('network-error');
  await button('lan.open'); await look('host'); await button('lan.openYes'); await look('waiting'); await button('common.cancel'); await wait(250); await button('common.back'); await wait(300);

  await mode('two.local'); await look('local'); await radio(t('times.m3.name')); await button('common.start'); await page.waitForFunction(() => window.penumbra.app.session); await wait(2300); await look('game');
  await page.keyboard.press('Escape'); await look('pause'); await button('common.resign'); await look('resign'); await button('common.resign');
  await page.waitForSelector('.result h1', { timeout: 20000 }); await wait(1100); await look('result'); await button('result.view'); await look('game-over'); await page.keyboard.press('Escape'); await wait(700); await button('common.menu'); await wait(500);

  const notes = '<!-- en-US -->\n- The board now has a new arrow tool for planning several moves ahead\n- Smaller download\n\n<!-- pt-BR -->\n- O tabuleiro ganhou uma ferramenta de setas para planejar vários lances à frente\n- Download menor\n';
  await push({ phase: 'available', version: '1.4.0', notes }); await look('update-notice'); await button('update.see'); await look('update-available');
  assert.equal(await page.locator('.update li').count(), 2);
  await push({ phase: 'downloading', version: '1.4.0', notes, percent: 41.7, done: 47e6, total: 113e6 }); await look('update-downloading');
  assert.equal(await page.locator('.sheet .percent').textContent(), '41%'); await button('update.hide'); await look('update-notice-downloading');
  await push({ phase: 'ready', version: '1.4.0', notes }); await look('update-notice-ready'); await button('update.see'); await look('update-ready'); await page.keyboard.press('Escape'); await wait(300);
  await push({ phase: 'error', version: '1.4.0', notes, error: 'integrity' }); await look('update-error');
  await button('update.later'); assert.equal(await page.locator('.update-note > *').count(), 0, '"later" hides the notice');
  for (const s of [{ phase: 'checking' }, { phase: 'current' }, ...Object.keys(tx.update.error).map((error) => ({ phase: 'error', error })), { phase: 'installing', version: '1.4.0' }, { phase: 'unavailable' }]) {
    await push(s); await button('common.settings'); await look(`settings-${s.error ?? s.phase}`); await button('common.done'); await wait(250);
  }
}

const tests = {
  async 'the first run follows Windows: English gets English, Spanish gets Portuguese'() {
    for (const [system, want] of [['en-GB', 'en-US'], ['es-ES', 'pt-BR'], ['pt-PT', 'pt-BR']]) {
      await open(system); assert.equal(await page.evaluate(() => document.documentElement.lang), want);
      await page.evaluate(() => localStorage.clear()); await app.close();
    }
  },
  async 'switching language mid-game changes everything without touching the game, and the choice is kept'() {
    await open('pt-BR'); lang = 'pt-BR'; tx = texts[lang]; size = SIZES[0]; await wait(800);
    await button('menu.computer'); await wait(300); await button('common.start'); await page.waitForFunction(() => window.penumbra.app.session); await wait(2300);
    const at = async (i) => { const p = await page.evaluate((s) => window.penumbra.stage.squareOnScreen(s), i); await page.mouse.click(p.x, p.y); };
    await at(12); await at(28); await page.waitForFunction(() => window.penumbra.app.session.match.game.records.length === 2); await wait(1200);
    const before = await page.evaluate(() => window.penumbra.app.session.match.game.position.toFen());
    await page.keyboard.press('Escape'); await button('common.settings'); await wait(300); await radio('English');
    lang = 'en-US'; tx = texts[lang]; await look('switched-in-game'); assert.equal(await page.evaluate(() => document.activeElement.textContent), 'English');
    await button('common.done'); await look('switched-pause'); await button('common.resume'); await look('switched-board');
    assert.equal(await page.evaluate(() => window.penumbra.app.session.match.game.position.toFen()), before);
    assert.equal(await page.evaluate(() => window.penumbra.app.session.match.isPaused), false);
    // An update found or finished during a game says nothing until the game is over, and cannot restart it.
    await push({ phase: 'ready', version: '1.4.0', notes: '' }); await wait(400); assert.equal(await page.locator('.update-note').count(), 0);
    await page.keyboard.press('Escape'); await button('common.settings'); await wait(300); await page.locator('.version .tool').click(); await look('update-ready-in-game');
    assert.equal(await page.getByRole('button', { name: t('update.restart') }).count(), 0, 'cannot install during a game');
    await button('update.later'); await wait(250); await button('common.done'); await wait(250); await button('common.toMenu'); await wait(300); await button('pause.leave'); await wait(500);
    await app.close(); await open('pt-BR'); assert.equal(await page.evaluate(() => document.documentElement.lang), 'en-US');
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('penumbra.profile')).games[0].opponent), 'casual');
  },
  async 'history saved by version 1.2.0 shows translated opponents'() {
    await page.evaluate(() => {
      const g = (opponent, opponentElo, score, before, after) => ({ date: '2026-12-01T12:00:00Z', opponent, opponentElo, color: 0, score, reason: 'checkmate', before, after });
      localStorage.setItem('penumbra.profile', JSON.stringify({ rating: 1008, peak: 1020, wins: 1, draws: 1, losses: 1, games: [g('Implacável', 1800, 0, 1000, 992), g('Iniciante', 500, 1, 992, 994), g('Experiente', 1200, 0.5, 994, 1008)] }));
    });
    await page.reload(); await page.waitForSelector('.menu-list'); lang = 'en-US'; tx = texts[lang]; size = SIZES[0];
    await page.locator('.menu-list button', { hasText: 'Your ELO' }).click(); await wait(400);
    assert.deepEqual(await page.locator('.games td:nth-child(2)').allTextContents(), ['Experienced (1200)', 'Beginner (500)', 'Ruthless (1800)']); await button('common.done'); await wait(300);
  },
  async 'after an update the menu says so once'() {
    await page.evaluate(() => { localStorage.setItem('penumbra.version', '1.0.0'); }); await page.reload(); await page.waitForSelector('.update-note p'); size = [1, 0]; await look('updated');
    await button('update.see'); await look('updated-news'); await button('update.close'); await wait(300); assert.equal(await page.locator('.update-note > *').count(), 0);
    await page.reload(); await page.waitForSelector('.menu-list'); await wait(500); assert.equal(await page.locator('.update-note > *').count(), 0);
  },
  ...Object.fromEntries(LANGS.flatMap((l) => SIZES.map((s) => [`every screen in ${l} at ${s.join('x')}`, async () => {
    await page.evaluate((id) => localStorage.setItem('penumbra.language', id), l); await page.reload(); await page.waitForSelector('.menu-list');
    lang = l; tx = texts[l]; size = s;
    await app.evaluate(({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows()[0].setContentSize(w, h), s); await wait(900); await walk();
  }]))),
  async 'no errors in the console'() { assert.deepEqual(errors, []); },
};

let failed = 0;
for (const [name, run] of Object.entries(tests)) {
  try { await run(); console.log(`ok    ${name}`); } catch (e) { failed++; console.log(`FAIL  ${name}\n      ${e.message.slice(0, 1800)}\n${e.stack.split('\n').filter((x) => x.includes('languages.mjs')).slice(0, 4).join('\n')}`); await page?.screenshot({ path: 'shots/failure.png' }).catch(() => {}); break; }
}
await app.close().catch(() => {});
try { rmSync(profile, { recursive: true, force: true }); } catch { /* Windows may still hold a file */ }
process.exit(failed ? 1 : 0);
