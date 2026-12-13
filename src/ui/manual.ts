import type { Grade } from '../ai/grade';
import { t, type LANGUAGES } from '../i18n';
import { GRADES, badge } from './badges';
import { h } from './dom';
import { act, veil } from './screens';

/** Miniature of a board square, with the same drawing used in the game. */
const tile = (body: string) => h('span', { class: 'tile', html: `<svg viewBox="0 0 100 100" aria-hidden="true"><rect width="100" height="100" fill="#3d3f49"/>${body}</svg>` });
const OWN = '#e0952f', RIVAL = '#2f6fd6', IVORY = '#ffeecb';
const arrow = (c: string) => `<g fill="${c}"><path d="M39 96h22V48H39z"/><path d="M50 4l29 38H21z"/></g>`;

type Mark = keyof (typeof LANGUAGES)['pt-BR']['texts']['manual']['mark'];
const MARKS: [string, Mark][] = [
  [`<path fill="${IVORY}" d="M45 34v32L29 50zM55 34v32l16-16z"/>`, 'move'],
  [`<path fill="${IVORY}" d="M4 4h26L4 30zM96 4v26L70 4zM96 96H70l26-26zM4 96V70l26 26z"/>`, 'capture'],
  [`<path fill="none" stroke="${IVORY}" stroke-width="5" d="M7 28V7h21M72 7h21v21M93 72v21H72M28 93H7V72"/>`, 'last'],
  [`<rect x="4" y="4" width="92" height="92" fill="${OWN}" fill-opacity=".38" stroke="${OWN}" stroke-width="6"/>`, 'premove'],
  [arrow(OWN), 'own'],
  [arrow(RIVAL), 'rival'],
  [`<circle cx="50" cy="50" r="38" fill="none" stroke="${OWN}" stroke-width="7"/>`, 'ring'],
];

const KEYS = ['drag', 'right', 'empty', 'ahead', 'history', 'undo', 'flip', 'esc', 'full'] as const;

/** `grades`: is the indicator on? Whoever opens the guide because of it needs to know where to turn it on. */
export function manualSheet(grades: boolean, close: () => void) {
  const row = (sign: HTMLElement, name: string, text: string) => h('li', {}, sign, h('div', {}, h('b', {}, name), h('p', {}, text)));
  return veil(h('div', { class: 'sheet manual' },
    h('h2', {}, t('common.manual')),
    h('div', { class: 'columns' },
      h('section', { class: 'group' }, h('h3', {}, t('manual.grades')),
        h('p', { class: 'hint' }, t(grades ? 'manual.gradesOn' : 'manual.gradesOff')),
        h('ul', {}, ...(Object.keys(GRADES) as Grade[]).map((g) => row(h('span', { class: 'sign' }, badge(g)), t(`grades.${g}.name`), t(`grades.${g}.meaning`))))),
      h('section', { class: 'group' }, h('h3', {}, t('manual.marks')),
        h('ul', {}, ...MARKS.map(([body, m]) => row(tile(body), t(`manual.mark.${m}.name`), t(`manual.mark.${m}.text`))))),
      h('section', { class: 'group wide' }, h('h3', {}, t('manual.keys')),
        h('dl', {}, ...KEYS.flatMap((k) => [h('dt', {}, t(`manual.key.${k}.name`)), h('dd', {}, t(`manual.key.${k}.text`))])))),
    h('div', { class: 'acts' }, act(t('manual.close'), close, 'main', 'back'))), t('common.manual'));
}
