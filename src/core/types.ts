/** Squares 0..63: a1 = 0, h1 = 7, a8 = 56. Pieces: type 1..6, black adds 8. */
export type Color = 0 | 1;
export const WHITE: Color = 0;
export const BLACK: Color = 1;

export const PAWN = 1;
export const KNIGHT = 2;
export const BISHOP = 3;
export const ROOK = 4;
export const QUEEN = 5;
export const KING = 6;
export type PieceType = 1 | 2 | 3 | 4 | 5 | 6;
export type Piece = number;
export type Square = number;

export const typeOf = (p: Piece) => (p & 7) as PieceType;
export const colorOf = (p: Piece) => (p >> 3) as Color;
export const makePiece = (c: Color, t: PieceType): Piece => t | (c << 3);
export const other = (c: Color) => (c ^ 1) as Color;
export const fileOf = (s: Square) => s & 7;
export const rankOf = (s: Square) => s >> 3;
export const squareAt = (file: number, rank: number): Square => rank * 8 + file;
export const squareName = (s: Square) => 'abcdefgh'[fileOf(s)] + (rankOf(s) + 1);
export const parseSquare = (n: string): Square => squareAt(n.charCodeAt(0) - 97, Number(n[1]) - 1);

/** Packed move: origin | destination<<6 | promotion<<12 | flags<<15. */
export type Move = number;
export const FLAG_CAPTURE = 1;
export const FLAG_EP = 2;
export const FLAG_CASTLE = 4;
export const FLAG_DOUBLE = 8;
export const packMove = (from: Square, to: Square, promo = 0, flags = 0): Move =>
  from | (to << 6) | (promo << 12) | (flags << 15);
export const moveFrom = (m: Move): Square => m & 63;
export const moveTo = (m: Move): Square => (m >> 6) & 63;
export const movePromo = (m: Move) => ((m >> 12) & 7) as PieceType | 0;
export const moveFlags = (m: Move) => m >> 15;
export const moveName = (m: Move) =>
  squareName(moveFrom(m)) + squareName(moveTo(m)) + (movePromo(m) ? '  nbrq'[movePromo(m)] : '');
