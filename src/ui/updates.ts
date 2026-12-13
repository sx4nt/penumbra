import { language, t } from '../i18n';
import { h } from './dom';
import { act, veil } from './screens';

export interface UpdateState {
  phase: 'unavailable' | 'idle' | 'checking' | 'current' | 'available' | 'downloading' | 'ready' | 'installing' | 'error';
  installed: string;
  version?: string;
  notes?: string;
  done?: number; total?: number; percent?: number;
  error?: 'offline' | 'integrity' | 'server' | 'install' | 'other';
}

/** What the Windows side offers; absent in a browser. */
export interface UpdateLink {
  state(): Promise<UpdateState>;
  check(): void;
  download(): void;
  install(): void;
  on(fn: (s: UpdateState) => void): void;
}

const SEEN = 'penumbra.version', NEWS = 'penumbra.news';
const SECTION = /<!--\s*([a-z]{2}-[A-Z]{2})\s*-->/;

/** Release notes hold one section per language, each opened by a comment such as `<!-- pt-BR -->`. */
export function notesIn(notes: string, lang: string): string[] {
  const parts = notes.split(SECTION);
  // split keeps the captured language between the pieces: [before, lang, text, lang, text…]
  const sections = new Map<string, string>();
  for (let i = 1; i < parts.length; i += 2) sections.set(parts[i], parts[i + 1]);
  const text = sections.get(lang) ?? sections.get('en-US') ?? parts[0];
  return text.split('\n').map((l) => l.replace(/<[^>]*>/g, '').replace(/\*\*|`/g, '').trim()).filter((l) => l && !l.startsWith('#')).map((l) => l.replace(/^[-*]\s+/, ''));
}

/** Is `a` a later version than `b`? */
export function newer(a: string, b: string) {
  const x = a.split('.').map(Number), y = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
  return false;
}

const megabytes = (n: number) => Math.round(n / 1048576).toString();

/** Everything the player sees about updates: the notice in the menu, the sheet and the line in Settings. */
export class Updates {
  private state: UpdateState = { phase: 'unavailable', installed: '' };
  private readonly live = new Set<{ el: HTMLElement; render: () => (Node | null | false)[]; shown: string }>();
  /** "Later" holds until the game is opened again. */
  private postponed = '';
  /** Set on the first run after an update, until the player closes the message. */
  private finished: { notes: string } | null = null;

  constructor(private readonly link: UpdateLink | null, private readonly game: { playing(): boolean; open(make: (close: () => void) => HTMLElement): void }) {
    link?.on((s) => this.receive(s));
    void link?.state().then((s) => { this.welcome(s.installed); this.receive(s); });
  }

  private receive(s: UpdateState) {
    this.state = s;
    if (s.phase === 'available') localStorage.setItem(NEWS, JSON.stringify({ version: s.version, notes: s.notes }));
    this.paint();
  }

  private welcome(installed: string) {
    const seen = localStorage.getItem(SEEN);
    if (seen && newer(installed, seen)) {
      let news: { version?: string; notes?: string } = {};
      try { news = Object(JSON.parse(localStorage.getItem(NEWS) ?? '{}')); } catch { /* shown without the list */ }
      this.finished = { notes: news.version === installed && typeof news.notes === 'string' ? news.notes : '' };
    }
    localStorage.setItem(SEEN, installed);
  }

  /** A block that redraws itself when the state changes. Progress only moves the bar, so buttons keep focus and hover. */
  private block(className: string, render: () => (Node | null | false)[]) {
    const item = { el: h('div', { class: className }), render, shown: '' };
    this.live.add(item);
    this.draw(item);
    return item.el;
  }

  private draw(item: { el: HTMLElement; render: () => (Node | null | false)[]; shown: string }) {
    const { phase, percent = 0, done = 0, total = 0 } = this.state;
    const shape = `${phase}|${this.state.version}|${this.postponed}|${!!this.finished}`;
    if (item.shown !== shape) {
      item.shown = shape;
      item.el.replaceChildren(...item.render().filter((n): n is Node => !!n));
    }
    item.el.querySelector<HTMLElement>('.beam')?.style.setProperty('--v', `${percent}%`);
    item.el.querySelector('.beam')?.setAttribute('aria-valuenow', String(Math.floor(percent)));
    const value = item.el.querySelector('.percent'), amount = item.el.querySelector('.amount');
    if (value) value.textContent = t('update.percent', { value: Math.floor(percent) });
    if (amount) amount.textContent = total ? t('update.amount', { done: megabytes(done), total: megabytes(total) }) : '';
  }

  private paint() {
    for (const item of this.live) if (item.el.isConnected) this.draw(item); else this.live.delete(item);
  }

  private later(close?: () => void) { this.postponed = this.state.version ?? ''; close?.(); this.paint(); }

  private message() {
    const { phase, version = '', error } = this.state;
    if (phase === 'error') return t(`update.error.${error ?? 'other'}`);
    return phase === 'checking' ? t('update.checking') : phase === 'current' ? t('update.current') : phase === 'unavailable' ? t('update.unavailable')
      : phase === 'available' ? t('update.available', { version }) : phase === 'downloading' ? t('update.downloading', { version })
        : phase === 'ready' ? t('update.ready', { version }) : phase === 'installing' ? t('update.installing') : '';
  }

  private beam() {
    return h('div', { class: 'beam', role: 'progressbar', 'aria-label': this.message(), 'aria-valuemin': 0, 'aria-valuemax': 100 });
  }

  // ─── Menu ──────────────────────────────────────────────────────────────

  /** Lives inside the menu, so it can never show up during a game. */
  notice() {
    const tool = (label: string, go: () => void, kind = '') => h('button', { type: 'button', class: `quiet ${kind}`, onclick: go, 'data-sound': 'click' }, label);
    return this.block('update-note', () => {
      const { phase, installed, version } = this.state;
      const see = tool(t('update.see'), () => this.show(), 'lit');
      if (this.finished) return [
        h('p', { role: 'status' }, t('update.finished', { version: installed })),
        h('div', {}, see, tool(t('update.close'), () => { this.finished = null; this.paint(); })),
      ];
      // A failed check is shown where it was asked for; here only a failed download matters.
      const wanted = ['available', 'downloading', 'ready', 'installing'].includes(phase) || (phase === 'error' && !!version);
      if (!wanted || this.postponed === version) return [];
      return [
        h('p', { role: 'status' }, this.message()),
        phase === 'downloading' && this.beam(),
        h('div', {}, see, phase !== 'installing' && phase !== 'downloading' && tool(t('update.later'), () => this.later())),
      ];
    });
  }

  // ─── Sheet ─────────────────────────────────────────────────────────────

  private show() { this.game.open((close) => this.sheet(close)); }

  private sheet(close: () => void) {
    const { installed, version, notes = '' } = this.state, done = this.finished;
    const number = (label: string, v: string, kind = '') => h('div', { class: kind }, h('small', {}, label), h('b', {}, v));
    const items = notesIn(done ? done.notes : notes, language());
    return veil(h('div', { class: 'sheet update' },
      h('h2', {}, t('update.title')),
      h('div', { class: 'versions' }, number(t('update.installed'), installed, done ? 'next' : ''), !done && !!version && number(t('update.new'), version, 'next')),
      h('section', { class: 'group' }, h('h3', {}, t('update.news')),
        items.length ? h('ul', {}, ...items.map((i) => h('li', {}, i))) : h('p', {}, t('update.noNews'))),
      done
        ? h('div', { class: 'progress' }, h('p', {}, t('update.finished', { version: installed })), h('div', { class: 'acts' }, act(t('update.close'), () => { this.finished = null; close(); this.paint(); }, 'main', 'back')))
        : this.block('progress', () => this.steps(close))), t('update.title'));
  }

  private steps(close: () => void): (Node | null | false)[] {
    const { phase } = this.state, acts = (...b: HTMLElement[]) => h('div', { class: 'acts' }, ...b);
    const says = (...lines: string[]) => lines.map((l, i) => h('p', { class: i ? 'hint' : '', role: i ? null : 'status' }, l));
    if (phase === 'available') return [...says(t('update.note')), acts(act(t('update.update'), () => this.link!.download(), 'main'), act(t('update.later'), () => this.later(close), '', 'back'))];
    if (phase === 'downloading') return [
      h('div', { class: 'meter' }, h('span', {}, this.message()), h('span', { class: 'amount' }), h('b', { class: 'percent' })), this.beam(),
      ...says(t('update.note')), acts(act(t('update.hide'), close, '', 'back')),
    ];
    if (phase === 'ready') {
      // Installing closes the game, so it waits for the match to end.
      const playing = this.game.playing();
      return [...says(this.message(), playing ? t('update.readyMatch') : t('update.readyNote')),
        acts(...(playing ? [] : [act(t('update.restart'), () => this.link!.install(), 'main')]), act(t('update.later'), () => this.later(close), '', 'back'))];
    }
    if (phase === 'error') return [...says(this.message()), acts(act(t('update.retry'), () => this.link!.download(), 'main'), act(t('update.close'), () => this.later(close), '', 'back'))];
    return [...says(this.message()), phase !== 'installing' && acts(act(t('update.close'), close, '', 'back'))];
  }

  // ─── Settings ──────────────────────────────────────────────────────────

  panel(): HTMLElement | null {
    if (!this.link) return null;
    return h('section', { class: 'group' }, h('h3', {}, t('settings.game')), this.block('version', () => {
      const { phase, installed, version } = this.state, pending = ['available', 'downloading', 'ready'].includes(phase) || (phase === 'error' && !!version);
      const button = h('button', { type: 'button', class: 'tool', 'data-sound': 'click', disabled: phase === 'checking' || phase === 'installing', onclick: () => (pending ? this.show() : this.link!.check()) },
        t(pending ? 'update.see' : 'update.check'));
      return [h('span', {}, t('update.version', { version: installed })), phase !== 'unavailable' && button, h('small', { role: 'status' }, this.message())];
    }));
  }
}
