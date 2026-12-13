import type { TimeControl } from '../match/clock';
import { t } from '../i18n';
import type { Link } from '../net/duel';
import { PROTOCOL, type Found } from '../net/protocol';
import { h } from './dom';
import { act, field, sideField, stagger, timeField, veil, type MatchConfig } from './screens';

const clockName = (c: TimeControl | null) => (!c ? t('lan.noClock') : c.incrementMs ? `${c.baseMs / 60000}+${c.incrementMs / 1000}` : t('lan.minutes', { n: c.baseMs / 60000 }));
const textField = (label: string, props: Record<string, unknown>) => h('input', { type: 'text', class: 'text', 'aria-label': label, spellcheck: 'false', autocomplete: 'off', ...props });

/** Entry: games found, an address typed in, or opening a new one. */
export function networkScreen(o: { name: string; address: string; rename(v: string): void; join(address: string): void; create(): void; back(): void }) {
  const games = h('div', { class: 'found', 'aria-live': 'polite' });
  const status = h('p', { class: 'status', role: 'status' });
  const address = textField(t('lan.address'), { value: o.address, placeholder: '26.12.34.56', maxlength: 21, inputmode: 'decimal' });
  const enter = h('button', { class: 'act', 'data-sound': 'click' }, t('lan.join'));
  let busy = false, last: Found[] = [];
  const row = (g: Found) => {
    const other = g.v !== PROTOCOL;
    const side = t(g.color === 'random' ? 'lan.sideRandom' : g.color ? 'lan.sideBlack' : 'lan.sideWhite');
    return h('button', { type: 'button', disabled: busy || other, onclick: () => o.join(`${g.address}:${g.port}`), 'data-sound': 'click' },
      h('b', {}, g.name), h('span', {}, other ? t('lan.otherVersion') : t('lan.row', { side, clock: clockName(g.time) })));
  };
  const paint = () => {
    enter.disabled = busy;
    games.replaceChildren(...(last.length ? last.map(row) : [h('p', {}, t('lan.searching'))]));
  };
  paint();
  const el = h('main', { class: 'screen wing through setup lan' }, ...stagger(
    h('h2', {}, t('menu.network')),
    field(t('lan.name'), textField(t('lan.name'), { value: o.name, placeholder: t('common.player'), maxlength: 16, oninput: (e: Event) => o.rename((e.target as HTMLInputElement).value) })),
    field(t('lan.games'), games),
    field(t('lan.byAddress'), h('form', { class: 'inline', onsubmit: (e: Event) => { e.preventDefault(); if (!busy) o.join(address.value); } }, address, enter)),
    status,
    h('div', { class: 'acts' }, act(t('lan.open'), o.create, 'main'), act(t('common.back'), o.back, '', 'back')),
  ));
  return {
    el,
    found(list: Found[]) { if (JSON.stringify(list) !== JSON.stringify(last)) { last = list; paint(); } },
    status(text: string, wait = false) { busy = wait; status.textContent = text; paint(); },
  };
}

export function createScreen(c: MatchConfig, open: () => void, back: () => void) {
  return h('main', { class: 'screen wing through setup' }, ...stagger(
    h('h2', {}, t('lan.open')),
    sideField(c), timeField(c),
    h('small', {}, t('lan.unrated')),
    h('div', { class: 'acts' }, act(t('lan.openYes'), open, 'main', 'start'), act(t('common.back'), back, '', 'back')),
  ));
}

type OpenRoom = NonNullable<Awaited<ReturnType<Link['host']>>>;

export function waitingScreen(r: OpenRoom, back: () => void) {
  const rows = r.addresses.map((a) => {
    const full = r.standard ? a.address : `${a.address}:${r.port}`;
    const copy: HTMLButtonElement = act(t('lan.copy'), () => void navigator.clipboard.writeText(full).then(() => { copy.textContent = t('lan.copied'); }, () => { copy.textContent = t('lan.copyFailed'); }));
    return h('div', { class: `address${a.vpn ? ' vpn' : ''}` }, h('small', {}, a.label ?? t('lan.localNetwork')), h('b', {}, full), copy);
  });
  return h('main', { class: 'screen wing through setup lan' }, ...stagger(
    h('h2', {}, t('lan.waiting')),
    h('p', {}, rows.length
      ? t('lan.waitingText')
      : t('lan.noNetwork')),
    h('div', { class: 'addresses' }, ...rows),
    h('small', {}, t('lan.firewall')),
    h('div', { class: 'acts' }, act(t('common.cancel'), back, '', 'back')),
  ));
}

export function lanSheet(o: { draw: 'offer' | 'waiting' | 'accept'; resume(): void; manual(): void; settings(): void; tie(): void; resign(): void; leave(): void }) {
  const tie = act(t(({ offer: 'lan.offerDraw', waiting: 'lan.drawOffered', accept: 'lan.acceptDraw' } as const)[o.draw]), o.tie);
  tie.disabled = o.draw === 'waiting';
  return veil(h('div', { class: 'sheet narrow' },
    h('h2', {}, t('lan.title')), h('p', {}, t('lan.running')),
    h('div', { class: 'stack' }, act(t('common.resume'), o.resume, 'main'), act(t('common.manual'), o.manual), act(t('common.settings'), o.settings), tie, act(t('common.resign'), o.resign), act(t('lan.leave'), o.leave))), t('lan.title'));
}

export function messageSheet(title: string, text: string, button: string, go: () => void) {
  return veil(h('div', { class: 'sheet narrow' }, h('h2', {}, title), h('p', {}, text), h('div', { class: 'acts' }, act(button, go, 'main', 'back'))), title);
}
