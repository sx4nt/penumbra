import { DEFAULT_SKIN, RARITIES, SKINS, SKIN_IDS, isSkin, type Rarity, type SkinId } from './catalog';

/** What the player has earned by playing. Lives only on this computer. */
export interface Collection { owned: SkinId[]; worn: SkinId; boxes: number; points: number }

export const BOX_PRICE = 6;
export const REWARD = { win: 3, draw: 2, loss: 1 } as const;
/** Moves by both sides for a game without mate to count. */
export const MIN_PLIES = 20;

const PRIZES = SKIN_IDS.filter((id) => SKINS[id].rarity !== null);
export const missing = (c: Collection) => PRIZES.filter((id) => !c.owned.includes(id));

/** The first box is a welcome. */
export const newCollection = (): Collection => ({ owned: [DEFAULT_SKIN], worn: DEFAULT_SKIN, boxes: 1, points: 0 });

/** Enough boxes for everything that is missing: there is nothing left to earn. */
export const sated = (c: Collection) => c.boxes >= missing(c).length;

/** Adds the reward of a finished game; `points` is what was really credited. */
export function earn(c: Collection, result: keyof typeof REWARD): { collection: Collection; points: number; boxes: number } {
  if (sated(c)) return { collection: c, points: 0, boxes: 0 };
  const points = REWARD[result], total = c.points + points, boxes = Math.floor(total / BOX_PRICE);
  return { collection: { ...c, boxes: c.boxes + boxes, points: total % BOX_PRICE }, points, boxes };
}

/** Real chances of the next box: a rarity with nothing left to give passes its share to the others. */
export function odds(c: Collection): { rarity: Rarity; chance: number }[] {
  const left = new Set(missing(c).map((id) => SKINS[id].rarity as Rarity));
  const open = (Object.keys(RARITIES) as Rarity[]).filter((r) => left.has(r));
  const sum = open.reduce((n, r) => n + RARITIES[r].weight, 0);
  return open.map((rarity) => ({ rarity, chance: RARITIES[rarity].weight / sum }));
}

/** Opens a box: always a skin the player does not have yet. `null` when there is no box or nothing is missing. */
export function openBox(c: Collection, random: () => number = Math.random): { collection: Collection; skin: SkinId } | null {
  const table = odds(c);
  if (!c.boxes || !table.length) return null;
  let roll = random();
  const { rarity } = table.find((o) => (roll -= o.chance) < 0) ?? table[table.length - 1];
  const pool = missing(c).filter((id) => SKINS[id].rarity === rarity);
  const skin = pool[Math.min(pool.length - 1, Math.floor(random() * pool.length))];
  return { collection: { ...c, boxes: c.boxes - 1, owned: [...c.owned, skin] }, skin };
}

/** Keeps every valid field; a damaged file never costs more than the damaged part. */
export function parseCollection(json: string | null): Collection {
  const fresh = newCollection();
  let raw: Record<string, unknown> = {};
  try { raw = Object(JSON.parse(json ?? '')); } catch { return fresh; }
  const whole = (n: unknown, max: number, otherwise: number) => (Number.isInteger(n) && (n as number) >= 0 ? Math.min(max, n as number) : otherwise);
  const owned = [...new Set([DEFAULT_SKIN, ...(Array.isArray(raw.owned) ? raw.owned.filter(isSkin) : [])])];
  const c: Collection = { owned, worn: isSkin(raw.worn) && owned.includes(raw.worn) ? raw.worn : DEFAULT_SKIN, boxes: 0, points: whole(raw.points, BOX_PRICE - 1, 0) };
  c.boxes = whole(raw.boxes, missing(c).length, 0);
  return c;
}
