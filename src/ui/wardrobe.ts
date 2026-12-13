import { KING } from '../core/types';
import { language, t } from '../i18n';
import { RARITIES, SKINS, SKIN_IDS, type Rarity, type SkinId } from '../skins/catalog';
import { BOX_PRICE, MIN_PLIES, REWARD, missing, odds, sated, type Collection } from '../skins/collection';
import { BOX, pieceSvg } from '../stage/silhouettes';
import { choice, h } from './dom';
import { act, stagger } from './screens';

const rarityName = (r: Rarity | null) => t(r ? `collection.rarity.${r}` : 'collection.rarity.none');
const tint = (r: Rarity | null) => `--ink:${r ? RARITIES[r].color : 'var(--dust)'}`;

/** The king of the skin, painted with its own colors. */
function portrait(id: SkinId) {
  const { form, swatch: [a, b] } = SKINS[id], g = `tint-${id}`;
  return pieceSvg(KING, '', form)
    .replace('<mask', `<linearGradient id="${g}" x1="0" y1="0" x2="1" y2="1"><stop offset=".3" stop-color="${a}"/><stop offset=".95" stop-color="${b}"/></linearGradient><mask`)
    .replace('fill="currentColor"', `fill="url(#${g})"`);
}

export interface WardrobeActions { tryOn(id: SkinId): void; wear(id: SkinId): void; open(): void; back(): void }

/** Collection screen: the boxes on one side of the darkness, the pieces in the light on the other. */
export class Wardrobe {
  readonly el = h('main', { class: 'screen wing through setup wardrobe' });
  private chosen: SkinId;

  constructor(private collection: Collection, private readonly go: WardrobeActions) { this.chosen = collection.worn; this.render(); }

  /** Redraws after something changed, without playing the entrance again. */
  update(c: Collection, chosen: SkinId) { this.collection = c; this.chosen = chosen; this.render(); this.el.classList.add('still'); }

  private render() {
    const { collection: c } = this, left = missing(c).length;
    const percent = new Intl.NumberFormat(language(), { style: 'percent', maximumFractionDigits: 0 });
    const opener = act(t('collection.open'), this.go.open, 'main');
    opener.disabled = !c.boxes;
    const meter = h('div', { class: 'beam', role: 'progressbar', 'aria-label': t('collection.points'), 'aria-valuemin': 0, 'aria-valuemax': BOX_PRICE, 'aria-valuenow': c.points, style: `--v:${(c.points / BOX_PRICE) * 100}%` });
    const detail = h('div', { class: 'detail', role: 'status' });
    const describe = (id: SkinId) => {
      const { rarity } = SKINS[id], owned = c.owned.includes(id);
      detail.style.cssText = tint(rarity);
      detail.replaceChildren(h('b', {}, t(`collection.skin.${id}`)), h('span', {}, rarityName(rarity)), h('small', {}, t(owned ? 'collection.worn' : 'collection.locked')));
    };
    describe(this.chosen);
    const skins = choice<SkinId>(t('collection.skins'), SKIN_IDS.map((id) => {
      const owned = c.owned.includes(id), name = t(`collection.skin.${id}`);
      return {
        value: id, name: t(owned ? 'collection.tile' : 'collection.tileLocked', { name, rarity: rarityName(SKINS[id].rarity) }),
        content: h('span', { class: owned ? 'portrait' : 'portrait locked', style: tint(SKINS[id].rarity), html: portrait(id) }),
      };
    }), this.chosen, (id) => {
      this.chosen = id;
      describe(id);
      this.go.tryOn(id);
      if (c.owned.includes(id)) this.go.wear(id);
    }, 'choice skins');

    this.el.replaceChildren(...stagger(
      h('h2', {}, t('menu.collection')),
      h('div', { class: 'vault' },
        h('span', { class: c.boxes ? 'crate full' : 'crate', html: pieceSvg(BOX) }),
        h('div', {},
          h('b', {}, left === 0 ? t('collection.complete') : c.boxes === 0 ? t('collection.none') : c.boxes === 1 ? t('collection.one') : t('collection.many', { n: c.boxes })),
          left > 0 && !sated(c) && meter,
          left > 0 && h('small', {}, sated(c) ? t('collection.enough') : t('collection.progress', { points: c.points, price: BOX_PRICE }))),
        left > 0 && opener),
      h('div', {}, skins, detail),
      h('small', { class: 'rules' }, left > 0 && [
        t('collection.how', { win: REWARD.win, draw: REWARD.draw, loss: REWARD.loss, moves: MIN_PLIES / 2 }),
        t('collection.odds', { list: odds(c).map((o) => `${rarityName(o.rarity).toLowerCase()} ${percent.format(o.chance)}`).join(', ') }), ''].join(' '),
        t('collection.shared')),
      h('div', { class: 'acts' }, act(t('common.back'), this.go.back, '', 'back')),
    ));
  }
}

/** The prize, named over the scene that shows it. */
export function prizeSheet(id: SkinId, use: () => void, keep: () => void) {
  const { rarity } = SKINS[id], name = t(`collection.skin.${id}`);
  return h('div', { class: 'screen prize', style: tint(rarity), role: 'dialog', 'aria-label': name },
    h('span', {}, rarityName(rarity)), h('h1', {}, name),
    h('div', { class: 'acts' }, act(t('collection.use'), use, 'main'), act(t('collection.keep'), keep, '', 'back')));
}
