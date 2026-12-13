const { app, BrowserWindow, Menu, ipcMain, net, protocol } = require('electron');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { Lan } = require('./lan.cjs');
const { Updater } = require('./updater.cjs');

const ROOT = path.join(__dirname, '..', 'dist');
const ORIGIN = 'app://penumbra';

// A scheme of our own gives the page a stable origin: modules, workers and storage behave as on the web.
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
// Laptops with two graphics cards: use the dedicated one.
app.commandLine.appendSwitch('force_high_performance_gpu');

if (!app.requestSingleInstanceLock()) app.quit();

let win = null;

// In tests, listening stays on this computer and does not trigger the firewall.
const testBind = process.argv.includes('--debug-hooks') ? process.argv.find((a) => a.startsWith('--lan-bind='))?.slice(11) : undefined;
const lan = new Lan((type, data) => { if (win && !win.isDestroyed()) win.webContents.send('lan', type, data); }, testBind);

/** Only the game's own page may use the network. */
const trusted = (e) => e.senderFrame?.url.startsWith(`${ORIGIN}/`) ?? false;

function serveLan() {
  const handle = (name, fn) => ipcMain.handle(`lan-${name}`, (e, ...args) => { if (trusted(e)) return fn(...args); });
  const on = (name, fn) => ipcMain.on(`lan-${name}`, (e, ...args) => { if (trusted(e)) fn(...args); });
  handle('host', (advert) => lan.host(advert).catch(() => null));
  handle('join', (address) => lan.join(address));
  on('find', (yes) => lan.find(Boolean(yes)));
  on('advertise', (advert) => lan.advertise(advert));
  on('send', (id, message) => lan.send(id, message));
  on('drop', (id) => lan.drop(id));
  on('stop', () => lan.stop());
  // During a network game, a minimized window keeps counting time and answering.
  on('awake', (yes) => win?.webContents.setBackgroundThrottling(!yes));
}

function serveUpdates() {
  const updater = new Updater((state) => { if (win && !win.isDestroyed()) win.webContents.send('update', state); }, { busy: () => lan.active });
  ipcMain.handle('update-state', (e) => (trusted(e) ? updater.state : null));
  for (const name of ['check', 'download', 'install']) ipcMain.on(`update-${name}`, (e) => { if (trusted(e)) void updater[name](); });
  if (!process.argv.includes('--no-update-check')) setTimeout(() => void updater.check(true), 4000);
}

/** The language Windows itself is shown in. Electron's own locale cannot tell: it only knows the languages shipped with the game. */
function systemLanguage() {
  const asked = process.argv.includes('--debug-hooks') && process.argv.find((a) => a.startsWith('--system-language='));
  return asked ? asked.slice(18) : app.getPreferredSystemLanguages()[0] ?? app.getLocale();
}
app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });

function serve(request) {
  const url = new URL(request.url);
  const file = path.normalize(path.join(ROOT, decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname)));
  if (!file.startsWith(ROOT + path.sep)) return new Response('', { status: 403 });
  return net.fetch(pathToFileURL(file).toString());
}

function createWindow() {
  win = new BrowserWindow({
    width: 1440, height: 860, minWidth: 960, minHeight: 600, useContentSize: true,
    backgroundColor: '#0a0b0d', show: false, title: 'Penumbra', autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  win.once('ready-to-show', () => win.show());
  let leaving = false;
  win.on('close', (e) => {
    if (leaving || !lan.active) return;
    // Leaves time to tell the opponent before quitting.
    e.preventDefault();
    leaving = true;
    win.webContents.send('lan', 'quit');
    setTimeout(() => { lan.stop(); setTimeout(() => win?.destroy(), 150); }, 150);
  });
  win.on('closed', () => { win = null; });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith(ORIGIN)) e.preventDefault(); });
  win.on('enter-full-screen', () => win.webContents.send('fullscreen', true));
  win.on('leave-full-screen', () => win.webContents.send('fullscreen', false));
  win.loadURL(`${ORIGIN}/index.html${process.argv.includes('--debug-hooks') ? '?debug' : ''}`);
}

app.whenReady().then(() => {
  Menu.setApplicationMenu(null);
  protocol.handle('app', serve);
  ipcMain.on('quit', () => app.quit());
  ipcMain.on('set-fullscreen', (_e, on) => win?.setFullScreen(Boolean(on)));
  ipcMain.handle('is-fullscreen', () => win?.isFullScreen() ?? false);
  ipcMain.handle('system-language', systemLanguage);
  serveLan();
  serveUpdates();
  createWindow();
});
app.on('window-all-closed', () => app.quit());
