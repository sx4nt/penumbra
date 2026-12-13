import { FIGURES, SHEET } from './figures';
import { BISHOP, KING, KNIGHT, PAWN, QUEEN, ROOK, type PieceType } from '../core/types';

/**
 * Pieces drawn in a 100x100 cell.
 * `body` is the silhouette; `cuts` are the cuts the light passes through.
 */
interface Shape { body: string[]; discs?: [number, number, number][]; cuts: { d: string; w: number }[] }
export type Form = 'stencil' | 'facet' | 'gothic' | 'orbit' | 'cutout' | 'drawn';

const BASE = 'M28 79 L72 79 L76 89 L24 89 Z';
const BASE_CUT = { d: 'M34 78.4 L66 78.4', w: 2.8 };
const SKIRT = 'M37 62 L63 62 C61.5 69 63 74 67 79 L33 79 C37 74 38.5 69 37 62 Z';

const STENCIL: Record<PieceType, Shape> = {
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

/** Cut like gems: only straight edges. */
const GEM_BASE = 'M30 78 L70 78 L77 89 L23 89 Z';
const GEM_SKIRT = 'M36 61 L64 61 L69 79 L31 79 Z';
const GEM_CUT = { d: 'M33 79 L67 79', w: 2.2 };
const FACET: Record<PieceType, Shape> = {
  [PAWN]: {
    body: ['M50 25 L62 32 L62 45 L50 52 L38 45 L38 32 Z', 'M44 50 L56 50 L66 79 L34 79 Z', GEM_BASE],
    cuts: [{ d: 'M38.5 33 L50 39.5 L61.5 33', w: 2 }, { d: 'M50 39.5 L50 72', w: 2.2 }, GEM_CUT],
  },
  [KNIGHT]: {
    body: ['M36 79 L40 64 L51 52 L40 55 L31 63 L22 55 L35 33 L36 16 L48 26 L65 34 L75 55 L69 79 Z', GEM_BASE],
    cuts: [{ d: 'M36.5 42 L45 36.5', w: 3 }, { d: 'M50 33 L64 52 L59 72', w: 2.8 }, GEM_CUT],
  },
  [BISHOP]: {
    body: ['M50 10 L67 39 L59 60 L41 60 L33 39 Z', 'M41 59 L59 59 L66 79 L34 79 Z', GEM_BASE],
    cuts: [{ d: 'M62.5 29 L47 48', w: 3.4 }, { d: 'M40 60 L60 60', w: 2.2 }, GEM_CUT],
  },
  [ROOK]: {
    body: ['M27 19 L40 19 L40 28 L45 28 L45 19 L55 19 L55 28 L60 28 L60 19 L73 19 L73 35 L63 46 L37 46 L27 35 Z', 'M38 45 L62 45 L69 79 L31 79 Z', GEM_BASE],
    cuts: [{ d: 'M37 45.5 L63 45.5', w: 2.4 }, { d: 'M50 52 L50 72', w: 3.2 }, GEM_CUT],
  },
  [QUEEN]: {
    body: ['M21 27 L36 43 L36.5 17 L46 37 L50 11 L54 37 L63.5 17 L64 43 L79 27 L67 62 L33 62 Z', GEM_SKIRT, GEM_BASE],
    cuts: [{ d: 'M36 56.5 L64 56.5', w: 2.8 }, { d: 'M50 64 L50 74', w: 2.8 }, GEM_CUT],
  },
  [KING]: {
    body: ['M45 7 L55 7 L53 13.5 L61 12 L61 22 L53 20.5 L54.5 30 L45.5 30 L47 20.5 L39 22 L39 12 L47 13.5 Z', 'M50 27 L76 36 L66 62 L34 62 L24 36 Z', GEM_SKIRT, GEM_BASE],
    cuts: [{ d: 'M50 34 L50 52', w: 3.2 }, { d: 'M36 57.5 L64 57.5', w: 2.6 }, GEM_CUT],
  },
};

/** Spires, stepped bases and lancet windows. */
const PLINTH = 'M31 78 L69 78 L69 83 L76 83 L76 89 L24 89 L24 83 L31 83 Z';
const BUTTRESS = 'M37 61 L63 61 L62 68 L68 79 L32 79 L38 68 Z';
const PLINTH_CUT = { d: 'M34 78.6 L66 78.6', w: 2.2 };
const GOTHIC: Record<PieceType, Shape> = {
  [PAWN]: {
    body: ['M50 22 C57 32 61 37 61 46 L61 53 L39 53 L39 46 C39 37 43 32 50 22 Z', 'M42 52 L58 52 L59 66 L66 79 L34 79 L41 66 Z', PLINTH],
    cuts: [{ d: 'M50 35 L50 48', w: 3.4 }, { d: 'M45.8 58 L45.8 73', w: 2.6 }, { d: 'M54.2 58 L54.2 73', w: 2.6 }, PLINTH_CUT],
  },
  [KNIGHT]: {
    body: ['M36 79 C36 66 47 60 48 50 C43 53 40 53 37 55 L30 61 C25 61 21 56 23 51 L34 34 L33 17 L42 26 L47 13 L53 26 L62 20 L62 32 L72 30 L68 42 L77 45 L71 54 L75 62 L69 68 L68 79 Z', PLINTH],
    cuts: [{ d: 'M36.5 41 L44 37', w: 3.2 }, { d: 'M52 37 C60 44 62 54 58 71', w: 3 }, PLINTH_CUT],
  },
  [BISHOP]: {
    body: ['M50 7 C52 16 67 30 67 44 C67 52 61 58 57 60 L43 60 C39 58 33 52 33 44 C33 30 48 16 50 7 Z', 'M39 59 L61 59 L61 65 L39 65 Z', 'M44 64 L56 64 L58 70 L66 79 L34 79 L42 70 Z', PLINTH],
    cuts: [{ d: 'M63.5 31 L48 49', w: 3.4 }, { d: 'M50 67.5 L50 75.5', w: 2.6 }, PLINTH_CUT],
  },
  [ROOK]: {
    body: ['M29 25 L34.5 13 L40 25 L40 31 L44.5 31 L44.5 25 L50 13 L55.5 25 L55.5 31 L60 31 L60 25 L65.5 13 L71 25 L71 40 L64 46 L36 46 L29 40 Z', 'M37 45 L63 45 L65 79 L35 79 Z', PLINTH],
    cuts: [{ d: 'M44.5 52 L44.5 73', w: 3 }, { d: 'M55.5 52 L55.5 73', w: 3 }, { d: 'M36 42.5 L64 42.5', w: 2.2 }, PLINTH_CUT],
  },
  [QUEEN]: {
    body: ['M26 30 L29.5 17 L35 34 L39 36 L41.5 13 L47 33 L50 7 L53 33 L58.5 13 L61 36 L65 34 L70.5 17 L74 30 L67 62 L33 62 Z', BUTTRESS, PLINTH],
    cuts: [{ d: 'M37 57 L63 57', w: 2.4 }, { d: 'M42 42 L42 52', w: 2.4 }, { d: 'M50 39 L50 52', w: 2.8 }, { d: 'M58 42 L58 52', w: 2.4 }, { d: 'M50 65.5 L50 75', w: 2.6 }, PLINTH_CUT],
  },
  [KING]: {
    body: ['M47.2 4 L52.8 4 L52.8 10.5 L59 10.5 L59 16.5 L52.8 16.5 L52.8 28 L47.2 28 L47.2 16.5 L41 16.5 L41 10.5 L47.2 10.5 Z', 'M50 25 C57 31 62 29 66 20 L73 33 C75 46 67 54 65 62 L35 62 C33 54 25 46 27 33 L34 20 C38 29 43 31 50 25 Z', BUTTRESS, PLINTH],
    cuts: [{ d: 'M50 33 L50 52', w: 3.2 }, { d: 'M40.5 39 L40.5 52', w: 2.4 }, { d: 'M59.5 39 L59.5 52', w: 2.4 }, { d: 'M36.5 57 L63.5 57', w: 2.4 }, { d: 'M50 65.5 L50 75', w: 2.6 }, PLINTH_CUT],
  },
};

/** Discs, rings and crescents. */
const ORB_BASE = 'M22 84 C22 79.5 35 77.5 50 77.5 C65 77.5 78 79.5 78 84 C78 88.5 65 90.5 50 90.5 C35 90.5 22 88.5 22 84 Z';
const ORB_CUT = { d: 'M31 82 C40 79.8 60 79.8 69 82', w: 2.2 };
const ORB_SKIRT = 'M38 60 L62 60 C61 69 63 74 68 80 L32 80 C37 74 39 69 38 60 Z';
const ORBIT: Record<PieceType, Shape> = {
  [PAWN]: {
    discs: [[50, 37, 14]],
    body: ['M43.5 48 C46 62 40 72 33 80 L67 80 C60 72 54 62 56.5 48 Z', ORB_BASE],
    cuts: [{ d: 'M52 45.5 A9 9 0 1 1 52 28.5', w: 3 }, ORB_CUT],
  },
  [KNIGHT]: {
    body: ['M35 80 C35 67 48 62 49.5 51 C45 54.5 41 54 37 57 C33 62 23 60 22.5 52 C22 46 31 41 35 33 C35 27 34 22 36 17 C40 19 43 22 46 25.5 C63 26 74 41 73 59 C72.5 67 70 74 68 80 Z', ORB_BASE],
    cuts: [{ d: 'M38 41.5 L42.5 41.5', w: 4.4 }, { d: 'M54 34 A25 25 0 0 1 58 70', w: 3.4 }, ORB_CUT],
  },
  [BISHOP]: {
    discs: [[50, 13.5, 5.2], [50, 39, 20]],
    body: ['M43 56 L57 56 C56 67 61 74 66 80 L34 80 C39 74 44 67 43 56 Z', ORB_BASE],
    cuts: [{ d: 'M66 27 A34 34 0 0 0 46 51', w: 3.6 }, ORB_CUT],
  },
  [ROOK]: {
    body: ['M27 18 L38 18 C38 28.5 45 28.5 45 18 L55 18 C55 28.5 62 28.5 62 18 L73 18 L73 35 C70 42 65 45 62 46.5 L38 46.5 C35 45 30 42 27 35 Z', 'M38 45.5 L62 45.5 C61 60 64 72 69 80 L31 80 C36 72 39 60 38 45.5 Z', ORB_BASE],
    cuts: [{ d: 'M52 53 A8.5 8.5 0 1 0 52 70', w: 3.2 }, { d: 'M36 43 L64 43', w: 2.2 }, ORB_CUT],
  },
  [QUEEN]: {
    discs: [[23.5, 31, 5], [35.5, 20.5, 5], [50, 15.5, 5.8], [64.5, 20.5, 5], [76.5, 31, 5]],
    body: ['M23.5 31 C30 38 35 40 37 45 C38 38 36 30 35.5 21 C40 30 44 36 46 42 C48 34 49 26 50 16 C51 26 52 34 54 42 C56 36 60 30 64.5 21 C64 30 62 38 63 45 C65 40 70 38 76.5 31 C74 44 68 52 66 62 L34 62 C32 52 26 44 23.5 31 Z', ORB_SKIRT, ORB_BASE],
    cuts: [{ d: 'M38 56.5 C45 59.5 55 59.5 62 56.5', w: 2.8 }, { d: 'M51.5 64 A5.5 5.5 0 1 0 51.5 75', w: 2.6 }, ORB_CUT],
  },
  [KING]: {
    discs: [[50, 44, 20.5]],
    body: ['M47 5 L53 5 L53 11 L59.5 11 L59.5 17 L53 17 L53 26 L47 26 L47 17 L40.5 17 L40.5 11 L47 11 Z', ORB_SKIRT, ORB_BASE],
    cuts: [{ d: 'M54 57 A14 14 0 1 1 54 31', w: 3.8 }, { d: 'M50 66 L50 75', w: 2.8 }, ORB_CUT],
  },
};

/**
 * Turned wood, as if photographed, printed and cut out with scissors. Here the cuts are lines of ink:
 * they separate the volumes, and the paper around the piece comes from `carve`.
 */
const TURNED_BASE = 'M27 88.5 C23.5 88 22.5 85.5 23 83 C23.5 80.5 26 79 28.5 78 C27.5 75.5 29 73.5 32 72.5 L68 72.5 C71 73.5 72.5 75.5 71.5 78 C74 79 76.5 80.5 77 83 C77.5 85.5 76.5 88 73 88.5 C60 91 40 91 27 88.5 Z';
const BASE_LINES = [{ d: 'M28 78 C40 81.6 60 81.6 72 78', w: 1.5 }, { d: 'M32.5 72.8 C42 75.4 58 75.4 67.5 72.8', w: 1.2 }];
const STEM = 'M42.5 49 L57.5 49 C57.8 60 61 67 68 73.5 L32 73.5 C39 67 42.2 60 42.5 49 Z';
const COLLAR = 'M36 52.6 C33 50.6 33.6 47.6 37 46.6 L63 46.6 C66.4 47.6 67 50.6 64 52.6 C58 55.4 42 55.4 36 52.6 Z';
const COLLAR_LINES = [{ d: 'M37 46.8 C43 48.8 57 48.8 63 46.8', w: 1.2 }, { d: 'M38 53.6 C44 55.6 56 55.6 62 53.6', w: 1.3 }];
const CUTOUT: Record<PieceType, Shape> = {
  [PAWN]: {
    discs: [[50, 33, 13]],
    body: [COLLAR, STEM, TURNED_BASE],
    cuts: [...COLLAR_LINES, ...BASE_LINES],
  },
  [KNIGHT]: {
    body: [
      'M34 73.5 C34 63 45 59.5 47.5 50.5 C43.5 52.5 40.5 52 37.5 54 C34.5 56 33 59.5 29 59.5 C24.5 59.5 22 55.5 23 51.5 C24 47.5 30 42.5 32.5 36 C33.6 33 34 30.5 35.5 28.5 L35 16.5 L43.5 23 L47.5 16.5 L51 24 C64 26 71.5 38 71.5 52 C71.5 61 69 67.5 66.5 73.5 Z',
      TURNED_BASE,
    ],
    cuts: [{ d: 'M36.6 36.6 L43 33.6', w: 2.4 }, { d: 'M27.4 53.8 L31 53.2', w: 1.8 }, { d: 'M51 28.5 C60.5 34 64.5 45 60 62', w: 1.6 }, { d: 'M57.5 31.5 L64 29.4 M61.6 38.5 L69 37.6 M63.4 46.5 L71 47', w: 1.3 }, ...BASE_LINES],
  },
  [BISHOP]: {
    discs: [[50, 13.6, 4.6]],
    body: ['M50 15.5 C59 23 65 31.5 63.4 39 C62.4 43.5 58.5 46 56 48 L44 48 C41.5 46 37.6 43.5 36.6 39 C35 31.5 41 23 50 15.5 Z', COLLAR, STEM, TURNED_BASE],
    cuts: [{ d: 'M60.5 25 L50.5 37.5', w: 2.8 }, { d: 'M45.8 17.6 C48 18.8 52 18.8 54.2 17.6', w: 1.1 }, ...COLLAR_LINES, ...BASE_LINES],
  },
  [ROOK]: {
    body: [
      'M30 17.5 L39.5 17.5 L40 24 L45 24.6 L45 17.5 L55 17.5 L55 24.6 L60 24 L60.5 17.5 L70 17.5 L69 32.5 C67.5 37 63.5 39.5 61.5 42 L38.5 42 C36.5 39.5 32.5 37 31 32.5 Z',
      'M39.5 41 L60.5 41 C60.5 55 63 66 68.5 73.5 L31.5 73.5 C37 66 39.5 55 39.5 41 Z', TURNED_BASE,
    ],
    cuts: [{ d: 'M31 30.5 C42 33.6 58 33.6 69 30.5', w: 1.3 }, { d: 'M38.5 41.4 C45 43.6 55 43.6 61.5 41.4', w: 1.5 }, ...BASE_LINES],
  },
  [QUEEN]: {
    discs: [[50, 12.4, 4.6], [28.5, 24.5, 3], [38.5, 18.5, 3], [61.5, 18.5, 3], [71.5, 24.5, 3]],
    body: ['M28.5 24.5 L36.5 31.5 L38.5 18.5 L45.6 29.5 L50 14 L54.4 29.5 L61.5 18.5 L63.5 31.5 L71.5 24.5 C69.5 35 64.5 41 62.5 48 L37.5 48 C35.5 41 30.5 35 28.5 24.5 Z', COLLAR, STEM, TURNED_BASE],
    cuts: [{ d: 'M34.4 37.4 C43 40.6 57 40.6 65.6 37.4', w: 1.3 }, ...COLLAR_LINES, ...BASE_LINES],
  },
  [KING]: {
    body: [
      'M46.4 13 L44.6 5.6 L55.4 5.6 L53.6 13 L61 11.4 L61 21.4 L53.6 19.8 L54.4 26 L45.6 26 L46.4 19.8 L39 21.4 L39 11.4 Z',
      'M50 23.4 C58.5 23.4 66.5 24.6 70.5 27.4 C68.5 35.5 64 41 62.5 48 L37.5 48 C36 41 31.5 35.5 29.5 27.4 C33.5 24.6 41.5 23.4 50 23.4 Z', COLLAR, STEM, TURNED_BASE,
    ],
    cuts: [{ d: 'M30.5 28.6 C42 32 58 32 69.5 28.6', w: 1.4 }, { d: 'M45.6 24.4 C48 25.4 52 25.4 54.4 24.4', w: 1.1 }, ...COLLAR_LINES, ...BASE_LINES],
  },
};

/** Takes the type no piece uses. It is the box a skin comes in, with slits for the light to leak through. */
export const BOX = 7;
const CRATE: Shape = {
  body: ['M14 22 L86 22 L86 39 L82 39 L82 85 L18 85 L18 39 L14 39 Z'],
  cuts: [
    { d: 'M14 39.5 L86 39.5', w: 2.8 }, { d: 'M34 47 L34 77', w: 3 }, { d: 'M42 47 L42 77', w: 3 }, { d: 'M50 47 L50 77', w: 3 },
    { d: 'M58 47 L58 77', w: 3 }, { d: 'M66 47 L66 77', w: 3 }, { d: 'M45 30.5 L55 30.5', w: 5 },
  ],
};

/** The drawn figures are not stencils; see `figures.ts`. */
const FORMS: Record<Exclude<Form, 'drawn'>, Record<PieceType, Shape>> = { stencil: STENCIL, facet: FACET, gothic: GOTHIC, orbit: ORBIT, cutout: CUTOUT };
export const shapeOf = (type: PieceType | typeof BOX, form: Form = 'stencil'): Shape => (type === BOX ? CRATE : FORMS[form === 'drawn' ? 'stencil' : form][type]);

export function tracePiece(ctx: CanvasRenderingContext2D, { body, discs = [] }: Shape) {
  for (const d of body) ctx.fill(new Path2D(d));
  for (const [x, y, r] of discs) { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); }
}

/** A drawn figure in two tones: each volume is cut out from the ones behind it. */
function figureSvg(type: PieceType, className: string) {
  const id = `cut-${type}-${Math.random().toString(36).slice(2, 8)}`, clips: string[] = [];
  const draw = (paint: (hollow?: true) => string) => `<g transform="translate(${SHEET.x} ${SHEET.y}) scale(${SHEET.wide} ${SHEET.scale})">${FIGURES[type].map((p, i) => {
    const z = p.zoom ?? 1, [a, b, t] = p.band ?? [0, 0, 0];
    if (p.band) clips[i] = `<clipPath id="${id}-${i}"><path d="M-20 ${a + t} L220 ${a - t} L220 ${b - t} L-20 ${b + t} Z"/></clipPath>`;
    return `<g transform="translate(${100 * (1 - z) + (p.dx ?? 0) * z} ${270 * (1 - z)}) scale(${z})"><path d="${p.d}" ${paint(p.hollow)}${p.band ? ` clip-path="url(#${id}-${i})"` : ''}/></g>`;
  }).join('')}</g>`;
  const mask = draw((hollow) => (hollow ? 'fill="#000"' : 'fill="#fff" stroke="#000" stroke-width="7"')), figure = draw(() => '');
  return `<svg class="${className}" viewBox="14 4 72 88" aria-hidden="true">${clips.join('')}<mask id="${id}">${mask}</mask><g fill="currentColor" mask="url(#${id})">${figure}</g></svg>`;
}

/** Flat version for the interface (captures, promotion, menus). */
export function pieceSvg(type: PieceType | typeof BOX, className = '', form: Form = 'stencil'): string {
  if (form === 'drawn' && type !== BOX) return figureSvg(type, className);
  const { body, discs = [], cuts } = shapeOf(type, form);
  const drawing = `${body.map((d) => `<path d="${d}"/>`).join('')}${discs.map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}"/>`).join('')}`;
  const paper = form === 'cutout' ? `<g fill="#efe9da" stroke="#efe9da" stroke-width="7" stroke-linejoin="bevel">${drawing}</g>` : '';
  const id = `cut-${type}-${Math.random().toString(36).slice(2, 8)}`;
  return `<svg class="${className}" viewBox="14 4 72 88" aria-hidden="true"><mask id="${id}"><rect width="100" height="100" fill="#fff"/>${
    cuts.map((c) => `<path d="${c.d}" stroke="#000" stroke-width="${c.w}" fill="none"/>`).join('')
  }</mask>${paper}<g fill="currentColor" mask="url(#${id})">${drawing}</g></svg>`;
}
