import type { Rgb } from '../stage/palette';
import type { Form } from '../stage/silhouettes';

export type Rarity = 'common' | 'rare' | 'epic' | 'legendary';
/** What the surface of a piece is made of; each one is a pattern in the piece shader. */
export const SURFACES = ['plain', 'stone', 'wood', 'metal', 'marble', 'ice', 'prism', 'glass', 'magma', 'stars', 'collage', 'drawing'] as const;

export interface Material {
  surface: (typeof SURFACES)[number];
  color: Rgb;
  /** Strength of the highlights. */
  shine: number;
  /** Sharpness of the highlights. */
  gloss: number;
  /** Light caught by the edges. */
  rim: Rgb;
  /** Second color: grain, veins, reflections or embers, depending on the surface. */
  tone: Rgb;
  /** How present the pattern is, from 0 to 1. */
  depth: number;
}

export interface Skin {
  /** `null`: everyone starts with it. */
  rarity: Rarity | null;
  form: Form;
  /** Two colors that stand for it where there is no room for the real material. */
  swatch: readonly [string, string];
  /** White's pieces are always pale and Black's always dark: the skin never hides whose piece it is. */
  sides: readonly [Material, Material];
}

const plain = { surface: 'plain', gloss: 18, tone: [0, 0, 0], depth: 0 } as const;

export const SKINS = {
  original: {
    rarity: null, form: 'stencil', swatch: ['#ece4d2', '#8f8a7d'],
    sides: [
      { ...plain, color: [0.43, 0.385, 0.31], shine: 0.05, rim: [0.05, 0.05, 0.05] },
      { ...plain, color: [0.0075, 0.0082, 0.011], shine: 0.025, rim: [0.42, 0.47, 0.58] },
    ],
  },
  slate: {
    rarity: 'common', form: 'stencil', swatch: ['#c9d2d8', '#4d6170'],
    sides: [
      { surface: 'stone', color: [0.25, 0.275, 0.295], shine: 0.04, gloss: 12, rim: [0.04, 0.05, 0.06], tone: [0.07, 0.085, 0.10], depth: 0.8 },
      { surface: 'stone', color: [0.014, 0.021, 0.028], shine: 0.03, gloss: 12, rim: [0.26, 0.40, 0.54], tone: [0.052, 0.072, 0.092], depth: 0.6 },
    ],
  },
  terracotta: {
    rarity: 'common', form: 'stencil', swatch: ['#e8a878', '#8a3d26'],
    sides: [
      { surface: 'stone', color: [0.36, 0.165, 0.082], shine: 0.02, gloss: 8, rim: [0.06, 0.03, 0.02], tone: [0.42, 0.27, 0.17], depth: 0.55 },
      { surface: 'stone', color: [0.026, 0.008, 0.005], shine: 0.02, gloss: 8, rim: [0.56, 0.22, 0.12], tone: [0.060, 0.018, 0.010], depth: 0.5 },
    ],
  },
  walnut: {
    rarity: 'common', form: 'stencil', swatch: ['#dfb06a', '#6a4022'],
    sides: [
      { surface: 'wood', color: [0.37, 0.225, 0.105], shine: 0.05, gloss: 24, rim: [0.05, 0.03, 0.02], tone: [0.17, 0.078, 0.028], depth: 0.85 },
      { surface: 'wood', color: [0.034, 0.014, 0.007], shine: 0.06, gloss: 24, rim: [0.46, 0.29, 0.17], tone: [0.010, 0.004, 0.002], depth: 0.9 },
    ],
  },
  brass: {
    rarity: 'rare', form: 'stencil', swatch: ['#f3d46a', '#7d5c17'],
    sides: [
      { surface: 'metal', color: [0.22, 0.135, 0.032], shine: 0.16, gloss: 30, rim: [0.10, 0.065, 0.02], tone: [0.50, 0.32, 0.095], depth: 0.9 },
      { surface: 'metal', color: [0.013, 0.010, 0.007], shine: 0.22, gloss: 34, rim: [0.86, 0.52, 0.15], tone: [0.034, 0.022, 0.010], depth: 0.9 },
    ],
  },
  marble: {
    rarity: 'rare', form: 'stencil', swatch: ['#f4f1ea', '#b98a3a'],
    sides: [
      { surface: 'marble', color: [0.375, 0.365, 0.345], shine: 0.07, gloss: 46, rim: [0.03, 0.03, 0.03], tone: [0.055, 0.060, 0.072], depth: 0.95 },
      { surface: 'marble', color: [0.009, 0.010, 0.012], shine: 0.12, gloss: 46, rim: [0.42, 0.40, 0.36], tone: [0.46, 0.26, 0.06], depth: 0.7 },
    ],
  },
  frost: {
    rarity: 'rare', form: 'stencil', swatch: ['#d6f1fb', '#3f8fd0'],
    sides: [
      { surface: 'ice', color: [0.135, 0.225, 0.295], shine: 0.16, gloss: 60, rim: [0.06, 0.10, 0.14], tone: [0.34, 0.50, 0.62], depth: 0.8 },
      { surface: 'ice', color: [0.004, 0.018, 0.040], shine: 0.30, gloss: 60, rim: [0.24, 0.56, 0.92], tone: [0.05, 0.22, 0.46], depth: 0.8 },
    ],
  },
  prism: {
    rarity: 'epic', form: 'facet', swatch: ['#8ff0d0', '#c06af0'],
    sides: [
      { surface: 'prism', color: [0.27, 0.27, 0.30], shine: 0.14, gloss: 70, rim: [0.05, 0.05, 0.06], tone: [0.30, 0.30, 0.31], depth: 0.62 },
      { surface: 'prism', color: [0.010, 0.010, 0.016], shine: 0.36, gloss: 70, rim: [0.34, 0.32, 0.52], tone: [0.045, 0.045, 0.060], depth: 0.75 },
    ],
  },
  cathedral: {
    rarity: 'epic', form: 'gothic', swatch: ['#f0b657', '#8a3fc0'],
    sides: [
      { surface: 'glass', color: [0.30, 0.27, 0.22], shine: 0.10, gloss: 40, rim: [0.05, 0.04, 0.03], tone: [0.66, 0.34, 0.10], depth: 0.78 },
      { surface: 'glass', color: [0.010, 0.010, 0.014], shine: 0.20, gloss: 40, rim: [0.44, 0.38, 0.56], tone: [0.13, 0.022, 0.20], depth: 0.8 },
    ],
  },
  collage: {
    rarity: 'epic', form: 'cutout', swatch: ['#4a484b', '#121113'],
    sides: [
      { surface: 'collage', color: [0.43, 0.41, 0.37], shine: 0.01, gloss: 10, rim: [0, 0, 0], tone: [0.010, 0.010, 0.011], depth: 1 },
      { surface: 'collage', color: [0.005, 0.005, 0.006], shine: 0.01, gloss: 10, rim: [0, 0, 0], tone: [0.33, 0.315, 0.285], depth: 1 },
    ],
  },
  shades: {
    rarity: 'epic', form: 'drawn', swatch: ['#f2ecdf', '#8d877c'],
    sides: [
      { surface: 'drawing', color: [0.43, 0.415, 0.38], shine: 0.01, gloss: 10, rim: [0, 0, 0], tone: [0.010, 0.010, 0.011], depth: 1 },
      { surface: 'drawing', color: [0.010, 0.010, 0.012], shine: 0.01, gloss: 10, rim: [0, 0, 0], tone: [0.36, 0.35, 0.33], depth: 1 },
    ],
  },
  magma: {
    rarity: 'legendary', form: 'stencil', swatch: ['#ffb45a', '#c2260c'],
    sides: [
      { surface: 'magma', color: [0.25, 0.225, 0.21], shine: 0.03, gloss: 12, rim: [0.08, 0.03, 0.01], tone: [1.3, 0.28, 0.025], depth: 0.8 },
      { surface: 'magma', color: [0.008, 0.007, 0.008], shine: 0.05, gloss: 14, rim: [0.52, 0.14, 0.05], tone: [1.7, 0.22, 0.03], depth: 0.7 },
    ],
  },
  eclipse: {
    rarity: 'legendary', form: 'orbit', swatch: ['#ffdc8a', '#2a2350'],
    sides: [
      { surface: 'stars', color: [0.215, 0.20, 0.185], shine: 0.08, gloss: 30, rim: [1.25, 0.66, 0.10], tone: [1.2, 0.62, 0.10], depth: 0.45 },
      { surface: 'stars', color: [0.005, 0.006, 0.016], shine: 0.14, gloss: 34, rim: [0.95, 0.60, 0.16], tone: [1.2, 1.1, 0.95], depth: 1 },
    ],
  },
} as const satisfies Record<string, Skin>;

export type SkinId = keyof typeof SKINS;
export const SKIN_IDS = Object.keys(SKINS) as SkinId[];
export const DEFAULT_SKIN: SkinId = 'original';
export const isSkin = (v: unknown): v is SkinId => typeof v === 'string' && Object.hasOwn(SKINS, v);
/** A skin this version does not know, or rubbish from the network, becomes the original. */
export const knownSkin = (v: unknown): SkinId => (isSkin(v) ? v : DEFAULT_SKIN);

/** Light of each rarity, in the box and in the collection. */
export const RARITIES: Record<Rarity, { weight: number; ink: Rgb; color: string }> = {
  common: { weight: 60, ink: [1.0, 0.86, 0.62], color: '#d8cdb2' },
  rare: { weight: 28, ink: [0.16, 0.50, 1.0], color: '#6fa4ff' },
  epic: { weight: 9, ink: [0.62, 0.14, 1.0], color: '#b98cff' },
  legendary: { weight: 3, ink: [1.0, 0.55, 0.08], color: '#ffb04a' },
};
