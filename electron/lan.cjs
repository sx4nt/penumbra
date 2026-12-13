const dgram = require('node:dgram');
const net = require('node:net');
const os = require('node:os');

/**
 * Transport for network games: discovery over UDP and conversation over TCP, one JSON message per line.
 * It knows nothing about chess; the game itself (src/net) understands and checks the messages.
 */
const PORT = 47624;
const PROBE = 'penumbra?1';
const MAX_LINE = 32 * 1024;
const MAX_PEERS = 4;
const BEAT_MS = 2000;
const SILENCE_MS = 8000;
const PROBE_MS = 1500;
const FOUND_MS = 5000;

const KNOWN = [[/radmin/i, 'Radmin VPN'], [/tailscale/i, 'Tailscale'], [/zerotier/i, 'ZeroTier'], [/hamachi/i, 'Hamachi']];
const VIRTUAL = /vethernet|virtualbox|vmware|wsl|docker|hyper-v/i;

/** Network adapters someone could reach us through; VPN ones come first. */
function adapters() {
  const out = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    for (const a of list ?? []) {
      if (a.family !== 'IPv4' || a.internal || a.address.startsWith('169.254.') || VIRTUAL.test(name)) continue;
      const vpn = KNOWN.find(([re]) => re.test(name));
      const mask = a.netmask.split('.').map(Number);
      const broadcast = a.address.split('.').map((n, i) => (Number(n) | (~mask[i] & 255))).join('.');
      out.push({ address: a.address, broadcast, label: vpn ? vpn[1] : null, vpn: Boolean(vpn) });
    }
  }
  return out.sort((a, b) => Number(b.vpn) - Number(a.vpn));
}

/** "26.1.2.3" or "26.1.2.3:47625"; anything else is refused. */
function parseAddress(text) {
  const m = /^\s*(\d{1,3}(?:\.\d{1,3}){3})(?::(\d{1,5}))?\s*$/.exec(String(text));
  if (!m || !net.isIPv4(m[1])) return null;
  const port = m[2] ? Number(m[2]) : PORT;
  return port > 0 && port < 65536 ? { host: m[1], port } : null;
}

class Lan {
  /** `emit(type, data)` carries events to the window. `bind` restricts where tests listen. */
  constructor(emit, bind = '0.0.0.0') {
    this.emit = emit;
    this.bind = bind;
    this.peers = new Map();
    this.nextId = 1;
    this.server = null;
    this.beacon = null;
    this.finder = null;
    this.advert = null;
  }

  get active() { return Boolean(this.server || this.peers.size); }

  // ─── Hosting ───────────────────────────────────────────────────────────

  async host(advert) {
    this.stop();
    const server = net.createServer((socket) => {
      if (this.peers.size >= MAX_PEERS) socket.destroy();
      else this.adopt(socket);
    });
    const port = await this.listen(server);
    server.on('error', () => {});
    this.server = server;
    this.advertise(advert && { ...advert, port });
    return { port, standard: port === PORT, addresses: adapters().map(({ address, label, vpn }) => ({ address, label, vpn })) };
  }

  /** Uses the default port; if another program already has it, tries the next ones. */
  async listen(server) {
    for (let port = PORT; ; port++) {
      try {
        await new Promise((resolve, reject) => {
          server.once('error', reject);
          server.listen({ port, host: this.bind, exclusive: true }, () => { server.off('error', reject); resolve(); });
        });
        return port;
      } catch (e) {
        if (port >= PORT + 9) throw e;
      }
    }
  }

  /** Answers anyone looking for games; `null` leaves the list. */
  advertise(advert) {
    this.advert = advert;
    if (!advert) { this.beacon?.close(); this.beacon = null; return; }
    if (this.beacon) return;
    const socket = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    socket.on('error', () => { if (this.beacon === socket) this.beacon = null; try { socket.close(); } catch { /* already closed */ } });
    socket.on('message', (data, from) => {
      if (this.advert && data.toString() === PROBE) socket.send(JSON.stringify(this.advert), from.port, from.address, () => {});
    });
    socket.bind(PORT, this.bind);
    this.beacon = socket;
  }

  // ─── Searching ─────────────────────────────────────────────────────────

  find(on) {
    if (!on) {
      clearInterval(this.finder?.timer);
      this.finder?.socket.close();
      this.finder = null;
      return;
    }
    if (this.finder) return;
    const socket = dgram.createSocket('udp4');
    const found = new Map();
    const finder = { socket, timer: null };
    socket.on('error', () => {});
    socket.on('message', (data, from) => {
      if (data.length > 1024 || found.size > 50) return;
      let advert;
      try { advert = JSON.parse(data.toString()); } catch { return; }
      if (!advert || typeof advert.id !== 'string') return;
      const known = found.get(advert.id);
      // The same game answers through several adapters; the first path that worked wins.
      if (known && known.address !== from.address && Date.now() - known.seen < FOUND_MS) return;
      found.set(advert.id, { advert, address: from.address, seen: Date.now() });
      report();
    });
    const report = () => this.emit('found', [...found.values()].map(({ advert, address }) => ({ ...advert, address })));
    const probe = () => {
      let expired = false;
      for (const [id, f] of found) if (Date.now() - f.seen > FOUND_MS) expired = found.delete(id);
      if (expired) report();
      for (const to of new Set([...adapters().map((a) => a.broadcast), '127.0.0.1'])) socket.send(PROBE, PORT, to, () => {});
    };
    socket.bind(0, () => {
      if (this.finder !== finder) return;
      socket.setBroadcast(true);
      probe();
      finder.timer = setInterval(probe, PROBE_MS);
    });
    this.finder = finder;
  }

  // ─── Conversation ──────────────────────────────────────────────────────

  /** Resolves with the connection number, or with the reason it did not connect. */
  join(address) {
    const to = parseAddress(address);
    if (!to) return Promise.resolve({ error: 'address' });
    return new Promise((resolve) => {
      const socket = net.connect({ ...to, family: 4 });
      const fail = (error) => { clearTimeout(timer); socket.destroy(); resolve({ error }); };
      const timer = setTimeout(() => fail('timeout'), 6000);
      socket.once('error', (e) => fail(e.code === 'ECONNREFUSED' ? 'refused' : 'unreachable'));
      socket.once('connect', () => {
        clearTimeout(timer);
        socket.removeAllListeners('error');
        resolve({ id: this.adopt(socket) });
      });
    });
  }

  adopt(socket) {
    const id = this.nextId++;
    let buffer = '';
    socket.setNoDelay(true);
    socket.setEncoding('utf8');
    // Only what arrives counts: the socket's own timeout is also reset when we send.
    let heard = Date.now();
    const beat = setInterval(() => {
      if (Date.now() - heard > SILENCE_MS) socket.destroy();
      else socket.write('\n');
    }, BEAT_MS);
    socket.on('error', () => {});
    socket.on('data', (chunk) => {
      heard = Date.now();
      buffer += chunk;
      const lines = buffer.split('\n');
      buffer = lines.pop();
      if (buffer.length > MAX_LINE || lines.some((l) => l.length > MAX_LINE)) { socket.destroy(); return; }
      for (const line of lines) {
        if (!line) continue;
        try { this.emit('message', { id, message: JSON.parse(line) }); } catch { socket.destroy(); return; }
      }
    });
    socket.on('close', () => {
      clearInterval(beat);
      if (this.peers.delete(id)) this.emit('close', { id });
    });
    this.peers.set(id, socket);
    this.emit('open', { id });
    return id;
  }

  send(id, message) { this.peers.get(id)?.write(`${JSON.stringify(message)}\n`); }

  /** Closes after delivering what was already sent. */
  drop(id) {
    const socket = this.peers.get(id);
    if (!socket) return;
    this.peers.delete(id);
    socket.end();
    setTimeout(() => socket.destroy(), 1500).unref?.();
  }

  stop() {
    this.find(false);
    this.advertise(null);
    this.server?.close();
    this.server = null;
    for (const id of [...this.peers.keys()]) this.drop(id);
  }
}

module.exports = { Lan, PORT, parseAddress, adapters };
