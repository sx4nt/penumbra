import type { Grade } from '../ai/grade';
import { t } from '../i18n';
import { badge } from './badges';
import { capturedBy, type MoveRecord } from '../core/game';
import { PAWN, WHITE, other, typeOf, type Color, type PieceType } from '../core/types';
import { formatClock } from '../match/clock';
import type { Match } from '../match/match';
import { pieceSvg } from '../stage/silhouettes';
import { h, icon } from './dom';

const WORTH = [0, 1, 3, 3, 5, 9, 0];
const LETTER: Record<string, PieceType> = { N: 2, B: 3, R: 4, Q: 5, K: 6 };
const LOW_TIME = 20000;

/** Notation with the piece's figure instead of its letter, which changes from language to language. */
const figurine = (san: string) => san.replace(/[NBRQK]/g, (c) => pieceSvg(LETTER[c]));

export interface Seat { name: string; note: string }

export class Hud {
  readonly el: HTMLElement;
  private readonly plates: Record<Color, { root: HTMLElement; name: HTMLElement; clock: HTMLElement | null; loot: HTMLElement; note: HTMLElement }>;
  private readonly list = h('ol');
  private readonly scroller: HTMLElement;
  private readonly undoButton: HTMLButtonElement;
  private readonly stars = new Set<MoveRecord>();
  private lastSecond = -1;
  private readonly flipButton: HTMLButtonElement;
  private readonly menuButton: HTMLButtonElement;
  private readonly note = h('div', { class: 'notice', role: 'status' });
  private readonly past = h('div', { class: 'notice past', role: 'status' });

  constructor(
    private readonly match: Match, private readonly seats: () => [Seat, Seat], bottom: Color,
    private readonly actions: { undo(): void; flip(): void; pause(): void; view(ply: number, replay?: boolean): void }, private readonly undoNote: (() => string) | null, private readonly onTick: () => void, private readonly menuLabel: 'pause' | 'menu' = 'pause',
  ) {
    const plate = (c: Color) => {
      const clock = match.clock ? h('div', { class: 'clock', role: 'timer' }) : null;
      const loot = h('div', { class: `loot ${c === WHITE ? 'black' : 'white'}` });
      const note = h('small'), name = h('h3');
      const root = h('section', { class: 'plate' }, h('div', { class: 'who' }, name, note), clock, loot);
      return { root, name, clock, loot, note };
    };
    this.plates = { 0: plate(0), 1: plate(1) };
    this.scroller = h('div', { class: 'moves' }, this.list);
    const tool = (onclick: () => void) => h('button', { type: 'button', class: 'tool', onclick, 'data-sound': 'click' });
    this.undoButton = tool(actions.undo);
    this.flipButton = tool(actions.flip);
    this.menuButton = tool(actions.pause);
    this.el = h('div', { class: 'screen through' }, h('aside', { class: 'hud' },
      this.plates[1].root, this.scroller, this.past, this.note, this.plates[0].root,
      h('div', { class: 'tools' }, this.undoButton, this.flipButton, this.menuButton)));
    this.setBottom(bottom);
    this.undoAllowed = undoNote === null;
    this.relabel();
  }

  /** Writes everything that depends on the language; runs again when it changes mid-game. */
  relabel() {
    const seats = this.seats();
    for (const c of [0, 1] as Color[]) {
      const p = this.plates[c];
      p.root.setAttribute('aria-label', seats[c].name);
      p.name.textContent = seats[c].name;
      p.note.textContent = seats[c].note;
    }
    this.scroller.setAttribute('aria-label', t('hud.history'));
    const tool = (b: HTMLElement, svg: string, label: string, key: string) => {
      b.title = t('hud.tool', { label, key });
      b.innerHTML = `${svg}<span>${label}</span>`;
    };
    tool(this.undoButton, icon.undo, t('hud.undo'), 'U');
    if (this.undoNote) this.undoButton.title = this.undoNote();
    tool(this.flipButton, icon.flip, t('hud.flip'), 'F');
    if (this.finished) tool(this.menuButton, '', t('common.result'), 'Esc');
    else tool(this.menuButton, this.menuLabel === 'pause' ? icon.pause : icon.menu, t(`common.${this.menuLabel}`), 'Esc');
    this.review(this.viewing);
  }
  private finished = false;

  /** The plate of whoever is at the bottom of the board is also at the bottom of the panel. */
  setBottom(c: Color) {
    this.plates[c].root.style.order = '2';
    this.plates[other(c)].root.style.order = '0';
  }

  private viewing: number | null = null;

  /** Says which moment of the game is on the board; `null` is the game itself. */
  review(ply: number | null) {
    this.viewing = ply;
    const r = ply ? this.match.game.records[ply - 1] : undefined;
    this.past.replaceChildren(...(ply === null ? [] : [
      r ? h('p', {}, t('hud.reviewing'), h('span', { class: 'ply', 'aria-label': r.san, html: `${Math.ceil(ply / 2)}${r.color ? '…' : '.'} ${figurine(r.san)}` })) : h('p', {}, t('hud.reviewingStart')),
      h('button', { type: 'button', class: 'tool', onclick: () => this.actions.view(this.match.game.records.length), 'data-sound': 'click' }, t('hud.backToGame')),
    ]));
    this.refresh();
  }

  /** Message inside the panel, with buttons when it asks for an answer; empty makes it disappear. */
  notice(text: string, actions: { label: string; go: () => void }[] = []) {
    this.note.replaceChildren(...(text ? [h('p', {}, text), ...actions.map((a) => h('button', { type: 'button', class: 'tool', onclick: a.go, 'data-sound': 'click' }, a.label))] : []));
  }

  /** Rating per move; empty when the indicator is off. */
  setGrades(g: ReadonlyMap<MoveRecord, Grade>) {
    if (g.size === this.shown && g.size === 0) return;
    this.shown = g.size;
    this.grades = g;
    this.refresh();
  }
  private shown = 0;
  private newest: MoveRecord | undefined;
  private grades: ReadonlyMap<MoveRecord, Grade> = new Map();

  star(r: MoveRecord) { this.stars.add(r); this.refresh(); }
  private undoAllowed = true;

  /** Redraws what only changes with each move. */
  refresh(undoAllowed = this.undoAllowed) {
    this.undoAllowed = undoAllowed;
    const { records } = this.match.game;
    this.undoButton.disabled = !undoAllowed || !this.match.canUndo;
    const focused = [...this.list.querySelectorAll('button')].indexOf(document.activeElement as HTMLButtonElement);
    this.list.replaceChildren();
    const latest = records[records.length - 1], fresh = latest !== this.newest;
    this.newest = latest;
    const current = this.viewing ?? records.length;
    if (!records.length) this.list.append(h('p', { class: 'empty', style: 'grid-column:1/4' }, t('hud.empty')));
    for (let i = 0; i < records.length; i += 2) {
      const ply = (r?: MoveRecord) => h('div', { class: 'cell' }, r ? h('button', {
        type: 'button', tabindex: r.ply === current ? 0 : -1, 'aria-current': r.ply === current, onclick: () => this.actions.view(r.ply, true),
        class: `ply${r.ply === current ? (fresh && this.viewing === null ? ' last fresh' : ' last') : ''}${this.stars.has(r) && !this.grades.has(r) ? ' star' : ''}`, 'aria-label': this.grades.has(r) ? t('hud.graded', { move: r.san, grade: t(`grades.${this.grades.get(r)!}.name`) }) : r.san, html: figurine(r.san),
      }) : null, r && this.grades.has(r) ? badge(this.grades.get(r)!) : null);
      this.list.append(h('li', {}, h('span', { class: 'n' }, String(i / 2 + 1)), ply(records[i]), ply(records[i + 1])));
    }
    const buttons = this.list.querySelectorAll('button');
    if (this.viewing === null) this.scroller.scrollTop = this.scroller.scrollHeight;
    else (buttons[this.viewing - 1] ?? this.list).scrollIntoView({ block: 'nearest' });
    if (focused >= 0) (buttons[current - 1] ?? buttons[0])?.focus({ preventScroll: true });

    const loot = [capturedBy(records, 0), capturedBy(records, 1)];
    const promoted = (c: Color) => records.filter((r) => r.color === c && r.promotion).reduce((n, r) => n + WORTH[r.promotion] - 1, 0);
    const total = (c: Color) => loot[c].reduce((n, p) => n + WORTH[typeOf(p)], 0) + promoted(c);
    for (const c of [0, 1] as Color[]) {
      const lead = total(c) - total(other(c));
      const sorted = [...loot[c]].sort((a, b) => WORTH[typeOf(b)] - WORTH[typeOf(a)] || typeOf(b) - typeOf(a));
      this.plates[c].loot.innerHTML = sorted.map((p) => pieceSvg(typeOf(p) || PAWN)).join('') + (lead > 0 ? `<span>+${lead}</span>` : '');
    }
    this.frame();
  }

  /** Game over: the pause button now brings the result back. */
  finish() {
    this.finished = true;
    this.flipButton.disabled = true;
    this.relabel();
  }

  /** Called every frame: turn and clocks. */
  frame() {
    const { match } = this;
    for (const c of [0, 1] as Color[]) {
      const p = this.plates[c], on = !match.outcome && match.turn === c;
      p.root.classList.toggle('on', on);
      if (!p.clock || !match.clock) continue;
      const ms = match.clock.remaining(c), text = formatClock(ms);
      if (p.clock.textContent !== text) p.clock.textContent = text;
      p.clock.classList.toggle('low', ms < LOW_TIME);
      if (on && ms < 10000 && ms > 0 && !match.isPaused) {
        const s = Math.floor(ms / 1000);
        if (s !== this.lastSecond) { this.lastSecond = s; this.onTick(); }
      }
    }
  }

  layout(r: { x: number; y: number; width: number; height: number }) {
    for (const [k, v] of [['--px', r.x], ['--py', r.y], ['--pw', r.width], ['--ph', r.height]] as const) this.el.style.setProperty(k, `${v}px`);
  }
}
