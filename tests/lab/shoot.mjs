// Usage: node tests/lab/shoot.mjs <script.js> ; the script receives { page, save }.
import { chromium } from 'playwright-core';
import { createServer } from 'vite';
import { writeFileSync, mkdirSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
mkdirSync('shots', { recursive: true });
const server = await createServer({ server: { port: 5199, strictPort: false }, logLevel: 'error' });
await server.listen();
const url = server.resolvedUrls.local[0];
const browser = await chromium.launch({ channel: 'msedge', args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1000, height: 1000 } });
const seen = new Set();
page.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !seen.has(m.text()) && seen.add(m.text()) && seen.size < 12) console.log(`[${m.type()}]`, m.text().slice(0, 900)); });
page.on('pageerror', (e) => console.log('[pageerror]', e.message, e.stack?.slice(0, 600)));
try {
  await page.goto(url + 'tests/lab/index.html');
  await page.waitForFunction(() => window.ready, null, { timeout: 60000 });
  const save = (name, data) => { writeFileSync(`shots/${name}.png`, Buffer.from(data.split(',')[1], 'base64')); console.log(`shots/${name}.png`); };
  const script = await import(pathToFileURL(resolve(process.argv[2])));
  await script.default({ page, save, url });
} finally { await browser.close(); await server.close(); }
