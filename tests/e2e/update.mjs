/**
 * Rehearses a whole update on this computer, with nothing published:
 * builds two versions of a separate app called "Penumbra Test", installs the old one, serves the new one from a local
 * server that answers like GitHub Releases, updates through the game's own buttons and uninstalls everything at the end.
 * The real Penumbra, its settings and its ELO are never touched.
 * Usage: npm run build && npm run e2e:update
 */
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { build, Platform } from 'electron-builder';
import { _electron } from 'playwright-core';
import config from '../../electron-builder.config.mjs';

const NAME = 'Penumbra Test', OLD = '0.0.1', NEW = '0.0.2', PORT = 47991;
const temp = mkdtempSync(join(tmpdir(), 'penumbra-update-'));
const folder = join(temp, 'installed', NAME), exe = join(folder, `${NAME}.exe`), profile = join(temp, 'profile');
const startMenu = join(process.env.APPDATA, 'Microsoft/Windows/Start Menu/Programs', `${NAME}.lnk`);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let detail = () => '';
const until = async (what, fn, ms = 60000) => { for (const end = Date.now() + ms; ;) { const v = await fn(); if (v) return v; if (Date.now() > end) throw new Error(`timed out: ${what}; ${detail()}`); await wait(300); } };
const powershell = (s) => execFileSync('powershell.exe', ['-NoProfile', '-Command', `[Console]::OutputEncoding = [Text.Encoding]::UTF8; ${s}`], { encoding: 'utf8' }).trim();
const registered = () => powershell(`(Get-ItemProperty HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\* -ErrorAction SilentlyContinue | Where-Object { $_.DisplayName -like '${NAME}*' }).DisplayVersion`);
const desktop = join(powershell(`[Environment]::GetFolderPath('Desktop')`) || join(homedir(), 'Desktop'), `${NAME}.lnk`);
const running = () => powershell(`(Get-Process -Name '${NAME}' -ErrorAction SilentlyContinue | Measure-Object).Count`) !== '0';
const stop = () => powershell(`Get-Process -Name '${NAME}' -ErrorAction SilentlyContinue | Stop-Process -Force -Confirm:$false`);

const notes = (v) => `<!-- en-US -->\n- News of ${v}\n\n<!-- pt-BR -->\n- Novidade da ${v}\n`;
async function make(version) {
  const output = join(temp, `build-${version}`), base = structuredClone(config); // electron-builder changes what it receives
  await build({
    targets: Platform.WINDOWS.createTarget('nsis'), publish: 'never',
    config: {
      ...base, appId: 'br.penumbra.test', productName: NAME, compression: 'store', directories: { ...base.directories, output },
      extraMetadata: { version, name: 'penumbra-test', productName: NAME }, nsis: { ...base.nsis, shortcutName: NAME, artifactName: 'Test-Setup-${version}.${ext}' },
      releaseInfo: { releaseNotes: notes(version) }, publish: { provider: 'github', owner: 'test', repo: 'penumbra', host: `127.0.0.1:${PORT}`, protocol: 'http' },
    },
  });
  return output;
}

/** What the stand-in for GitHub does: 'ok', 'empty' (no release published), 'beta', 'tampered' or 'down'. */
let mode = 'ok', site = '';
const asked = [];
const server = createServer((req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://x').pathname), name = path.split('/').pop(), file = join(site, name);
  asked.push(name);
  if (mode === 'down') return req.socket.destroy();
  if (path === '/test/penumbra/releases.atom') {
    return res.end(`<?xml version="1.0" encoding="UTF-8"?><feed xmlns="http://www.w3.org/2005/Atom"><title>Release notes</title>${mode === 'empty' ? '' : `<entry><link rel="alternate" type="text/html" href="https://github.com/test/penumbra/releases/tag/v${NEW}"/><title>Penumbra ${NEW}</title><content type="html">page</content></entry>`}</feed>`);
  }
  if (path === '/api/v3/repos/test/penumbra/releases/latest' && mode !== 'empty') return res.end(JSON.stringify({ tag_name: `v${NEW}` }));
  if (mode === 'empty' || !path.startsWith(`/test/penumbra/releases/download/v${NEW}/`) || !existsSync(file)) { res.statusCode = 404; return res.end(); }
  if (name === 'latest.yml') return res.end(readFileSync(file, 'utf8').replaceAll(NEW, mode === 'beta' ? `${NEW}-beta.1` : NEW));
  if (mode === 'tampered' && name.endsWith('.exe')) { const b = readFileSync(file); b[b.length >> 1] ^= 255; return res.end(b); }
  res.setHeader('content-length', statSync(file).size);
  // Slow on purpose, like a real connection: about ten seconds for the whole file.
  const body = readFileSync(file), step = Math.max(1 << 16, Math.ceil(body.length / 200));
  let at = 0;
  const timer = setInterval(() => { if (at >= body.length || res.destroyed) { clearInterval(timer); return res.end(); } res.write(body.subarray(at, at += step)); }, 50);
});

let app, page;
async function open() {
  app = await _electron.launch({ executablePath: exe, args: ['--debug-hooks', '--system-language=en-US', `--user-data-dir=${profile}`] });
  page = await app.firstWindow(); await page.waitForSelector('.menu-list'); await wait(600);
}
const button = (name) => page.locator('.screen:not(.leave):not(.covered)').getByRole('button', { name, exact: true }).last().click();
const check = async (text) => { await button('Settings'); await wait(300); await button('Check for updates'); await page.locator('.version small', { hasText: text }).waitFor({ timeout: 20000 }); await button('Done'); await wait(350); };

const tests = {
  async 'installs, registers with Windows and creates the shortcuts'() {
    assert.equal(registered(), '', 'a previous rehearsal was left installed');
    execFileSync(join(temp, `build-${OLD}`, `Test-Setup-${OLD}.exe`), ['/S', `/D=${folder}`], { windowsVerbatimArguments: true });
    await until('installed', () => existsSync(exe) && registered() === OLD);
    assert.ok(existsSync(startMenu), 'Start menu'); assert.ok(existsSync(desktop), 'desktop');
  },
  async 'says nothing when the check at startup fails, and explains when the player asks'() {
    mode = 'down'; asked.length = 0; await open(); await until('automatic check', () => asked.length > 0, 12000); await wait(800);
    assert.equal(await page.locator('.update-note > *').count(), 0);
    await check('Couldn’t reach the update server'); mode = 'empty'; await check('no published version');
  },
  async 'never offers a test version'() { mode = 'beta'; await check('already have the latest version'); assert.equal(await page.locator('.update-note > *').count(), 0); },
  async 'throws away a download that was tampered with'() {
    mode = 'tampered'; await check(`Version ${NEW} is available`);
    await button('See what’s new'); await wait(300); await button('Update'); await page.locator('.sheet', { hasText: 'failed its security check' }).waitFor({ timeout: 60000 });
    await button('Close'); await app.close(); assert.equal(registered(), OLD);
  },
  async 'finds the version at startup, downloads it during a game and never interrupts'() {
    mode = 'ok'; await open(); await page.evaluate(() => localStorage.setItem('penumbra.profile', JSON.stringify({ rating: 1234, peak: 1234, wins: 1, draws: 0, losses: 0, games: [] })));
    await page.getByText(`Version ${NEW} is available.`).waitFor({ timeout: 15000 }); await button('See what’s new'); await wait(300);
    assert.deepEqual(await page.locator('.update li').allTextContents(), [`News of ${NEW}`]); assert.deepEqual(await page.locator('.versions b').allTextContents(), [OLD, NEW]);
    await button('Update'); await page.locator('.sheet .beam').waitFor();
    const seen = new Set(); detail = () => [...seen].join(' '); await until('progress', async () => { seen.add(await page.locator('.sheet .percent').textContent().catch(() => '')); return seen.size > 3; }, 20000);
    await button('Keep playing'); await wait(300); await button('Two players'); await page.locator('.modes button', { hasText: 'Local' }).click(); await wait(300); await button('Start'); await page.waitForFunction(() => window.penumbra.app.session); await wait(2200);
    await until('download', () => page.evaluate(() => window.shell.updates.state().then((s) => s.phase === 'ready')), 90000);
    await wait(500); assert.equal(await page.locator('.update-note, .veil').count(), 0, 'nothing appears over the game');
    await page.keyboard.press('Escape'); await button('Main menu'); await page.getByText(`Version ${NEW} is ready to install.`).waitFor();
  },
  async '"later" installs nothing; "restart and install" closes, installs and opens again'() {
    await button('Later'); await wait(400); assert.equal(await page.locator('.update-note > *').count(), 0); await app.close(); await wait(2500); assert.equal(registered(), OLD);
    await open(); await page.getByText(`Version ${NEW} is available.`).waitFor({ timeout: 15000 }); await button('See what’s new'); await wait(300); await button('Update');
    await page.locator('.sheet', { hasText: `Version ${NEW} is ready to install.` }).waitFor({ timeout: 90000 });
    const closed = new Promise((r) => app.on('close', r)); await button('Restart and install'); await closed;
    await until('new version installed', () => registered() === NEW, 90000); await until('opened again', running, 30000); await wait(1500);
    stop(); await wait(800); assert.ok(existsSync(desktop) && existsSync(startMenu), 'shortcuts survive');
  },
  async 'after updating: tells the player, keeps the ELO and has nothing left to install'() {
    await open(); await page.getByText(`Penumbra has been updated to version ${NEW}.`).waitFor(); assert.equal(await page.locator('.menu-list small').textContent(), '1234');
    await button('See what’s new'); await wait(300); assert.deepEqual(await page.locator('.update li').allTextContents(), [`News of ${NEW}`]); await button('Close'); await wait(300);
    await check('already have the latest version'); await app.close();
  },
  async 'uninstalls cleanly'() {
    spawnSync(join(folder, `Uninstall ${NAME}.exe`), ['/S']); await until('uninstalled', () => registered() === '' && !existsSync(exe));
    await until('shortcuts removed', () => !existsSync(desktop) && !existsSync(startMenu), 15000);
  },
};

let failed = 0;
try {
  console.log('building two versions, this takes a minute or two'); process.env.CSC_IDENTITY_AUTO_DISCOVERY = 'false';
  await make(OLD); site = await make(NEW); await new Promise((r) => server.listen(PORT, '127.0.0.1', r));
  for (const [name, run] of Object.entries(tests)) { await run(); console.log(`ok    ${name}`); }
} catch (e) { failed = 1; console.log(`FAIL  ${e.stack}`); await page?.screenshot({ path: join(tmpdir(), 'penumbra-update-failure.png') }).catch(() => {}); } finally {
  await app?.close().catch(() => {}); server.close(); server.closeAllConnections();
  if (running()) stop();
  if (existsSync(join(folder, `Uninstall ${NAME}.exe`))) { spawnSync(join(folder, `Uninstall ${NAME}.exe`), ['/S']); await wait(4000); }
  for (const d of [temp, join(process.env.APPDATA, NAME), join(process.env.LOCALAPPDATA, 'penumbra-test-updater')]) try { rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 }); } catch { /* Windows may still hold a file */ }
}
process.exit(failed);
