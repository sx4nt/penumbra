import { BISHOP, KING, KNIGHT, PAWN, QUEEN, ROOK, type PieceType } from '../core/types';

/** One volume of a drawn figure, in units of its own sheet (200 wide, 280 high, standing on y = 270). */
export interface Part {
  d: string;
  /** Nothing in there: dark, until the turn lights it. */
  hollow?: true;
  /** How far in from the edge the volume keeps curving. */
  round?: number;
  /** Direction of the pencil, in radians. */
  angle?: number;
  /** Makes the whole part paler or darker. */
  bias?: number;
  /** Keeps only a slanted slice: top, bottom, and how much the left end drops. */
  band?: [number, number, number];
  dx?: number;
  turn?: number;
  zoom?: number;
  /** Lines drawn over the volume. */
  marks?: string[];
}

/** Puts the sheet in the 100x100 cell of the pieces. */
export const SHEET = { scale: 0.298, wide: 0.334, x: 50 - 100 * 0.334, y: 7.4 };

const egg = (x: number, y: number, rx: number, ry: number) => `M${x} ${y - ry} C${x + rx * 0.82} ${y - ry} ${x + rx * 1.1} ${y - ry * 0.3} ${x + rx} ${y + ry * 0.12} C${x + rx * 0.86} ${y + ry * 0.66} ${x + rx * 0.42} ${y + ry} ${x} ${y + ry} C${x - rx * 0.42} ${y + ry} ${x - rx * 0.86} ${y + ry * 0.66} ${x - rx} ${y + ry * 0.12} C${x - rx * 1.1} ${y - ry * 0.3} ${x - rx * 0.82} ${y - ry} ${x} ${y - ry} Z`;
const disc = (x: number, y: number, rx: number, ry = rx) => `M${x - rx} ${y} A${rx} ${ry} 0 1 0 ${x + rx} ${y} A${rx} ${ry} 0 1 0 ${x - rx} ${y} Z`;
const BUST = 'M26 268 C28 236 54 220 78 212 C84 204 85 194 83 176 L117 176 C115 194 116 204 122 212 C146 220 172 236 174 268 C140 280 60 280 26 268 Z';
const SLIM = 'M36 268 C38 242 62 226 82 216 C90 206 91 194 89 178 L111 178 C109 194 110 206 118 216 C138 226 162 242 164 268 C134 280 66 280 36 268 Z';
const HORSE = 'M48 268 C48 228 82 210 87 176 C76 186 62 187 52 195 C40 203 19 195 21 172 C25 148 48 132 58 104 L53 54 L78 76 L95 50 L106 80 C150 94 166 158 156 268 C124 280 80 280 48 268 Z';

export const FIGURES: Record<PieceType, Part[]> = {
  [KING]: [
    { d: BUST, round: 26, angle: 1.15 }, { d: 'M100 226 C112 226 115 240 106 246 L110 264 L90 264 L94 246 C85 240 88 226 100 226 Z', hollow: true },
    { d: disc(100, 85, 27, 6), hollow: true },
    { d: egg(100, 139, 39, 49), round: 38, angle: 0.95 },
    { d: 'M93.5 34 L94.5 23.5 L82 24.5 L82 9.5 L94.5 10.5 L93 -2 L107 -2 L105.5 10.5 L118 9.5 L118 24.5 L105.5 23.5 L106.5 34 Z', round: 5 },
    { d: 'M60 72 L48 34 L76 50 L100 28 L124 50 L152 34 L140 72 C122 82 78 82 60 72 Z', round: 13, angle: 1.3, marks: ['M58 63 C78 73 122 73 142 63'] },
  ],
  [QUEEN]: [
    { d: SLIM, round: 22, angle: 1.15 },
    { d: 'M66 112 C70 84 70 56 66 32 C80 42 88 56 91 68 C93 48 96 32 100 18 C104 32 107 48 109 68 C112 56 120 42 134 32 C130 56 130 84 134 112 C116 124 84 124 66 112 Z', round: 9, bias: -0.2, angle: 1.5, marks: ['M91 68 C90 82 90 92 91 104', 'M109 68 C110 82 110 92 109 104'] },
    { d: disc(100, 103, 26, 11), hollow: true }, { d: disc(100, 84, 12), round: 12 },
    { d: 'M100 192 C82 190 62 166 62 136 C62 108 55 82 38 60 C62 64 78 80 83 104 C89 114 111 114 117 104 C122 80 138 64 162 60 C145 82 138 108 138 136 C138 166 118 190 100 192 Z', round: 32, angle: 0.95 },
  ],
  [BISHOP]: [
    { d: 'M82 168 C80 204 48 224 38 268 C70 280 130 280 162 268 C152 224 120 204 118 168 Z', round: 24, angle: 1.35, marks: ['M86 192 C80 222 66 246 62 270', 'M114 192 C120 222 134 246 138 270', 'M100 200 L100 274'] },
    { d: 'M66 178 C80 164 120 164 134 178 C138 190 118 198 100 198 C82 198 62 190 66 178 Z', round: 12 },
    { d: disc(100, 15, 8.5), round: 8 },
    { d: 'M100 22 C130 54 148 90 142 124 C137 154 118 174 100 178 C82 174 63 154 58 124 C52 90 70 54 100 22 Z', round: 38, angle: 0.95 },
    { d: 'M128 62 L138 80 L88 130 L76 116 Z', hollow: true },
  ],
  [KNIGHT]: [
    { d: 'M100 150 L116 144 L118 262 L98 262 Z', hollow: true, zoom: 1.08 },
    { d: HORSE, band: [243, 340, 46], round: 20, angle: 1.2, zoom: 1.08 },
    { d: HORSE, band: [213, 236, 46], round: 20, dx: 5, angle: 1.0, zoom: 1.08 },
    { d: HORSE, band: [183, 206, 46], round: 20, dx: -4, angle: 1.2, zoom: 1.08 },
    { d: HORSE, band: [-60, 176, 46], round: 26, dx: 1, angle: 1.0, zoom: 1.08, marks: ['M98 88 C120 102 134 126 138 150'] },
  ],
  [ROOK]: [
    { d: 'M54 268 L65 112 L135 112 L146 268 C124 280 76 280 54 268 Z', round: 24, angle: 1.45, marks: ['M66 140 L82 142 M64 160 L72 161 M62 192 L70 193 M60 218 L70 221 M59 242 L84 246 M134 140 L118 142 M136 168 L128 169 M138 204 L130 205 M140 232 L122 236 M100 246 L100 258 M72 246 L71 260 M126 240 L128 258 M78 127 L78 141 M120 127 L120 141'] },
    { d: 'M44 116 L42 48 L67 48 L67 68 L88 68 L88 48 L112 48 L112 68 L133 68 L133 48 L158 48 L156 116 L140 128 L60 128 Z', round: 13, angle: 1.3, marks: ['M44 88 C76 94 124 94 156 88', 'M72 92 L72 112 M100 93 L100 114 M128 92 L128 112'] },
    { d: egg(100, 190, 33, 46), hollow: true }, { d: egg(100, 190, 25, 38), round: 25, angle: 0.95 },
  ],
  [PAWN]: [
    { zoom: 1.34, d: 'M46 268 C48 244 80 238 83 210 L117 210 C120 238 152 244 154 268 C130 279 70 279 46 268 Z', round: 20, angle: 1.2 },
    { zoom: 1.34, d: disc(100, 210, 17, 6.5), hollow: true },
    { zoom: 1.34, d: egg(102, 154, 34, 42), round: 50, turn: 0.14, angle: 0.95 },
  ],
};
