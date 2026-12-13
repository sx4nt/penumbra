import { LEVELS } from '../ai/levels';
import { LANGUAGES, language, t, type Language } from '../i18n';
import { KING, WHITE, type Color, type PieceType } from '../core/types';
import type { EndReason } from '../core/game';
import type { TimeControl } from '../match/clock';
import { PROVISIONAL_GAMES, played, stakes, type Profile, type RatedGame } from '../rating/elo';
import type { Settings } from '../settings';
import { BOX, pieceSvg } from '../stage/silhouettes';
import { choice, h, signed, slider, toggle } from './dom';

export interface MatchConfig {
  mode: 'computer' | 'local' | 'lan';
  level: number;
  side: Color | 'random';
  time: TimeControl | null;
  rated: boolean;
}

const minutes = (m: number, s = 0): TimeControl => ({ baseMs: m * 60000, incrementMs: s * 1000 });
const TIMES = [
  { key: 'none', value: null }, { key: 'm1', value: minutes(1) }, { key: 'm3', value: minutes(3, 2) },
  { key: 'm5', value: minutes(5) }, { key: 'm10', value: minutes(10) }, { key: 'm15', value: minutes(15, 10) },
] as const;

export const stagger = (...els: HTMLElement[]) => els.map((el, i) => { el.style.setProperty('--i', String(i)); return el; });
export const act = (label: string, onclick: () => void, kind = '', sound = 'click') =>
  h('button', { type: 'button', class: `act ${kind}`, onclick, 'data-sound': sound }, label);
export const field = (title: string, ...body: HTMLElement[]) => h('div', { class: 'field' }, h('h3', {}, title), ...body);

// ─── Menu ────────────────────────────────────────────────────────────────

export function menuScreen(p: Profile, go: { computer(): void; two(): void; profile(): void; collection(): void; manual(): void; settings(): void; quit: (() => void) | null }, boxes: number, notice: HTMLElement) {
  const item = (label: string, onclick: () => void, note = '') =>
    h('button', { type: 'button', onclick, 'data-sound': 'click' }, label, note ? h('small', {}, note) : null);
  return h('main', { class: 'screen wing through menu' }, ...stagger(
    h('h1', { class: 'title', 'data-text': 'PENUMBRA' }, 'PENUMBRA'),
    h('nav', { class: 'menu-list' },
      item(t('menu.computer'), go.computer),
      item(t('menu.two'), go.two),
      item(t('menu.profile'), go.profile, String(p.rating)),
      item(t('menu.collection'), go.collection, boxes === 0 ? '' : boxes === 1 ? t('menu.box') : t('menu.boxes', { n: boxes })),
      item(t('common.manual'), go.manual),
      item(t('common.settings'), go.settings),
      go.quit && item(t('menu.quit'), go.quit)),
    notice,
  ));
}

// ─── Match setup ─────────────────────────────────────────────────────────

export function timeField(c: MatchConfig) {
  const same = TIMES.find((t) => t.value?.baseMs === c.time?.baseMs && t.value?.incrementMs === c.time?.incrementMs) ?? TIMES[0];
  return field(t('setup.minutes'), choice(t('setup.clock'), TIMES.map((x) => ({ value: x, content: t(`times.${x.key}.label`), name: t(`times.${x.key}.name`) })), same, (x) => { c.time = x.value; }));
}

export function sideField(c: MatchConfig) {
  const king = (extra = '') => h('span', { class: extra, html: pieceSvg(KING) });
  return field(t('setup.pieces'), choice<Color | 'random'>(t('setup.pieces'), [
    { value: 0, name: t('common.white'), content: king() },
    { value: 'random', name: t('setup.random'), content: h('span', { class: 'duo', html: pieceSvg(KING) + pieceSvg(KING) }) },
    { value: 1, name: t('common.black'), content: king('dark') },
  ], c.side, (v) => { c.side = v; }));
}

export function computerScreen(c: MatchConfig, p: Profile, start: () => void, back: () => void) {
  const stake = h('small', {});
  const describe = () => {
    const s = stakes(p, LEVELS[c.level].elo);
    stake.textContent = c.rated
      ? t('setup.stakes', { win: signed(s.win), draw: signed(s.draw), loss: signed(s.loss) })
      : t('setup.unrated');
  };
  const rated = toggle(t('setup.rated'), ' ', c.rated, (v) => { c.rated = v; describe(); });
  rated.querySelector('small')!.replaceWith(stake);
  describe();
  return h('main', { class: 'screen wing through setup' }, ...stagger(
    h('h2', {}, t('menu.computer')),
    choice(t('setup.difficulty'), LEVELS.map((l) => ({
      value: l.id, name: t('setup.levelName', { name: t(`levels.${l.key}.name`), elo: l.elo }),
      content: [h('i'), h('b', {}, t(`levels.${l.key}.name`)), h('span', {}, String(l.elo)), h('small', {}, t(`levels.${l.key}.blurb`))],
    })), c.level, (v) => { c.level = v; describe(); }, 'levels'),
    h('div', { class: 'row' },
      sideField(c), timeField(c)),
    rated,
    h('div', { class: 'acts' }, act(t('common.start'), start, 'main'), act(t('common.back'), back, '', 'back')),
  ));
}

/** Two players: on this computer or each on their own. */
export function twoPlayersScreen(go: { local(): void; network(): void; back(): void }) {
  const mode = (label: string, note: string, onclick: () => void) => h('button', { type: 'button', onclick, 'data-sound': 'click' }, label, h('small', {}, note));
  return h('main', { class: 'screen wing through setup' }, ...stagger(
    h('h2', {}, t('menu.two')),
    h('nav', { class: 'menu-list modes' },
      mode(t('two.local'), t('two.localNote'), go.local),
      mode(t('two.network'), t('two.networkNote'), go.network)),
    h('div', { class: 'acts' }, act(t('common.back'), go.back, '', 'back')),
  ));
}

export function localScreen(c: MatchConfig, s: Settings, save: () => void, start: () => void, back: () => void) {
  return h('main', { class: 'screen wing through setup' }, ...stagger(
    h('h2', {}, t('two.local')),
    timeField(c),
    toggle(t('setup.flip'), t('setup.flipNote'), s.autoFlip, (v) => { s.autoFlip = v; save(); }),
    h('small', {}, t('setup.localNote')),
    h('div', { class: 'acts' }, act(t('common.start'), start, 'main'), act(t('common.back'), back, '', 'back')),
  ));
}

// ─── Overlays ────────────────────────────────────────────────────────────

export const veil = (sheet: HTMLElement, label: string) => h('div', { class: 'screen veil', role: 'dialog', 'aria-modal': 'true', 'aria-label': label }, sheet);

export function pauseSheet(o: { rated: boolean; local: boolean; resume(): void; restart(): void; manual(): void; settings(): void; draw(): void; resign(): void; leave(): void }) {
  return veil(h('div', { class: 'sheet narrow' },
    h('h2', {}, t('common.pause')),
    h('div', { class: 'stack' },
      act(t('common.resume'), o.resume, 'main'),
      act(t('common.manual'), o.manual),
      act(t('common.settings'), o.settings),
      !o.rated && act(t('pause.restart'), o.restart),
      o.local && act(t('pause.agreeDraw'), o.draw),
      act(t('common.resign'), o.resign),
      act(t('common.toMenu'), o.leave))), t('common.pause'));
}

export function confirmSheet(title: string, text: string, yes: string, onYes: () => void, onNo: () => void) {
  return veil(h('div', { class: 'sheet narrow' },
    h('h2', {}, title), h('p', {}, text),
    h('div', { class: 'acts' }, act(yes, onYes, 'main'), act(t('common.cancel'), onNo, '', 'back'))), title);
}

export function settingsSheet(s: Settings, fullscreen: { on: boolean; set(v: boolean): void }, change: (sample?: 'move' | 'check' | 'click') => void, speak: (l: Language) => void, version: HTMLElement | null, close: () => void) {
  const set = <K extends keyof Settings>(k: K, sample?: 'move' | 'check' | 'click') => (v: Settings[K]) => { s[k] = v; change(sample); };
  const volume = (label: string, k: 'master' | 'pieces' | 'impact' | 'interface' | 'music', sample?: 'move' | 'check' | 'click') =>
    slider(label, s[k], set(k), () => change(sample));
  const option = (label: string, el: HTMLElement) => h('div', { class: 'option' }, h('span', {}, label), el);
  return veil(h('div', { class: 'sheet' },
    h('h2', {}, t('common.settings')),
    h('div', { class: 'columns' },
      h('section', { class: 'group' }, h('h3', {}, t('settings.language')),
        choice(t('settings.language'), (Object.keys(LANGUAGES) as Language[]).map((id) => ({ value: id, content: LANGUAGES[id].name, name: LANGUAGES[id].name })), language(), speak)),
      version,
      h('section', { class: 'group' }, h('h3', {}, t('settings.volume')),
        volume(t('settings.master'), 'master', 'move'), volume(t('settings.pieces'), 'pieces', 'move'), volume(t('settings.impact'), 'impact', 'check'),
        volume(t('settings.interface'), 'interface', 'click'), volume(t('settings.music'), 'music')),
      h('section', { class: 'group' }, h('h3', {}, t('settings.image')),
        option(t('settings.effects'), choice(t('settings.effects'), [
          { value: 'full' as const, content: t('settings.full'), name: t('settings.full') }, { value: 'soft' as const, content: t('settings.soft'), name: t('settings.soft') }, { value: 'minimal' as const, content: t('settings.minimal'), name: t('settings.minimal') },
        ], s.effects, set('effects'))),
        option(t('settings.quality'), choice(t('settings.quality'), [
          { value: 'high' as const, content: t('settings.high'), name: t('settings.high') }, { value: 'medium' as const, content: t('settings.medium'), name: t('settings.medium') }, { value: 'low' as const, content: t('settings.low'), name: t('settings.low') },
        ], s.quality, set('quality'))),
        toggle(t('settings.fullscreen'), '', fullscreen.on, fullscreen.set),
        toggle(t('settings.camera'), '', s.cameraMotion, set('cameraMotion')),
        toggle(t('settings.shake'), '', s.shake, set('shake'))),
      h('section', { class: 'group' }, h('h3', {}, t('settings.board')),
        toggle(t('settings.coordinates'), '', s.coordinates, set('coordinates')),
        toggle(t('settings.hints'), '', s.hints, set('hints')),
        toggle(t('settings.grades'), t('settings.gradesNote'), s.grades, set('grades'))),
      h('section', { class: 'group' }, h('h3', {}, t('settings.match')),
        toggle(t('settings.premove'), t('settings.premoveNote'), s.premove, set('premove')),
        toggle(t('settings.brilliant'), t('settings.brilliantNote'), s.brilliant, set('brilliant')),
        toggle(t('settings.autoFlip'), t('settings.autoFlipNote'), s.autoFlip, set('autoFlip')))),
    h('div', { class: 'acts' }, act(t('common.done'), close, 'main', 'back'))), t('common.settings'));
}

// ─── Result ──────────────────────────────────────────────────────────────

export function resultScreen(o: { winner: Color | null; reason: EndReason; human: Color | null; rated: RatedGame | null; reward?: string; text?: string; rematch?: { note: string; enabled: boolean }; again(): void; menu(): void; peek(): void }) {
  const won = o.winner !== null && (o.human === null || o.winner === o.human);
  const title = t(o.winner === null ? 'common.draw' : o.human === null ? (o.winner === WHITE ? 'common.white' : 'common.black') : won ? 'common.victory' : 'common.defeat');
  const reason = t(`result.${o.reason}`);
  const text = o.text ? o.text : o.human === null && o.winner !== null ? t(o.winner === WHITE ? 'result.whiteWins' : 'result.blackWins', { reason }) : reason;
  const again = act(t(o.rematch ? 'result.rematch' : 'result.again'), o.again, 'main again');
  again.disabled = o.rematch?.enabled === false;
  let elo: HTMLElement | null = null;
  if (o.rated) {
    const { before, after } = o.rated, d = after - before;
    const n = h('b', {}, String(before));
    elo = h('div', { class: 'verdict-elo' }, h('span', {}, t('common.elo')), n, h('span', { class: d > 0 ? 'up' : d < 0 ? 'down' : '' }, signed(d)));
    const t0 = performance.now() + 800;
    const count = (t: number) => {
      const k = Math.min(1, Math.max(0, (t - t0) / 900));
      n.textContent = String(Math.round(before + d * (1 - (1 - k) ** 3)));
      if (k < 1) requestAnimationFrame(count);
    };
    requestAnimationFrame(count);
  }
  return h('div', { class: `screen result ${o.winner === null ? 'drawn' : won ? 'won' : 'lost'}`, role: 'dialog', 'aria-label': title },
    h('h1', {}, title), h('p', {}, text), elo,
    o.reward && h('p', { class: 'reward' }, h('span', { html: pieceSvg(BOX) }), o.reward),
    o.rematch && h('p', { class: 'rematch-note', role: 'status' }, o.rematch.note),
    h('div', { class: 'acts' }, again, act(t('result.view'), o.peek), act(t('common.menu'), o.menu, '', 'back')));
}

// ─── ELO ─────────────────────────────────────────────────────────────────

function chart(p: Profile): string {
  const all = p.games.length ? [p.games[0].before, ...p.games.map((g) => g.after)] : [p.rating, p.rating];
  const lo = Math.floor((Math.min(...all) - 20) / 50) * 50, hi = Math.ceil((Math.max(...all) + 20) / 50) * 50;
  const W = 800, H = 170, L = 44, x = (i: number) => L + (i / (all.length - 1)) * (W - L - 10), y = (v: number) => 8 + (1 - (v - lo) / (hi - lo)) * (H - 16);
  const step = Math.max(50, Math.ceil((hi - lo) / 4 / 50) * 50);
  const lines: string[] = [];
  for (let v = lo; v <= hi; v += step) lines.push(`<line class="grid" x1="${L}" x2="${W}" y1="${y(v)}" y2="${y(v)}"/><text x="${L - 10}" y="${y(v) + 4}" text-anchor="end">${v}</text>`);
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${t('profile.chart', { from: all[0], to: all[all.length - 1] })}">${lines.join('')}
    <polyline class="path" points="${all.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ')}"/><circle class="now" cx="${x(all.length - 1)}" cy="${y(all[all.length - 1])}" r="5"/></svg>`;
}

/** History written before the translations stored the level's Portuguese name; the rating still identifies it. */
function opponentName(g: RatedGame) {
  const level = LEVELS.find((l) => l.key === g.opponent || l.elo === g.opponentElo);
  return level ? t(`levels.${level.key}.name`) : g.opponent;
}

export function profileSheet(p: Profile, reset: () => void, close: () => void) {
  const n = played(p);
  const fact = (label: string, v: number) => h('div', {}, h('b', {}, String(v)), h('small', {}, label));
  const date = (s: string) => new Date(s).toLocaleDateString(language(), { day: '2-digit', month: 'short' });
  return veil(h('div', { class: 'sheet profile' },
    h('h2', {}, t('menu.profile')),
    h('div', { class: 'rating' }, h('b', {}, String(p.rating)),
      h('div', { class: 'facts' }, fact(t('profile.best'), p.peak), fact(t('profile.wins'), p.wins), fact(t('profile.draws'), p.draws), fact(t('profile.losses'), p.losses))),
    n === 0
      ? h('p', {}, t('profile.empty'))
      : h('div', { html: chart(p) }),
    n > 0 && h('table', { class: 'games' },
      h('thead', {}, h('tr', {}, ...[t('profile.date'), t('profile.opponent'), t('common.result')].map((x) => h('th', {}, x)), h('th', { class: 'num' }, t('common.elo')))),
      h('tbody', {}, ...p.games.slice(-5).reverse().map((g) => h('tr', {},
        h('td', {}, date(g.date)), h('td', {}, t('profile.opponentValue', { name: opponentName(g), elo: g.opponentElo })),
        h('td', {}, t(g.score === 1 ? 'common.victory' : g.score === 0 ? 'common.defeat' : 'common.draw')),
        h('td', { class: 'num' }, `${g.after} `, h('span', { class: g.after > g.before ? 'up' : g.after < g.before ? 'down' : '' }, signed(g.after - g.before))))))),
    h('small', {}, n < PROVISIONAL_GAMES
      ? t('profile.provisional', { games: PROVISIONAL_GAMES })
      : t('profile.scale')),
    h('div', { class: 'acts' }, act(t('common.done'), close, 'main', 'back'), n > 0 && h('button', { type: 'button', class: 'quiet', onclick: reset, 'data-sound': 'click' }, t('profile.reset')))), t('menu.profile'));
}

// ─── Promotion ───────────────────────────────────────────────────────────

const PROMOTIONS = [[5, 'queen'], [2, 'knight'], [4, 'rook'], [3, 'bishop']] as const;

export function promotionPicker(color: Color, at: { x: number; y: number; size: number }, within: { x: number; width: number }, pick: (t: PieceType) => void, cancel: () => void) {
  const size = Math.max(56, at.size * 0.95);
  const left = Math.min(within.x + within.width - size * 4, Math.max(within.x, at.x - size * 2));
  const box = h('div', { class: 'options', style: `left:${left}px;top:${at.y - size / 2}px` },
    ...PROMOTIONS.map(([piece, name]) => h('button', {
      type: 'button', 'aria-label': t(`promotion.${name}`), title: t(`promotion.${name}`), 'data-sound': 'click', style: `width:${size}px;height:${size}px`, html: pieceSvg(piece),
      onclick: (e: Event) => { e.stopPropagation(); pick(piece); },
    })));
  return h('div', { class: `promote ${color ? 'black' : 'white'}`, role: 'dialog', 'aria-label': t('promotion.title'), onclick: cancel,
    onkeydown: (e: KeyboardEvent) => {
      const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0, all = [...box.children] as HTMLElement[];
      if (d) all[(all.indexOf(document.activeElement as HTMLElement) + d + all.length) % all.length].focus();
    },
  }, box);
}
