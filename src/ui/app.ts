import { ComputerSource, Judge } from '../ai/engine';
import type { Grade } from '../ai/grade';
import { LEVELS } from '../ai/levels';
import type { Audio } from '../audio/audio';
import { setLanguage, t, type Language } from '../i18n';
import type { MoveRecord, Outcome } from '../core/game';
import { premoves, type Target } from '../core/premove';
import { FLAG_CAPTURE, PAWN, WHITE, colorOf, makePiece, moveFlags, moveTo, rankOf, typeOf, type Color, type PieceType, type Square } from '../core/types';
import { HumanSource, Match, RemoteSource, type MoveSource } from '../match/match';
import type { TimeControl } from '../match/clock';
import type { Link } from '../net/duel';
import { newProfile, parseProfile, rate, type RatedGame } from '../rating/elo';
import { parseSettings } from '../settings';
import { DEFAULT_SKIN, type SkinId } from '../skins/catalog';
import { BOX_PRICE, MIN_PLIES, earn, openBox, parseCollection } from '../skins/collection';
import type { Stage, Wear } from '../stage/stage';
import { BadgeLayer, GRADES } from './badges';
import { Hud, type Seat } from './hud';
import { manualSheet } from './manual';
import { Room, type RoomHost } from './room';
import { Updates, type UpdateLink } from './updates';
import { Wardrobe, prizeSheet } from './wardrobe';
import { computerScreen, confirmSheet, localScreen, twoPlayersScreen, menuScreen, pauseSheet, profileSheet, promotionPicker, resultScreen, settingsSheet, type MatchConfig } from './screens';

/** Optional bridge to the Windows side; absent when running in a browser. */
interface Shell { systemLanguage(): Promise<string>; updates: UpdateLink; quit(): void; setFullscreen(v: boolean): void; isFullscreen(): Promise<boolean>; onFullscreen(fn: (v: boolean) => void): void; lan: Link & { on(fn: (type: string, data: unknown) => void): void } }
export const shell = (window as unknown as { shell?: Shell }).shell;

const KEYS = { settings: 'penumbra.settings', profile: 'penumbra.profile', config: 'penumbra.config', collection: 'penumbra.collection' };
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

interface Session {
  config: MatchConfig; match: Match; hud: Hud; human: Color | null; flipped: boolean;
  /** Scene of the last move and its judgement; the AI waits for both. */
  settled: Promise<unknown>; verdict: Promise<unknown>;
  /** Grows with every move or undo: used to discard late answers. */
  moves: number;
  /** How many moves the board is showing while the person looks back; `null` is the game itself. */
  viewing: number | null;
  /** Opens the result again; exists once the final scene ends. */
  showResult?: () => void;
  /** The opponent is at another computer. */
  lan: boolean;
  /** Premove the person set up. */
  premove: { from: Square; to: Square; promo: PieceType | 0 } | null;
  /** Rating of each move, when the indicator is on. */
  grades: Map<MoveRecord, Grade>;
  /** Possible premoves in position number `at`. */
  options: { at: number; from: Map<Square, Target[]> } | null;
}

/** Connects game, stage, sound and screens. */
export class App implements RoomHost {
  private readonly settings = parseSettings(localStorage.getItem(KEYS.settings));
  private profile = parseProfile(localStorage.getItem(KEYS.profile));
  private collection = parseCollection(localStorage.getItem(KEYS.collection));
  readonly config: MatchConfig;
  private readonly room: Room | null;
  private readonly judge = new Judge();
  /** A separate process: rating moves does not delay the computer's answer. */
  private readonly grader = new Judge();
  private readonly badges = new BadgeLayer();
  private leavePrize: () => void = () => {};
  private session: Session | null = null;
  private screen: HTMLElement | null = null;
  private sheets: { el: HTMLElement; make: (close: () => void) => HTMLElement; close: () => void; focus: Element | null; locked: boolean }[] = [];
  private readonly updates: Updates;
  private promotion: HTMLElement | null = null;
  private fullscreen = false;

  constructor(private readonly root: HTMLElement, private readonly stage: Stage, private readonly audio: Audio) {
    this.config = this.loadConfig();
    this.updates = new Updates(shell?.updates ?? null, { playing: () => !!this.session && !this.session.match.outcome, open: (make) => this.open(make) });
    this.room = shell ? new Room(shell.lan, this) : null;
    shell?.lan.on((type, data) => this.room!.receive(type, data));
    stage.onCue = (c) => audio.cue(c);
    stage.onResize = () => this.layout();
    this.root.append(this.badges.el);
    this.applySettings();
    this.listen();
    shell?.onFullscreen((v) => { this.fullscreen = v; });
    void shell?.isFullscreen().then((v) => { this.fullscreen = v; });
    this.menu();
    const frame = () => {
      requestAnimationFrame(frame);
      const s = this.session;
      if (!s) return;
      s.match.poll();
      s.hud.frame();
      this.badges.follow((sq) => this.stage.squareOnScreen(sq));
    };
    requestAnimationFrame(frame);
    // A minimized window has no frames, but the clock must keep counting.
    setInterval(() => this.session?.match.poll(), 500);
  }

  private loadConfig(): MatchConfig {
    const base: MatchConfig = { mode: 'computer', level: 1, side: 0, time: null, rated: true };
    try {
      const c = JSON.parse(localStorage.getItem(KEYS.config) ?? '{}') as Partial<MatchConfig>;
      if (c.level !== undefined && LEVELS[c.level]) base.level = c.level;
      if (c.side === 0 || c.side === 1 || c.side === 'random') base.side = c.side;
      if (typeof c.rated === 'boolean') base.rated = c.rated;
      if (c.time && c.time.baseMs > 0 && c.time.incrementMs >= 0) base.time = { baseMs: c.time.baseMs, incrementMs: c.time.incrementMs };
    } catch { /* keeps the default */ }
    return base;
  }

  // ─── Screens ───────────────────────────────────────────────────────────

  private retire(el: HTMLElement | null) {
    if (!el) return;
    el.classList.add('leave');
    el.inert = true;
    setTimeout(() => el.remove(), 230);
  }

  show(el: HTMLElement, focus = true) {
    this.retire(this.screen);
    while (this.sheets.length) this.retire(this.sheets.pop()!.el);
    this.screen = el;
    this.root.append(el);
    if (focus) (el.querySelector<HTMLElement>('[aria-checked="true"]') ?? el.querySelector<HTMLElement>('button:not(:disabled)'))?.focus({ preventScroll: true });
  }

  /** Opens a sheet on top; `close` runs when it leaves through Esc or its own button. `hushed`: something else is being heard. */
  open(make: (close: () => void) => HTMLElement, onClose: () => void = () => {}, locked = false, hushed = false) {
    const entry = { el: null as unknown as HTMLElement, make, close: () => {}, focus: document.activeElement, locked };
    entry.close = () => {
      const i = this.sheets.indexOf(entry);
      if (i < 0) return;
      for (const s of this.sheets.splice(i)) this.retire(s.el);
      if (!hushed) this.audio.play('close');
      this.cover();
      (entry.focus as HTMLElement | null)?.focus?.({ preventScroll: true });
      onClose();
    };
    entry.el = make(entry.close);
    this.sheets.push(entry);
    if (!hushed) this.audio.play('open');
    this.cover();
    this.root.append(entry.el);
    entry.el.querySelector<HTMLElement>('button, input')?.focus({ preventScroll: true });
    return entry.close;
  }

  /** In the menu, the screen behind disappears while a sheet is open; during a game the board stays in sight. */
  private cover() {
    this.screen?.classList.toggle('covered', !this.session && this.sheets.length > 0);
    this.sheets.forEach((s, i) => s.el.classList.toggle('covered', i < this.sheets.length - 1));
  }

  menu() {
    this.endSession();
    void this.stage.showMenu([this.skin, DEFAULT_SKIN]);
    this.layout();
    this.menuPanel();
  }

  menuPanel() {
    this.room?.close();
    this.show(this.menuView());
  }

  private menuView() {
    return menuScreen(this.profile, {
      computer: () => this.show(computerScreen(this.config, this.profile, () => this.begin('computer'), () => this.menuPanel())),
      two: () => this.twoPlayers(),
      profile: () => this.openProfile(),
      collection: () => this.openCollection(),
      manual: () => this.openManual(),
      settings: () => this.openSettings(),
      quit: shell ? () => shell.quit() : null,
    }, this.collection.boxes, this.updates.notice());
  }

  twoPlayers() {
    const { room } = this;
    const local = (back: () => void) => this.show(localScreen(this.config, this.settings, () => this.saveSettings(), () => this.begin('local'), back));
    // Outside the app there is no network to choose.
    if (!room) return local(() => this.menuPanel());
    room.close();
    this.show(twoPlayersScreen({ local: () => local(() => this.twoPlayers()), network: () => room.enter(), back: () => this.menuPanel() }));
  }

  private openProfile() {
    this.open((close) => profileSheet(this.profile, () => this.open((no) => confirmSheet(t('profile.resetTitle'), t('profile.resetText'), t('profile.resetYes'), () => {
      this.profile = newProfile();
      this.saveProfile();
      this.menuPanel();
    }, no)), close));
  }

  // ─── Collection ────────────────────────────────────────────────────────

  get skin() { return this.collection.worn; }
  private saveCollection() { localStorage.setItem(KEYS.collection, JSON.stringify(this.collection)); }
  private wear(id: SkinId) { this.collection = { ...this.collection, worn: id }; this.saveCollection(); }

  private openCollection() {
    const room: Wardrobe = new Wardrobe(this.collection, {
      tryOn: (id) => void this.stage.tryOn(id),
      wear: (id) => this.wear(id),
      open: () => void this.openBox(room),
      back: () => this.menu(),
    });
    void this.stage.showCollection(this.skin);
    this.show(room.el);
  }

  private async openBox(room: Wardrobe) {
    const opened = openBox(this.collection);
    if (!opened) return;
    const { skin } = opened;
    // Saved before the show: closing the game halfway does not lose the prize.
    this.collection = opened.collection;
    this.saveCollection();
    room.el.inert = true;
    room.el.classList.add('away');
    await this.stage.unbox(skin, new Promise<void>((leave) => { this.leavePrize = leave; }), () => {
      this.open((close) => prizeSheet(skin, () => { this.wear(skin); close(); }, close), () => {
        room.update(this.collection, skin);
        this.leavePrize();
      }, false, true);
    });
    room.el.inert = false;
    room.el.classList.remove('away');
    room.el.querySelector<HTMLElement>('[aria-checked="true"]')?.focus({ preventScroll: true });
  }

  openManual() { this.open((close) => manualSheet(this.settings.grades, close)); }

  openSettings() {
    this.open((close) => settingsSheet(this.settings, { on: this.fullscreen, set: (v) => this.setFullscreen(v) }, (sample) => {
      this.saveSettings();
      if (sample) this.audio.play(sample);
    }, (l) => this.speak(l), this.updates.panel(), close));
  }

  /** Switches language at once: rebuilds what is on screen without closing anything or touching the game. */
  private speak(l: Language) {
    setLanguage(l);
    const controls = (el: HTMLElement | null) => [...(el?.querySelectorAll<HTMLElement>('button, input') ?? [])];
    const layers = () => [this.screen, ...this.sheets.map((x) => x.el)];
    // The elements are new after the switch; focus returns to the ones in the same place.
    const before = layers().map(controls);
    const returns = this.sheets.map((x, i) => before[i].indexOf(x.focus as HTMLElement));
    const top = before.length - 1, focused = before[top].indexOf(document.activeElement as HTMLElement), scrolled = this.sheets[top - 1]?.el.firstElementChild?.scrollTop ?? 0;
    if (this.session) {
      this.session.hud.relabel();
      this.room?.notice();
      this.badges.show([]);
      this.showGrades();
    } else {
      const el = this.menuView();
      this.screen!.replaceWith(el);
      this.screen = el;
    }
    for (const x of this.sheets) {
      const el = x.make(x.close);
      el.classList.add('still');
      x.el.replaceWith(el);
      x.el = el;
    }
    this.cover();
    const after = layers().map(controls);
    this.sheets.forEach((x, i) => { x.focus = after[i][returns[i]] ?? null; });
    if (this.sheets.length) this.sheets[top - 1].el.firstElementChild!.scrollTop = scrolled;
    after[top][focused]?.focus({ preventScroll: true });
  }

  private setFullscreen(v: boolean) {
    this.fullscreen = v;
    if (shell) shell.setFullscreen(v);
    else if (v) void document.documentElement.requestFullscreen().catch(() => {});
    else if (document.fullscreenElement) void document.exitFullscreen();
  }

  // ─── Game ──────────────────────────────────────────────────────────────

  saveConfig() { localStorage.setItem(KEYS.config, JSON.stringify(this.config)); }

  private begin(mode: 'computer' | 'local') {
    this.config.mode = mode;
    this.saveConfig();
    const config = { ...this.config, rated: mode === 'computer' && this.config.rated };
    const human: Color | null = mode === 'local' ? null : config.side === 'random' ? (Math.random() < 0.5 ? 0 : 1) : config.side;

    const s = this.blank(config, human);
    const level = LEVELS[config.level], { rating } = this.profile;
    // The AI's answer waits for the previous scene to settle and for the move's judgement to finish.
    const pace = () => Promise.all([s.settled, s.verdict, wait(450 + Math.random() * 350)]);
    const source = (c: Color): MoveSource => (human === null || human === c ? new HumanSource() : new ComputerSource(config.level, pace));
    const seat = (c: Color): Seat => (human === null ? { name: t(c === WHITE ? 'common.white' : 'common.black'), note: '' }
      : c === human ? { name: t('common.you'), note: config.rated ? t('common.eloValue', { value: rating }) : t('hud.unrated') } : { name: t(`levels.${level.key}.name`), note: t('common.eloValue', { value: level.elo }) });
    this.launch(s, [source(0), source(1)], () => [seat(0), seat(1)], config.rated ? () => t('hud.noUndoRated') : null,
      // Two people at one computer share its collection; the computer plays with the original pieces.
      [human === 1 ? DEFAULT_SKIN : this.skin, human === 0 ? DEFAULT_SKIN : this.skin]);
  }

  /** Starts a game against someone at another computer. */
  deal({ color, time, opponent, skin }: { color: Color; time: TimeControl | null; opponent: string; skin: SkinId }) {
    const s = this.blank({ ...this.config, mode: 'lan', time, rated: false }, color);
    const me = new HumanSource(), remote = new RemoteSource();
    const seats = (): [Seat, Seat] => {
      const you: Seat = { name: t('common.you'), note: '' }, them: Seat = { name: opponent, note: t('hud.network') };
      return color ? [them, you] : [you, them];
    };
    this.launch(s, color ? [remote, me] : [me, remote], seats, () => t('hud.noUndoNetwork'), color ? [skin, this.skin] : [this.skin, skin]);
    return { match: s.match, remote, hud: s.hud, color };
  }

  private blank(config: MatchConfig, human: Color | null) {
    return { config, human, flipped: human === 1, lan: config.mode === 'lan', settled: Promise.resolve(), verdict: Promise.resolve(), moves: 0, viewing: null, premove: null, options: null, grades: new Map() } as unknown as Session;
  }

  private launch(s: Session, sources: [MoveSource, MoveSource], seats: () => [Seat, Seat], undoNote: (() => string) | null, wear: Wear) {
    this.endSession();
    s.match = new Match(sources, s.config.time, {
      move: (r) => this.onMove(s, r), undo: () => this.onUndo(s), end: (o) => void this.onEnd(s, o),
    });
    s.hud = new Hud(s.match, seats, s.human ?? WHITE, {
      undo: () => this.undo(), flip: () => this.flip(), pause: () => this.pause(), view: (ply, replay) => this.view(s, ply, replay),
    }, undoNote, () => this.audio.play('tick'), s.lan ? 'menu' : 'pause');
    if (s.human !== null) (sources[s.human] as HumanSource).ahead = () => this.takePremove(s);
    this.session = s;
    this.show(s.hud.el, false);
    this.layout();
    const ready = this.stage.startGame(s.match.game.position.board, s.match.turn, s.flipped, {
      canGrab: (sq) => this.canGrab(s, sq),
      targets: (sq) => this.targets(s, sq),
      attempt: (from, to, dropped) => this.attempt(s, from, to, dropped),
      withdraw: () => this.withdraw(s),
      rival: (sq) => { const p = s.match.game.position.board[sq]; return p ? colorOf(p) !== (s.human ?? WHITE) : null; },
      canSketch: () => this.session === s && !s.match.outcome && s.viewing === null,
    }, wear);
    s.settled = ready;
    void ready.then(() => { if (this.session === s) s.match.start(); });
  }

  private endSession() {
    this.closePromotion();
    this.session?.match.dispose();
    this.judge.cancel();
    this.grader.cancel();
    this.session = null;
    this.badges.show([]);
    this.audio.tension = 0;
  }

  private active(s: Session) { return this.session === s && !s.match.outcome && !s.match.isPaused; }

  private canGrab(s: Session, sq: Square) {
    const p = s.match.game.position.board[sq];
    if (!this.active(s) || p === 0 || s.viewing !== null) return false;
    if (this.awaiting(s)) return this.settings.premove && colorOf(p) === s.human;
    const source = s.match.sourceOf(s.match.turn);
    return source instanceof HumanSource && source.waiting && colorOf(p) === s.match.turn;
  }

  /** It is the opponent's turn: whatever the person plays now is a premove. */
  private awaiting(s: Session) { return s.human !== null && s.match.turn !== s.human; }

  private targets(s: Session, sq: Square): Target[] {
    if (!this.canGrab(s, sq)) return [];
    if (this.awaiting(s)) {
      if (s.options?.at !== s.moves) s.options = { at: s.moves, from: premoves(s.match.game.position) };
      return s.options.from.get(sq) ?? [];
    }
    const unique = new Map(s.match.game.legalFrom(sq).map((m) => [moveTo(m), { to: moveTo(m), capture: !!(moveFlags(m) & FLAG_CAPTURE) }]));
    return [...unique.values()];
  }

  private dropped = false;
  private promoting: Square = 0;
  private boardArea = { x: 0, width: 0 };

  private attempt(s: Session, from: Square, to: Square, dropped: boolean) {
    const { game } = s.match, color = s.human ?? s.match.turn;
    const submit = (promo: PieceType | 0) => {
      if (!this.active(s)) return;
      // The turn is checked now: the opponent may have moved while the promotion was being chosen.
      if (this.awaiting(s)) {
        this.stage.settle(from);
        return this.plan(s, { from, to, promo });
      }
      const move = game.find(from, to, promo);
      if (move === undefined) return this.stage.settle(from);
      this.dropped = dropped;
      s.premove = null;
      this.stage.showPlan(null);
      (s.match.sourceOf(color) as HumanSource).submit(move);
    };
    const promotes = typeOf(game.position.board[from]) === PAWN && (rankOf(to) === 0 || rankOf(to) === 7);
    if (!promotes) return submit(0);
    this.closePromotion();
    this.promotion = promotionPicker(color, this.stage.squareOnScreen(to), this.boardArea, (t) => { this.closePromotion(); submit(t); }, () => this.closePromotion());
    this.promoting = from;
    this.stage.choosing = true;
    this.root.append(this.promotion);
    // The click that opened the choice will still move the focus; wait for it to finish.
    requestAnimationFrame(() => this.promotion?.querySelector('button')!.focus({ preventScroll: true }));
  }

  // ─── Premove ───────────────────────────────────────────────────────────

  private plan(s: Session, p: NonNullable<Session['premove']>) {
    s.premove = p;
    this.showPlan(s);
  }

  private showPlan(s: Session) {
    const { board } = s.match.game.position, p = s.viewing === null ? s.premove : null;
    this.stage.showPlan(p && { from: p.from, to: p.to, ghost: board[p.to] ? 0 : p.promo ? makePiece(s.human!, p.promo) : board[p.from] });
  }

  private withdraw(s: Session) {
    // A click on the board is the quickest way back from an earlier move.
    if (s.viewing !== null) { this.view(s, s.match.game.records.length); return true; }
    if (!s.premove) return false;
    s.premove = null;
    this.stage.showPlan(null);
    return true;
  }

  private early = false;

  /** The turn arrived: returns the move set up, if what the opponent did still allows it. */
  private takePremove(s: Session) {
    const p = s.premove;
    if (!p) return undefined;
    s.premove = null;
    const { game } = s.match, move = game.find(p.from, p.to, p.promo);
    if (move !== undefined) { this.early = true; return move; }
    this.stage.showPlan(null);
    const piece = game.position.board[p.from], at = s.moves;
    if (piece && colorOf(piece) === s.human) void s.settled.then(() => { if (this.session === s && s.moves === at) this.stage.refuse(p.from); });
    return undefined;
  }

  release() { this.closePromotion(); this.stage.input.cancel(); }

  /** Whatever closed the choice, the pawn does not stay in the air. If it was promoted, the move takes it from there. */
  private closePromotion() {
    if (!this.promotion) return;
    this.promotion.remove();
    this.promotion = null;
    this.stage.choosing = false;
    this.stage.settle(this.promoting);
  }

  private onMove(s: Session, r: MoveRecord) {
    const { match, hud } = s;
    const ordinal = ++s.moves;
    if (s.viewing !== null) this.goLive(s, match.game.records.length - 1);
    const done = this.stage.playMove(r, this.dropped, this.early);
    this.dropped = this.early = false;
    // Only after the turn has truly passed is it known whether the piece in hand can still move.
    setTimeout(() => { if (this.session === s) this.stage.input.refresh(); });
    s.settled = done;
    if (s.lan) this.room!.moved(r);
    hud.refresh();
    this.audio.tension = this.tensionOf(s, r);
    // Not over the network: pointing out a brilliant move would be computer help.
    if (s.config.mode === 'computer' && this.settings.brilliant && !match.outcome) {
      const fen = this.before(s);
      s.verdict = this.judge.brilliant(fen, [], r.move).then(async (yes) => {
        if (!yes) return;
        await done;
        // If the game has already moved on or back, the moment has passed.
        if (this.session !== s || s.moves !== ordinal || match.game.last !== r) return;
        hud.star(r);
        if (s.viewing !== null) return;
        await Promise.all([this.stage.brilliant(r.to), wait(900)]);
      });
    }
    this.review(s, r, done);
    if (s.human === null && this.settings.autoFlip && !match.game.outcome()) {
      void done.then(() => wait(380)).then(() => { if (this.session === s && s.moves === ordinal) this.flip(match.turn === 1); });
    }
  }

  // ─── Move ratings ──────────────────────────────────────────────────────

  /** Not over the network: it would be computer help in the middle of a game. */
  private get grading() { return this.settings.grades && !!this.session && !this.session.lan; }

  private review(s: Session, r: MoveRecord, done: Promise<unknown>) {
    this.showGrades();
    if (!this.grading) return;
    const verdict = r.mate ? Promise.resolve<Grade>('best') : this.grader.grade(this.before(s), s.match.pastBeforeLast, r.move);
    void verdict.then(async (g) => {
      await done;
      if (!g || this.session !== s || !s.match.game.records.includes(r)) return;
      s.grades.set(r, g);
      this.showGrades();
    });
  }

  /** Badges on each side's last move; the color of the squares belongs to the last one. */
  private showGrades() {
    const s = this.session;
    if (!s) return;
    s.hud.setGrades(this.grading ? s.grades : new Map());
    const { board } = this.shown(s);
    const [last, previous] = s.match.game.records.slice(0, s.viewing ?? undefined).slice(-2).reverse();
    const own = this.grading && last ? s.grades.get(last) : undefined;
    const old = this.grading && previous ? s.grades.get(previous) : undefined;
    const list = own ? [{ sq: last.to, grade: own }] : [];
    if (old && board[previous.to] && last.to !== previous.to) list.push({ sq: previous.to, grade: old });
    const over = !!s.match.outcome && s.viewing === null;
    this.badges.show(over ? [] : list);
    this.stage.tint(own && !over ? [last.from, last.to] : [], own ? GRADES[own].color : null);
  }

  /** Position right before the last move. */
  private before(s: Session) {
    const { position } = s.match.game;
    const last = s.match.game.last!.move;
    position.unmake();
    const fen = position.toFen();
    position.make(last);
    return fen;
  }

  /** How tight the score should get: checks, material at stake and short time. */
  private tensionOf(s: Session, r: MoveRecord) {
    const recent = s.match.game.records.slice(-6);
    const heat = recent.filter((m) => m.captured).length * 0.14 + recent.filter((m) => m.check).length * 0.2 + (r.check ? 0.2 : 0);
    const clock = s.match.clock;
    const rush = clock && Math.min(clock.remaining(0), clock.remaining(1)) < 45000 ? 0.4 : 0;
    return Math.min(1, heat + rush + Math.min(0.25, s.match.game.records.length / 200));
  }

  // ─── Looking back ──────────────────────────────────────────────────────

  /** What the board shows after `plies` moves. */
  private moment(s: Session, plies: number) {
    const { game, outcome } = s.match, l = game.records[plies - 1];
    const { board, turn } = game.at(plies);
    return { board, turn: outcome && plies === game.records.length ? null : turn, marks: l ? [l.from, l.to] : [] };
  }
  private shown(s: Session) { return this.moment(s, s.viewing ?? s.match.game.records.length); }

  /** Shows the game after `plies` moves; with `replay`, plays the last of them again. The clock does not stop. */
  private view(s: Session, plies: number, replay = false) {
    const { records } = s.match.game, n = Math.min(records.length, Math.max(0, plies)), live = n === records.length;
    if (this.session !== s || !records.length || (live && s.viewing === null && !replay) || (n === s.viewing && !replay)) return;
    // The final scene is still running; the result comes in right after it.
    if (s.match.outcome && !s.showResult) return;
    this.release();
    this.stage.erase();
    s.viewing = live ? null : n;
    if (replay && n) void this.stage.review(s.match.game.at(n - 1).board, records[n - 1]);
    else this.present(s);
    this.showPlan(s);
    s.hud.review(s.viewing);
    this.showGrades();
  }

  private present(s: Session) {
    const { board, turn, marks } = this.shown(s);
    return this.stage.showPosition(board, turn, marks, s.flipped);
  }

  /** The game moved on while the person was looking back: the board returns to it. */
  private goLive(s: Session, plies: number) {
    s.viewing = null;
    const { board, turn, marks } = this.moment(s, plies);
    void this.stage.showPosition(board, turn, marks);
    this.showPlan(s);
    s.hud.review(null);
  }

  private onUndo(s: Session) {
    s.moves++;
    s.premove = null;
    s.viewing = null;
    this.stage.erase();
    this.closePromotion();
    this.judge.cancel();
    for (const r of s.grades.keys()) if (!s.match.game.records.includes(r)) s.grades.delete(r);
    this.showGrades();
    s.verdict = Promise.resolve();
    s.settled = this.present(s);
    s.hud.review(null);
  }

  private undo() { const s = this.session; if (s && !s.config.rated && !s.lan && this.active(s)) s.match.undo(); }

  private flip(to?: boolean) {
    const s = this.session;
    if (!s || (to !== undefined && to === s.flipped)) return;
    s.flipped = to ?? !s.flipped;
    this.closePromotion();
    if (s.match.outcome) return;
    s.hud.setBottom(s.flipped ? 1 : WHITE);
    void this.present(s);
  }

  private pause() {
    const s = this.session;
    if (s?.match.outcome) return s.showResult?.();
    if (!s || !this.active(s)) return;
    this.release();
    if (s.lan) return this.room!.menu();
    s.match.pause();
    const { rated } = s.config, local = s.human === null;
    this.open((resume) => {
      const ask = (title: string, text: string, yes: string, go: () => void) => this.open((no) => confirmSheet(title, text, yes, go, no));
      const counts = rated && s.match.game.records.length >= 2;
      return pauseSheet({
        rated, local, resume,
        manual: () => this.openManual(),
        settings: () => this.openSettings(),
        restart: () => this.begin(local ? 'local' : 'computer'),
        draw: () => { resume(); s.match.agreeDraw(); },
        resign: () => ask(t('pause.resignTitle'), t(local ? (s.match.turn === WHITE ? 'pause.resignBlack' : 'pause.resignWhite') : rated ? 'pause.resignRated' : 'pause.resignUnrated'), t('common.resign'),
          () => { resume(); s.match.resign(s.human ?? s.match.turn); }),
        leave: () => (counts
          ? ask(t('pause.leaveTitle'), t('pause.leaveText'), t('pause.leave'), () => { this.record(s, { winner: s.human === 0 ? 1 : 0, reason: 'resign' }); this.menu(); })
          : this.menu()),
      });
    }, () => { if (this.session === s) s.match.resume(); });
  }

  private record(s: Session, o: Outcome): RatedGame | null {
    if (!s.config.rated || s.human === null) return null;
    const level = LEVELS[s.config.level];
    this.profile = rate(this.profile, {
      date: new Date().toISOString(), opponent: level.key, opponentElo: level.elo, color: s.human,
      score: o.winner === null ? 0.5 : o.winner === s.human ? 1 : 0, reason: o.reason,
    });
    this.saveProfile();
    return this.profile.games[this.profile.games.length - 1];
  }

  /** Points for a finished game; returns the sentence for the result screen. */
  private reward(s: Session, o: Outcome): (() => string) | null {
    if (s.human === null || (s.match.game.records.length < MIN_PLIES && o.reason !== 'checkmate')) return null;
    const { collection, points, boxes } = earn(this.collection, o.winner === null ? 'draw' : o.winner === s.human ? 'win' : 'loss');
    if (!points) return null;
    this.collection = collection;
    this.saveCollection();
    return () => (boxes ? t('collection.rewardBox') : t('collection.reward', { points, total: collection.points, price: BOX_PRICE }));
  }

  private async onEnd(s: Session, o: Outcome) {
    s.premove = null;
    if (s.viewing !== null) this.goLive(s, s.match.game.records.length);
    this.closePromotion();
    this.judge.cancel();
    this.audio.tension = 0;
    const rated = this.record(s, o), reward = this.reward(s, o);
    s.hud.finish();
    this.showGrades();
    if (s.lan) {
      this.room!.ended(o);
      this.sheets[0]?.close();
    }
    await this.stage.finale(o, o.reason === 'checkmate' ? s.match.game.last : undefined);
    if (this.session !== s) return;
    s.showResult = () => {
      const final = s.match.outcome!;
      this.open((close) => resultScreen({
        ...final, human: s.human, rated, reward: reward?.(), menu: () => this.menu(), peek: close,
        ...(s.lan ? { text: this.room!.resultText(final), rematch: this.room!.rematch, again: () => this.room!.askRematch() }
          : { again: () => this.begin(s.human === null ? 'local' : 'computer') }),
      }), undefined, false, true);
    };
    s.showResult();
  }

  /** Updates the rematch button of whichever result is open. */
  refreshRematch() {
    const el = this.sheets.find((x) => x.el.classList.contains('result'))?.el;
    if (!el || !this.session?.lan) return;
    const { note, enabled } = this.room!.rematch;
    el.querySelector('.rematch-note')!.textContent = note;
    el.querySelector<HTMLButtonElement>('.again')!.disabled = !enabled;
  }

  // ─── System ────────────────────────────────────────────────────────────

  private saveSettings() { localStorage.setItem(KEYS.settings, JSON.stringify(this.settings)); this.applySettings(); }
  private saveProfile() { localStorage.setItem(KEYS.profile, JSON.stringify(this.profile)); }

  private applySettings() {
    const s = this.settings;
    if (!s.premove && this.session?.premove) { this.session.premove = null; this.stage.showPlan(null); }
    this.showGrades();
    this.audio.configure(s);
    this.stage.configure({
      intensity: { full: 1, soft: 0.5, minimal: 0 }[s.effects], cameraMotion: s.cameraMotion, shake: s.shake,
      quality: s.quality, coordinates: s.coordinates, hints: s.hints,
    });
  }

  /** Board and panel form a single block, centered at any screen ratio. */
  private layout() {
    const { clientWidth: w, clientHeight: h } = this.root;
    if (!this.session) return this.stage.setBoardArea({ x: 0, y: 0, width: w, height: h }, true);
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
    const pad = Math.max(14, h * 0.028), gap = rem * 2.2, panel = Math.min(rem * 21, w * 0.32);
    const side = Math.min(h - pad * 2, w - panel - gap - pad * 2);
    const x = (w - side - gap - panel) / 2, y = (h - side) / 2;
    this.boardArea = { x, width: side };
    this.stage.setBoardArea({ x, y, width: side, height: side });
    this.session.hud.layout({ x: x + side + gap, y, width: panel, height: side });
    this.closePromotion();
  }

  private listen() {
    const button = (e: Event) => (e.target as Element).closest?.<HTMLElement>('button:not(:disabled)');
    this.root.addEventListener('click', (e) => { const s = button(e)?.dataset.sound; if (s) this.audio.play(s as 'click'); }, true);
    window.addEventListener('keydown', (e) => {
      const key = e.key.toLowerCase();
      if (key === 'f11') { e.preventDefault(); this.setFullscreen(!this.fullscreen); return; }
      if (key === 'escape') {
        if (this.promotion) this.promotion.click();
        else if (this.sheets.length) {
          const top = this.sheets[this.sheets.length - 1];
          if (!top.locked) { this.audio.play('back'); top.close(); }
        }
        else if (this.session && this.session.viewing !== null) this.view(this.session, Infinity);
        else if (this.session) this.pause();
        // One step back, like the screen's own button.
        else this.screen?.querySelector<HTMLElement>('[data-sound="back"]')?.click();
        return;
      }
      if (this.sheets.length || this.promotion || !this.session) return;
      const s = this.session, now = s.viewing ?? s.match.game.records.length;
      const steps: Record<string, number> = { arrowleft: now - 1, arrowright: now + 1, home: 0, end: Infinity };
      if (key in steps) { e.preventDefault(); return this.view(s, steps[key], key === 'arrowright' && s.viewing !== null); }
      if (e.repeat) return;
      if (key === 'u' || (key === 'z' && e.ctrlKey)) this.undo();
      else if (key === 'f') this.flip();
    });
    // Keyboard focus does not escape behind an open sheet.
    window.addEventListener('focusin', (e) => {
      const top = this.sheets[this.sheets.length - 1]?.el;
      if (top && !top.contains(e.target as Node)) top.querySelector<HTMLElement>('button, input')?.focus({ preventScroll: true });
    });
  }
}
