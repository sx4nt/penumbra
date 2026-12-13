const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const STABLE = /^\d+\.\d+\.\d+$/;
const OFFLINE = /net::ERR_|ENOTFOUND|ECONN|ETIMEDOUT|EAI_AGAIN/;

/** Turns the library's failures into the few situations a player can understand. */
function reason(e) {
  const code = String(e?.code ?? ''), text = `${code} ${e?.message ?? e}`;
  if (/CHECKSUM|SIGNATURE|sha512/i.test(text)) return 'integrity';
  if (OFFLINE.test(text)) return 'offline';
  if (/NOT_FOUND|no.published|\b404\b|\b406\b/i.test(text)) return 'server';
  return 'other';
}

/**
 * Looks for, downloads and installs new versions.
 * Where they come from is fixed at build time (app-update.yml, inside the installed folder): the page cannot choose an address.
 * electron-updater checks the SHA-512 of every download, and the publisher too once the game is signed.
 */
class Updater {
  constructor(emit, { busy }) {
    this.emit = emit;
    this.busy = busy;
    this.state = { phase: 'idle', installed: app.getVersion() };
    const source = path.join(process.resourcesPath, 'app-update.yml');
    // Development copies and builds with no release page never update themselves.
    if (!app.isPackaged || !fs.existsSync(source)) { this.state.phase = 'unavailable'; return; }
    const { autoUpdater } = require('electron-updater');
    this.lib = autoUpdater;
    Object.assign(autoUpdater, {
      logger: null, autoDownload: false, autoInstallOnAppQuit: false,
      allowPrerelease: false, allowDowngrade: false, disableWebInstaller: true,
    });
    autoUpdater.on('download-progress', (p) => this.set({ phase: 'downloading', done: p.transferred, total: p.total, percent: p.percent }));
    autoUpdater.on('error', (e) => { if (this.state.phase === 'installing') this.fail(e, 'install'); });
  }

  set(change) {
    this.state = { ...this.state, error: undefined, ...change };
    this.emit(this.state);
  }

  fail(e, kind = reason(e)) { this.set({ phase: 'error', error: kind }); }

  /** `quiet`: the check made at startup, which says nothing when it fails. */
  async check(quiet = false) {
    if (!this.lib || !['idle', 'current', 'available', 'error'].includes(this.state.phase)) return;
    this.set({ phase: 'checking', version: undefined, notes: undefined });
    try {
      const found = await this.lib.checkForUpdates();
      const info = found?.updateInfo;
      if (!found?.isUpdateAvailable || !STABLE.test(info.version)) return this.set({ phase: 'current' });
      this.set({ phase: 'available', version: info.version, notes: typeof info.releaseNotes === 'string' ? info.releaseNotes.slice(0, 20000) : '' });
    } catch (e) {
      if (quiet) this.set({ phase: 'idle' }); else this.fail(e);
    }
  }

  async download() {
    if (!this.lib || !this.state.version || !['available', 'error'].includes(this.state.phase)) return;
    this.set({ phase: 'downloading', done: 0, total: 0, percent: 0 });
    try {
      await this.lib.downloadUpdate();
      this.set({ phase: 'ready' });
    } catch (e) { this.fail(e); }
  }

  install() {
    if (this.state.phase !== 'ready' || this.busy()) return;
    this.set({ phase: 'installing' });
    // Lets the window say what is about to happen. Silent install; the game opens again by itself.
    setTimeout(() => {
      try { this.lib.quitAndInstall(true, true); } catch (e) { this.fail(e, 'install'); }
    }, 900);
    setTimeout(() => { if (this.state.phase === 'installing') this.fail(null, 'install'); }, 20000);
  }
}

module.exports = { Updater, reason };
