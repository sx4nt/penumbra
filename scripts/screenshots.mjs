/** Takes the pictures used in README.md. Usage: npm run build && node scripts/screenshots.mjs */
import { mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron } from 'playwright-core';

const profile = mkdtempSync(join(tmpdir(), 'penumbra-shots-'));
const app = await _electron.launch({ executablePath: createRequire(import.meta.url)('electron'), args: ['.', '--debug-hooks', '--no-update-check', '--system-language=en-US', `--user-data-dir=${profile}`] });
const page = await app.firstWindow();
const wait = (ms) => page.waitForTimeout(ms);
const shot = (name) => page.screenshot({ path: `docs/images/${name}.jpg`, quality: 90 });
const button = (name) => page.locator('.screen:not(.leave):not(.covered)').getByRole('button', { name, exact: true }).last().click();
const square = (s) => page.evaluate((i) => window.penumbra.stage.squareOnScreen(i), (s.charCodeAt(1) - 49) * 8 + s.charCodeAt(0) - 97);
const click = async (s) => { const p = await square(s); await page.mouse.click(p.x, p.y); };
const move = async (u) => { await click(u.slice(0, 2)); await click(u.slice(2)); };

try {
  await page.setViewportSize({ width: 1440, height: 860 }); await page.waitForSelector('.menu-list'); await wait(3500); await shot('menu');
  await button('Settings'); await wait(300); await page.getByRole('switch', { name: /Move ratings/ }).click(); await button('Done'); await wait(300);
  await button('Play the computer'); await wait(600); await shot('levels'); await button('Back'); await wait(400);
  await button('Two players'); await wait(300); await button('Start'); await wait(2800);
  for (const u of ['e2e4', 'e7e5', 'g1f3', 'd7d6', 'f1c4', 'c8g4', 'b1c3', 'g7g6']) { await move(u); await wait(1500); }
  await move('f3e5'); await wait(4300); await page.mouse.move(5, 5); await wait(300); await shot('brilliant');
} finally {
  await app.close(); try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 400 }); } catch { /* Windows may still hold a file */ }
}
