import type { Grade } from '../ai/grade';
import type { Square } from '../core/types';
import { t } from '../i18n';
import { h } from './dom';

const STAR = '<svg viewBox="0 0 24 24"><path d="M12 2.5l2.9 6.2 6.8.8-5 4.6 1.3 6.7-6-3.3-6 3.3 1.3-6.7-5-4.6 6.8-.8z"/></svg>';
const CHECK = '<svg viewBox="0 0 24 24"><path d="M3.5 12.5l3-3 4 4 7.500-8 3 3-10.500 11z"/></svg>';
const DOUBLE = '<svg viewBox="0 0 24 24"><path d="M12 3l8 8-2.700 2.700L12 8.400l-5.300 5.300L4 11zM12 10.500l8 8-2.700 2.700-5.300-5.300-5.300 5.300L4 18.500z"/></svg>';
const BOOK = '<svg viewBox="0 0 24 24"><path d="M2.500 5c3.500-1 6.500-.5 8.700 1v13c-2.200-1.500-5.200-2-8.700-1zM21.500 5c-3.500-1-6.500-.5-8.700 1v13c2.200-1.500 5.200-2 8.700-1z"/></svg>';

/** Color and symbol of each rating. */
export const GRADES: Record<Grade, { color: string; mark: string }> = {
  brilliant: { color: '#4f74ff', mark: '!!' },
  best: { color: '#5f9e3a', mark: STAR },
  excellent: { color: '#78a04a', mark: DOUBLE },
  good: { color: '#7d8f66', mark: CHECK },
  book: { color: '#8d7355', mark: BOOK },
  inaccuracy: { color: '#d9ab2b', mark: '?!' },
  mistake: { color: '#dd7a2c', mark: '?' },
  blunder: { color: '#cf2f36', mark: '??' },
};

export const badge = (g: Grade) => h('span', { class: 'badge', style: `--grade:${GRADES[g].color}`, title: t(`grades.${g}.name`), html: GRADES[g].mark });

/** Badges pinned to the corner of squares, following the camera. */
export class BadgeLayer {
  readonly el = h('div', { class: 'badges', 'aria-hidden': 'true' });
  private items = new Map<string, { sq: Square; el: HTMLElement }>();

  show(list: { sq: Square; grade: Grade }[]) {
    const want = new Map(list.map((b) => [`${b.sq}-${b.grade}`, b]));
    for (const [key, i] of this.items) if (!want.has(key)) { i.el.remove(); this.items.delete(key); }
    for (const [key, { sq, grade }] of want) {
      if (this.items.has(key)) continue;
      const el = h('div', { class: 'pin' }, badge(grade));
      this.el.append(el);
      this.items.set(key, { sq, el });
    }
  }

  /** Called every frame. */
  follow(where: (sq: Square) => { x: number; y: number; size: number }) {
    for (const { sq, el } of this.items.values()) {
      const p = where(sq);
      el.style.transform = `translate(${p.x + p.size * 0.4}px, ${p.y - p.size * 0.4}px)`;
      el.style.fontSize = `${p.size * 0.27}px`;
    }
  }
}
