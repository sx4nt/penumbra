import os from 'node:os';
import { createServer } from 'vite';
os.setPriority(os.constants.priority.PRIORITY_BELOW_NORMAL);
const server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } });
const { duel } = await server.ssrLoadModule('/tests/arena.ts');
const [a, b, n, pace] = process.argv.slice(2);
console.log(JSON.stringify(duel(a, b, Number(n), Number(pace ?? 1))));
await server.close();
