import { t } from '../i18n';
import type { MoveRecord, Outcome } from '../core/game';
import { other, type Color } from '../core/types';
import type { TimeControl } from '../match/clock';
import type { Match, RemoteSource } from '../match/match';
import { Duel, type JoinError, type Link } from '../net/duel';
import { cleanName, parseFound, type WireMove } from '../net/protocol';
import type { SkinId } from '../skins/catalog';
import type { Hud } from './hud';
import { createScreen, lanSheet, messageSheet, networkScreen, waitingScreen } from './lan-screens';
import { confirmSheet, type MatchConfig } from './screens';

/** The network game on screen. */
export interface Table { match: Match; remote: RemoteSource; hud: Hud; color: Color }
interface Deal { color: Color; time: TimeControl | null; opponent: string; skin: SkinId }

/** What the room needs from the rest of the game. */
export interface RoomHost {
  readonly config: MatchConfig;
  /** What the pieces of whoever is at this computer wear. */
  readonly skin: SkinId;
  saveConfig(): void;
  show(el: HTMLElement, focus?: boolean): void;
  open(make: (close: () => void) => HTMLElement, onClose?: () => void, locked?: boolean): () => void;
  openSettings(): void;
  openManual(): void;
  menu(): void;
  twoPlayers(): void;
  deal(g: Deal): Table;
  /** Lets go of the piece in hand and closes the promotion choice. */
  release(): void;
  refreshRematch(): void;
}

const KEYS = { name: 'penumbra.name', address: 'penumbra.address' };

/** Connects the network to the screens: waiting room, offers, drops and rematch. */
export class Room {
  private duel: Duel | null = null;
  private table: Table | null = null;
  private lobby: ReturnType<typeof networkScreen> | null = null;
  private closeLost: (() => void) | null = null;
  /** Time the opponent reported along with the move that is arriving. */
  private incoming: number | null = null;
  private departed = false;
  private flash: (() => string) | null = null;
  private flashTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly link: Link, private readonly app: RoomHost) {}

  receive(type: string, data: unknown) {
    if (type === 'found') this.lobby?.found(parseFound(data));
    else if (type === 'quit') this.duel?.leave();
    else this.duel?.receive(type, data);
  }

  private get opponent() { return this.duel?.opponent ?? ''; }

  // ─── Room ──────────────────────────────────────────────────────────────

  enter() {
    this.close();
    this.lobby = networkScreen({
      name: localStorage.getItem(KEYS.name) ?? '', address: localStorage.getItem(KEYS.address) ?? '',
      rename: (v) => localStorage.setItem(KEYS.name, v), join: (a) => this.join(a), create: () => this.prepare(), back: () => this.app.twoPlayers(),
    });
    this.app.show(this.lobby.el);
    this.link.find(true);
  }

  private join(address: string) {
    localStorage.setItem(KEYS.address, address.trim().replace(/:47624$/, ''));
    this.lobby?.status(t('lan.connecting'), true);
    this.duel = this.create();
    void this.duel.join(address).catch(() => this.failed('unreachable'));
  }

  private prepare() {
    this.close();
    this.app.show(createScreen(this.app.config, () => void this.openRoom(), () => this.enter()));
  }

  private async openRoom() {
    const { config } = this.app;
    this.app.saveConfig();
    const duel = (this.duel = this.create());
    const room = await duel.host(config.side, config.time).catch(() => null);
    if (this.duel !== duel || !duel.live) return;
    if (!room) {
      this.enter();
      this.lobby!.status(t('lan.blocked'));
      return;
    }
    // Someone may have joined while the screen was being built.
    if (!this.table) this.app.show(waitingScreen(room, () => this.enter()));
  }

  private create() {
    return new Duel(this.link, cleanName(localStorage.getItem(KEYS.name)), {
      start: (g) => this.start(g), move: (m) => this.move(m), end: (o) => this.end(o),
      clock: (ms) => { if (this.table) this.table.match.clock?.set(other(this.table.color), ms); },
      draw: (state) => { if (state === 'declined') this.say(() => t('lan.drawDeclined', { name: this.opponent })); this.notice(); },
      rematch: () => this.app.refreshRematch(),
      lost: () => this.lost(), back: () => this.back(), gone: (why) => this.gone(why), failed: (why) => this.failed(why),
    }, this.app.skin);
  }

  private failed(why: JoinError) { this.lobby?.status(t(`lan.error.${why}`)); if (this.lobby) this.link.find(true); }

  /** Leaves everything related to the network. */
  close() {
    this.duel?.leave();
    this.duel = null;
    this.table = null;
    this.lobby = null;
    this.closeLost = null;
    this.link.stop();
    this.link.awake(false);
  }

  // ─── Game ──────────────────────────────────────────────────────────────

  private start(g: Deal) {
    this.lobby = null;
    this.closeLost = null;
    this.departed = false;
    this.flash = null;
    this.link.find(false);
    this.link.awake(true);
    const table = (this.table = this.app.deal(g));
    this.duel!.left = () => table.match.clock?.remaining(table.color) ?? null;
  }

  private move(m: WireMove) {
    const { match, remote, color } = this.table!;
    const move = match.turn !== color && match.game.records.length === m.ply ? match.game.find(m.from, m.to, m.promo) : undefined;
    if (move === undefined) return this.duel!.distrust();
    this.incoming = m.left;
    remote.deliver(move);
  }

  /** A move, mine or the opponent's, has just entered the game. */
  moved(r: MoveRecord) {
    const { match, color } = this.table!;
    if (r.color === color) this.duel?.move({ from: r.from, to: r.to, promo: r.promotion, left: match.clock?.remaining(color) ?? null });
    else if (this.incoming !== null) match.clock?.set(r.color, this.incoming);
    this.notice();
  }

  ended(o: Outcome) { this.duel?.end(o); this.notice(); }

  private end(o: Outcome) {
    const { match } = this.table!;
    if (match.outcome) match.outcome = o; else match.conclude(o);
  }

  /** Message in the panel: draw offer, answer or waiting. */
  notice() {
    const { duel, table } = this;
    if (!table) return;
    if (!duel || table.match.outcome) return table.hud.notice('');
    if (!duel.theirs.draw) return table.hud.notice(duel.mine.draw ? t('lan.drawWaiting') : this.flash?.() ?? '');
    table.hud.notice(t('lan.drawAsked', { name: this.opponent }), [
      { label: t('lan.accept'), go: () => this.acceptDraw() },
      { label: t('lan.decline'), go: () => { duel.declineDraw(); this.notice(); } },
    ]);
  }

  private say(text: () => string) {
    this.flash = text;
    clearTimeout(this.flashTimer);
    this.flashTimer = setTimeout(() => { this.flash = null; this.notice(); }, 5000);
  }

  private acceptDraw() { if (this.duel?.theirs.draw) this.table?.match.agreeDraw(); }

  menu() {
    const { duel, table, app } = this;
    if (!duel || !table) return;
    const ask = (title: string, yes: string, go: () => void) =>
      app.open((no) => confirmSheet(title, t('lan.rivalWins', { name: this.opponent }), yes, go, no));
    app.open((resume) => lanSheet({
      draw: duel.theirs.draw ? 'accept' : duel.mine.draw ? 'waiting' : 'offer', resume,
      manual: () => app.openManual(),
      settings: () => app.openSettings(),
      tie: () => { resume(); if (duel.theirs.draw) this.acceptDraw(); else { duel.offerDraw(); this.notice(); } },
      resign: () => ask(t('pause.resignTitle'), t('common.resign'), () => { resume(); table.match.resign(table.color); }),
      leave: () => ask(t('lan.leaveTitle'), t('lan.leaveYes'), () => app.menu()),
    }));
  }

  // ─── Drops and goodbyes ────────────────────────────────────────────────

  private lost() {
    const { table, app } = this;
    if (!table) return;
    if (table.match.outcome) return app.refreshRematch();
    if (this.closeLost) return;
    table.match.pause();
    app.release();
    const close = app.open(() => messageSheet(t('lan.lost'), t('lan.lostText', { name: this.opponent }), t('lan.leave'), () => app.menu()), undefined, true);
    this.closeLost = () => { this.closeLost = null; close(); };
  }

  private back() {
    this.closeLost?.();
    this.table?.match.resume();
    this.app.refreshRematch();
  }

  private gone(why: 'left' | 'broken') {
    const { table, app } = this;
    this.departed = true;
    this.closeLost?.();
    if (!table) return;
    if (table.match.outcome) return app.refreshRematch();
    if (why === 'left') return table.match.conclude({ winner: table.color, reason: 'resign' });
    table.match.pause();
    app.release();
    app.open(() => messageSheet(t('lan.broken'), t('lan.brokenText'), t('common.toMenu'), () => app.menu()), undefined, true);
  }

  // ─── Result ────────────────────────────────────────────────────────────

  /** Result sentence when the reason depends on who is on the other side. */
  resultText(o: Outcome): string | undefined {
    if (o.reason !== 'resign') return undefined;
    if (o.winner !== this.table?.color) return t('lan.youResigned');
    return t(this.departed ? 'lan.rivalLeft' : 'lan.rivalResigned', { name: this.opponent });
  }

  askRematch() { this.duel?.askRematch(); this.app.refreshRematch(); }

  get rematch(): { note: string; enabled: boolean } {
    const d = this.duel;
    if (!d || this.departed) return { note: t('lan.gone', { name: this.opponent }), enabled: false };
    if (!d.connected) return { note: t('lan.retrying'), enabled: false };
    if (d.mine.rematch) return { note: t('lan.rematchWaiting', { name: this.opponent }), enabled: false };
    return { note: d.theirs.rematch ? t('lan.rematchAsked', { name: this.opponent }) : '', enabled: true };
  }
}
