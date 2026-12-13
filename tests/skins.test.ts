import { describe, expect, it } from 'vitest';
import { Game } from '../src/core/game';
import { parseSquare } from '../src/core/types';
import { parseMessage, PROTOCOL } from '../src/net/protocol';
import { RARITIES, SKINS, SKIN_IDS, knownSkin, type Skin } from '../src/skins/catalog';
import { BOX_PRICE, earn, missing, newCollection, odds, openBox, parseCollection, sated } from '../src/skins/collection';

describe('skins', () => {
  it('White is always paler than Black, so no skin hides whose piece it is', () => {
    const light = ([r, g, b]: readonly number[]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const darkestWhite = Math.min(...SKIN_IDS.map((id) => light(SKINS[id].sides[0].color)));
    const palestBlack = Math.max(...SKIN_IDS.map((id) => light(SKINS[id].sides[1].color)));
    expect(darkestWhite).toBeGreaterThan(palestBlack * 4);
  });

  it('every skin has a rarity, except the one everyone starts with', () => {
    expect(SKIN_IDS.filter((id) => (SKINS[id] as Skin).rarity === null)).toEqual(['original']);
    for (const r of Object.keys(RARITIES)) expect(SKIN_IDS.some((id) => SKINS[id].rarity === r)).toBe(true);
  });

  it('a skin from the network is only accepted when this version knows it', () => {
    const hello = (skin: unknown) => parseMessage({ t: 'hello', v: PROTOCOL, name: 'Leo', skin, seat: null });
    expect(hello('magma')).toMatchObject({ skin: 'magma' });
    for (const odd of [undefined, 'neon', 'toString', 7, {}]) expect(hello(odd)).toMatchObject({ skin: 'original' });
    expect(parseMessage({ t: 'welcome', name: 'Ana', token: 'a'.repeat(32) })).toMatchObject({ skin: 'original' });
    expect(knownSkin('frost')).toBe('frost');
  });
});

describe('boxes', () => {
  it('open the whole collection without a repeat, and then there is nothing left to earn', () => {
    let c = { ...newCollection(), boxes: SKIN_IDS.length - 1 };
    for (let i = 1; i < SKIN_IDS.length; i++) { const o = openBox(c)!; expect(c.owned).not.toContain(o.skin); expect(o.collection.boxes).toBe(c.boxes - 1); c = o.collection; }
    expect(new Set(c.owned).size).toBe(SKIN_IDS.length); expect(missing(c)).toEqual([]);
    expect(openBox({ ...c, boxes: 1 })).toBeNull(); expect(sated(c)).toBe(true); expect(earn(c, 'win').points).toBe(0);
  });

  it('follow the odds shown on the screen', () => {
    let seed = 7; const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const c = newCollection(), n = 20000, seen: Record<string, number> = {};
    for (let i = 0; i < n; i++) { const r = SKINS[openBox(c, random)!.skin].rarity!; seen[r] = (seen[r] ?? 0) + 1; }
    for (const { rarity, chance } of odds(c)) expect(Math.abs(seen[rarity] / n - chance)).toBeLessThan(0.012);
  });

  it('a finished rarity hands its share to the others', () => {
    const c = { ...newCollection(), owned: SKIN_IDS.filter((id) => SKINS[id].rarity !== 'legendary') };
    expect(odds(c)).toEqual([{ rarity: 'legendary', chance: 1 }]);
  });

  it('without a box nothing opens; results fill the next one and keep the change', () => {
    let c = { ...newCollection(), boxes: 0 };
    expect(openBox(c)).toBeNull();
    c = earn(c, 'win').collection; c = earn(c, 'draw').collection; expect(c).toMatchObject({ boxes: 0, points: 5 });
    const last = earn(c, 'win'); expect(last).toMatchObject({ points: 3, boxes: 1 }); expect(last.collection.points).toBe(8 - BOX_PRICE);
  });

  it('a damaged save never breaks the game, wears a skin not owned or invents boxes', () => {
    for (const bad of [null, '', '{', 'null', '3', '[]']) expect(() => parseCollection(bad)).not.toThrow();
    expect(parseCollection(null)).toEqual(newCollection());
    expect(parseCollection('{"owned":["frost","neon",4,"frost"],"worn":"magma","boxes":1e9,"points":-2}')).toEqual({ owned: ['original', 'frost'], worn: 'original', boxes: SKIN_IDS.length - 2, points: 0 });
    const c = { owned: ['original', 'frost'], worn: 'frost', boxes: 2, points: 4 } as const;
    expect(parseCollection(JSON.stringify(c))).toEqual(c);
  });
});

it('looking back rebuilds every earlier position, special moves included', () => {
  const g = new Game(), fens = [g.position.toFen()], at = [Int8Array.from(g.position.board)];
  for (const u of ['e2e4', 'a7a6', 'e4e5', 'd7d5', 'e5d6', 'g8f6', 'd6c7', 'a6a5', 'g1f3', 'a5a4', 'f1c4', 'a4a3', 'e1g1', 'h7h6', 'c7b8']) {
    g.play(g.find(parseSquare(u), parseSquare(u.slice(2)), u === 'c7b8' ? 5 : 0)!); fens.push(g.position.toFen()); at.push(Int8Array.from(g.position.board));
  }
  for (let n = 0; n < at.length; n++) expect(Array.from(g.at(n).board)).toEqual([...at[n]]);
  expect(g.at(3).turn).toBe(1); expect(g.position.toFen()).toBe(fens[fens.length - 1]);
});
