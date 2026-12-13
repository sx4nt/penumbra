import type { Outcome } from '../core/game';
import { other, type Color } from '../core/types';
import type { TimeControl } from '../match/clock';
import { DEFAULT_SKIN, type SkinId } from '../skins/catalog';
import { PROTOCOL, parseMessage, type Advert, type Message, type WireMove } from './protocol';

/** What the Windows side offers to talk to the network. */
export interface Link {
  host(advert: Omit<Advert, 'port'>): Promise<{ port: number; standard: boolean; addresses: { address: string; label: string | null; vpn: boolean }[] } | null>;
  join(address: string): Promise<{ id: number } | { error: JoinError }>;
  find(on: boolean): void;
  advertise(advert: Advert | null): void;
  send(id: number, message: Message): void;
  drop(id: number): void;
  stop(): void;
  /** Keeps the game answering while the window is minimized. */
  awake(on: boolean): void;
}
export type JoinError = 'address' | 'timeout' | 'refused' | 'unreachable' | 'silent' | 'version' | 'busy' | 'gone';

export interface DuelEvents {
  /** Starts a game; `color` belongs to whoever is at this computer. */
  start(g: { color: Color; time: TimeControl | null; opponent: string; skin: SkinId }): void;
  move(m: WireMove): void;
  end(o: Outcome): void;
  /** The time the opponent says they have, when coming back from a drop. */
  clock(leftMs: number): void;
  draw(state: 'offered' | 'declined'): void;
  rematch(): void;
  lost(): void;
  back(): void;
  /** The opponent left, or the conversation no longer makes sense. There is no way back. */
  gone(why: 'left' | 'broken'): void;
  failed(why: JoinError): void;
}

const HELLO_MS = 6000;
const RETRY_MS = 1500;

/**
 * A series of games between two computers. Whoever opened the room sets the conditions and starts the games;
 * otherwise both sides are equal: each checks the other's moves and owns its own clock.
 */
export class Duel {
  opponent = '';
  /** What the opponent's pieces wear; they told us when we met. */
  opponentSkin: SkinId = DEFAULT_SKIN;
  color: Color = 0;
  /** Open requests, mine and the opponent's. */
  readonly mine = { draw: false, rematch: false };
  readonly theirs = { draw: false, rematch: false };
  /** Time left for whoever is at this computer; the game fills it in. */
  left: () => number | null = () => null;

  private peer: number | null = null;
  private phase: 'waiting' | 'playing' | 'over' | 'closed' = 'waiting';
  private token = '';
  private game = 0;
  private log: WireMove[] = [];
  private ending: Outcome | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private address = '';
  private terms: { side: Color | 'random'; time: TimeControl | null } | null = null;

  constructor(private readonly link: Link, private readonly name: string, private readonly on: DuelEvents, private readonly skin: SkinId = DEFAULT_SKIN) {}

  get isHost() { return this.terms !== null; }
  get connected() { return this.peer !== null; }
  get live() { return this.phase !== 'closed'; }

  // ─── Joining ───────────────────────────────────────────────────────────

  /** Opens the room; the first to arrive is the opponent. */
  host(side: Color | 'random', time: TimeControl | null) {
    this.terms = { side, time };
    this.token = crypto.randomUUID();
    return this.link.host({ id: crypto.randomUUID(), name: this.name, v: PROTOCOL, color: side === 'random' ? side : other(side), time });
  }

  async join(address: string) {
    this.address = address;
    const r = await this.link.join(address);
    if (this.phase === 'closed') { if ('id' in r) this.link.drop(r.id); return; }
    if ('error' in r) return this.fail(r.error);
    this.peer = r.id;
    this.hello();
    this.timer = setTimeout(() => this.fail('silent'), HELLO_MS);
  }

  private hello() {
    const seat = this.token ? { token: this.token, game: this.game, plies: this.log.length, left: this.left() } : null;
    this.send({ t: 'hello', v: PROTOCOL, name: this.name, skin: this.skin, seat });
  }

  private fail(why: JoinError) {
    if (this.phase === 'closed') return;
    this.close();
    this.on.failed(why);
  }

  // ─── Game ──────────────────────────────────────────────────────────────

  move(m: Omit<WireMove, 'ply'>) {
    if (this.phase !== 'playing') return;
    const full = { ply: this.log.length, ...m };
    this.log.push(full);
    // Moving answers the offer that was on the table.
    this.theirs.draw = false;
    this.send({ t: 'move', ...full });
  }

  /** Ending decided here. Mate and board draws are concluded by each side on its own. */
  end(o: Outcome) {
    if (this.phase !== 'playing') return;
    this.conclude();
    if (!['resign', 'timeout', 'timeout-material', 'agreement'].includes(o.reason)) return;
    this.ending = o;
    this.send({ t: 'end', winner: o.winner, reason: o.reason });
  }

  offerDraw() {
    if (this.phase !== 'playing' || this.mine.draw) return;
    this.mine.draw = true;
    this.send({ t: 'draw' });
  }
  declineDraw() { if (this.theirs.draw) { this.theirs.draw = false; this.send({ t: 'no-draw' }); } }

  askRematch() {
    if (this.phase !== 'over' || this.mine.rematch) return;
    this.mine.rematch = true;
    this.send({ t: 'rematch' });
    this.agree();
  }

  leave() {
    if (this.phase === 'closed') return;
    this.send({ t: 'bye' });
    this.close();
  }

  private conclude() { this.phase = 'over'; this.mine.draw = this.theirs.draw = false; }

  /** Whoever opened the room starts the next game when both want it; colors swap. */
  private agree() {
    if (this.terms && this.mine.rematch && this.theirs.rematch && this.peer !== null) this.begin(other(this.color));
  }

  private begin(color: Color) {
    this.reset(this.game + 1, color);
    this.announce();
    this.on.start({ color, time: this.terms!.time, opponent: this.opponent, skin: this.opponentSkin });
  }

  private announce() { this.send({ t: 'start', game: this.game, color: other(this.color), time: this.terms!.time }); }

  private reset(game: number, color: Color) {
    this.game = game;
    this.color = color;
    this.log = [];
    this.ending = null;
    this.phase = 'playing';
    Object.assign(this.mine, { draw: false, rematch: false });
    Object.assign(this.theirs, { draw: false, rematch: false });
  }

  // ─── Network ───────────────────────────────────────────────────────────

  private send(m: Message) { if (this.peer !== null) this.link.send(this.peer, m); }

  private close() {
    this.phase = 'closed';
    this.peer = null;
    clearTimeout(this.timer);
    this.link.stop();
  }

  /** The move received is not possible in this game. */
  distrust() { this.finish('broken'); }

  private finish(why: 'left' | 'broken') {
    if (this.phase === 'closed') return;
    if (why === 'broken') this.send({ t: 'bye' });
    this.close();
    this.on.gone(why);
  }

  /** Events coming from the transport. */
  receive(type: string, data: any) {
    if (this.phase === 'closed') return;
    if (type === 'close' && data.id === this.peer) this.dropped();
    if (type !== 'message') return;
    const m = parseMessage(data.message);
    if (m?.t === 'hello') { if (this.terms) this.greet(data.id, m); return; }
    if (data.id !== this.peer) return;
    if (m) this.handle(m); else this.finish('broken');
  }

  private dropped() {
    this.peer = null;
    if (this.phase === 'waiting') { if (!this.terms) this.fail('unreachable'); return; }
    this.on.lost();
    if (!this.terms) this.retry();
  }

  private retry() {
    clearTimeout(this.timer);
    this.timer = setTimeout(async () => {
      const r = await this.link.join(this.address);
      if (this.phase === 'closed') { if ('id' in r) this.link.drop(r.id); return; }
      if ('error' in r) return this.retry();
      this.peer = r.id;
      this.hello();
    }, RETRY_MS);
  }

  private greet(id: number, m: Extract<Message, { t: 'hello' }>) {
    const refuse = (why: 'version' | 'busy' | 'gone') => { this.link.send(id, { t: 'refuse', why }); this.link.drop(id); };
    if (m.v !== PROTOCOL) return refuse('version');
    if (m.seat) {
      if (m.seat.token !== this.token || this.phase === 'waiting') return refuse('gone');
      // The old connection may still look alive on this side.
      if (this.peer !== null && this.peer !== id) { this.link.drop(this.peer); this.on.lost(); }
      this.peer = id;
      if (m.seat.game !== this.game) { this.announce(); this.repeat(0); } else this.repeat(m.seat.plies);
      this.send({ t: 'resync', plies: this.log.length, left: this.left() });
      this.repeatAsks();
      if (m.seat.left !== null && m.seat.game === this.game) this.on.clock(m.seat.left);
      this.on.back();
      return;
    }
    if (this.phase !== 'waiting') return refuse('busy');
    this.peer = id;
    this.opponent = m.name;
    this.opponentSkin = m.skin;
    this.link.advertise(null);
    this.send({ t: 'welcome', name: this.name, skin: this.skin, token: this.token });
    const { side } = this.terms!;
    this.begin(side === 'random' ? (Math.random() < 0.5 ? 0 : 1) : side);
  }

  /** Sends again what the other side did not get to receive. */
  private repeat(from: number) {
    for (const m of this.log.slice(from)) this.send({ t: 'move', ...m });
    if (this.ending) this.send({ t: 'end', winner: this.ending.winner, reason: this.ending.reason });
  }
  private repeatAsks() {
    if (this.mine.draw) this.send({ t: 'draw' });
    if (this.mine.rematch) this.send({ t: 'rematch' });
  }

  private handle(m: Message) {
    switch (m.t) {
      case 'welcome':
        clearTimeout(this.timer);
        this.opponent = m.name;
        this.opponentSkin = m.skin;
        this.token = m.token;
        return;
      case 'refuse':
        return this.phase === 'waiting' ? this.fail(m.why) : this.finish('left');
      case 'start':
        if (this.terms || !this.token) return this.finish('broken');
        this.reset(m.game, m.color);
        return this.on.start({ color: m.color, time: m.time, opponent: this.opponent, skin: this.opponentSkin });
      case 'resync':
        this.repeat(m.plies);
        this.repeatAsks();
        if (m.left !== null) this.on.clock(m.left);
        return this.on.back();
      case 'move':
        if (m.ply < this.log.length || this.phase !== 'playing') return;
        if (m.ply > this.log.length || m.ply % 2 === this.color) return this.finish('broken');
        this.log.push({ ply: m.ply, from: m.from, to: m.to, promo: m.promo, left: m.left });
        this.mine.draw = false;
        return this.on.move(m);
      case 'end': {
        // Nobody ends the game in their own favour, or draws without an offer.
        const fair = m.reason === 'agreement' ? this.mine.draw || this.phase === 'over' : m.reason === 'timeout-material' || m.winner === this.color;
        const tied = m.reason === 'agreement' || m.reason === 'timeout-material';
        if (!fair || tied !== (m.winner === null)) return this.finish('broken');
        // Two endings crossed on the network: the one from whoever opened the room counts.
        if (this.phase === 'over' && (this.terms || !this.ending)) return;
        this.conclude();
        return this.on.end({ winner: m.winner, reason: m.reason });
      }
      case 'draw':
        if (this.phase !== 'playing') return;
        this.theirs.draw = true;
        return this.on.draw('offered');
      case 'no-draw':
        if (!this.mine.draw) return;
        this.mine.draw = false;
        return this.on.draw('declined');
      case 'rematch':
        // Mate may arrive before this side finishes concluding the game.
        this.theirs.rematch = true;
        this.on.rematch();
        return this.agree();
      case 'bye': return this.finish('left');
    }
  }
}
