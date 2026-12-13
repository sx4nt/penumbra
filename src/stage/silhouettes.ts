import { BISHOP, KING, KNIGHT, PAWN, QUEEN, ROOK, type PieceType } from '../core/types';

/**
 * Stencil pieces, drawn in a 100x100 cell.
 * `body` is the silhouette; `cuts` are the cuts the light passes through.
 */
interface Shape { body: string[]; discs?: [number, number, number][]; cuts: { d: string; w: number }[] }

const BASE = 'M28 79 L72 79 L76 89 L24 89 Z';
const BASE_CUT = { d: 'M34 78.4 L66 78.4', w: 2.8 };
const SKIRT = 'M37 62 L63 62 C61.5 69 63 74 67 79 L33 79 C37 74 38.5 69 37 62 Z';

export const SHAPES: Record<PieceType, Shape> = {
  [PAWN]: {
    discs: [[50, 39, 12.5]],
    body: ['M38 50 L62 50 L60 56 L40 56 Z', 'M44 55 C44 67 38 72 34 79 L66 79 C62 72 56 67 56 55 Z', BASE],
    cuts: [{ d: 'M50 60 L50 72', w: 3.2 }, BASE_CUT],
  },
  [KNIGHT]: {
    body: [
      'M35 79 C35 67 48 62 49.5 51 C45 54.5 41 53.5 37.5 56 L31 61.5 C25.5 61.5 21.5 56.5 23.5 51.5 L35.5 33.5 L35 19.5 L45.5 26.5 C62 26 73 40 72.5 59 C72.3 67 70 73 68 79 Z',
      BASE,
    ],
    cuts: [{ d: 'M37.5 40.5 L44.5 37', w: 3.4 }, { d: 'M54 35.5 C62.5 41 65.5 51 62.5 66', w: 3.2 }, BASE_CUT],
  },
  [BISHOP]: {
    discs: [[50, 17, 4.8]],
    body: [
      'M50 20 C61 29 67 39 65 48 C63.8 54 59 57 56 59 L44 59 C41 57 36.2 54 35 48 C33 39 39 29 50 20 Z',
      'M38.5 58 L61.5 58 L59.5 64 L40.5 64 Z',
      'M45 63 C45 71 38.5 74 35 79 L65 79 C61.5 74 55 71 55 63 Z', BASE,
    ],
    cuts: [{ d: 'M64 32 L50.5 47', w: 3.8 }, BASE_CUT],
  },
  [ROOK]: {
    body: [
      'M29 22 L39 22 L39 29.5 L45 29.5 L45 22 L55 22 L55 29.5 L61 29.5 L61 22 L71 22 L71 37 L64.5 43.5 L35.5 43.5 L29 37 Z',
      'M37 43 L63 43 L66.5 79 L33.5 79 Z', BASE,
    ],
    cuts: [{ d: 'M50 49 L50 68', w: 3.8 }, { d: 'M37 41.5 L63 41.5', w: 2.6 }, BASE_CUT],
  },
  [QUEEN]: {
    discs: [[26.5, 29, 4], [37.5, 21.5, 4], [50, 17.5, 4.4], [62.5, 21.5, 4], [73.5, 29, 4]],
    body: ['M26.5 29 L37 45 L37.5 22 L46 42.5 L50 18 L54 42.5 L62.5 22 L63 45 L73.5 29 L66 62.5 L34 62.5 Z', SKIRT, BASE],
    cuts: [{ d: 'M39 57.5 L61 57.5', w: 3 }, { d: 'M50 64.5 L50 73.5', w: 3 }, BASE_CUT],
  },
  [KING]: {
    body: [
      'M46.8 9 L53.2 9 L53.2 14.8 L59.5 14.8 L59.5 21.2 L53.2 21.2 L53.2 30 L46.8 30 L46.8 21.2 L40.5 21.2 L40.5 14.8 L46.8 14.8 Z',
      'M50 27.5 C60 27.5 74 30 74 43 C74 52 66 57 64 62.5 L36 62.5 C34 57 26 52 26 43 C26 30 40 27.5 50 27.5 Z',
      SKIRT, BASE,
    ],
    cuts: [{ d: 'M50 33.5 L50 51', w: 3.6 }, { d: 'M39 57.5 L61 57.5', w: 3 }, BASE_CUT],
  },
};

export function tracePiece(ctx: CanvasRenderingContext2D, type: PieceType) {
  const { body, discs = [] } = SHAPES[type];
  for (const d of body) ctx.fill(new Path2D(d));
  for (const [x, y, r] of discs) { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); }
}

/** Flat version for the interface (captures, promotion, menus). */
export function pieceSvg(type: PieceType, className = ''): string {
  const { body, discs = [], cuts } = SHAPES[type];
  const id = `cut-${type}-${Math.random().toString(36).slice(2, 8)}`;
  return `<svg class="${className}" viewBox="14 4 72 88" aria-hidden="true"><mask id="${id}"><rect width="100" height="100" fill="#fff"/>${
    cuts.map((c) => `<path d="${c.d}" stroke="#000" stroke-width="${c.w}" fill="none"/>`).join('')
  }</mask><g fill="currentColor" mask="url(#${id})">${body.map((d) => `<path d="${d}"/>`).join('')}${
    discs.map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}"/>`).join('')}</g></svg>`;
}
