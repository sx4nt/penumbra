import type { Position } from '../core/position';
import { KNIGHT_TARGETS, RAYS } from '../core/position';
import { BISHOP, KING, KNIGHT, PAWN, QUEEN, ROOK, WHITE, fileOf, rankOf } from '../core/types';

/** Piece values in centipawns, by type. */
export const VALUE = [0, 100, 320, 335, 500, 950, 0];

/** Weight of each piece in the middlegame → endgame transition (24 = full board). */
const PHASE = [0, 0, 1, 1, 2, 4, 0];

const centrality = (s: number) => 3.5 - Math.max(Math.abs(fileOf(s) - 3.5), Math.abs(rankOf(s) - 3.5));
const table = (fn: (file: number, rank: number, center: number) => number) =>
  Int16Array.from({ length: 64 }, (_, s) => Math.round(fn(fileOf(s), rankOf(s), centrality(s))));

/** Bonus per square, from White's side: [middlegame, endgame]. */
const PST: [Int16Array, Int16Array][] = [
  [table(() => 0), table(() => 0)],
  [
    table((f, r, c) => {
      const central = f === 3 || f === 4;
      return (r - 1) * 4 + (central ? c * 9 + (r >= 3 ? 8 : 0) : 0) + (central && r === 1 ? -16 : 0) + (f === 0 || f === 7 ? -6 : 0);
    }),
    table((_f, r) => [0, 0, 6, 14, 28, 52, 90, 0][r]),
  ],
  [table((_f, r, c) => c * 15 - 28 - (r === 0 ? 10 : 0)), table((_f, _r, c) => c * 11 - 22)],
  [table((f, r, c) => c * 8 - 10 - (r === 0 ? 10 : 0) + (r === 1 && (f === 1 || f === 6) ? 10 : 0)), table((_f, _r, c) => c * 6 - 9)],
  [table((f, r) => (r === 6 ? 18 : 0) + (r === 0 && f >= 2 && f <= 5 ? 7 : 0)), table((_f, r) => (r === 6 ? 14 : r * 1.5))],
  [table((_f, r, c) => c * 3 - 4 - (r > 1 && r < 5 ? 3 : 0)), table((_f, _r, c) => c * 12 - 18)],
  [
    table((f, r) => (r === 0 ? (f === 6 || f === 2 ? 32 : f === 1 || f === 7 ? 24 : f === 3 || f === 5 ? -8 : 4) : -22 * r)),
    table((_f, _r, c) => c * 16 - 26),
  ],
];

const PASSED = [0, 6, 12, 24, 44, 76, 120, 0];

const pawns = [new Int8Array(10), new Int8Array(10)];
/** Rearmost pawn on each file, counted from its own side (8 = none). */
const rear = [new Int8Array(10), new Int8Array(10)];

/** Static evaluation, in centipawns, from the side to move. */
export function evaluate(pos: Position): number {
  const b = pos.board;
  let mg = 0, eg = 0, phase = 0;
  const bishops = [0, 0];
  for (const c of [0, 1]) { pawns[c].fill(0); rear[c].fill(8); }

  for (let s = 0; s < 64; s++) {
    if ((b[s] & 7) !== PAWN) continue;
    const c = b[s] >> 3, f = (s & 7) + 1, r = c ? 7 - (s >> 3) : s >> 3;
    pawns[c][f]++;
    if (r < rear[c][f]) rear[c][f] = r;
  }

  for (let s = 0; s < 64; s++) {
    const p = b[s];
    if (!p) continue;
    const t = p & 7, c = p >> 3, sign = c === WHITE ? 1 : -1;
    const own = c === WHITE ? s : s ^ 56;
    const f = (s & 7) + 1;
    let m = VALUE[t] + PST[t][0][own], e = VALUE[t] + PST[t][1][own];
    phase += PHASE[t];
    if (t === PAWN) {
      const r = own >> 3, foe = c ^ 1;
      if (pawns[c][f] > 1) { m -= 10; e -= 16; }
      if (!pawns[c][f - 1] && !pawns[c][f + 1]) { m -= 12; e -= 14; }
      // Passed: no enemy pawn ahead on its own file or the neighbouring ones.
      if (7 - rear[foe][f - 1] <= r && 7 - rear[foe][f] <= r && 7 - rear[foe][f + 1] <= r) { m += PASSED[r] >> 1; e += PASSED[r]; }
    } else if (t === KNIGHT) {
      let n = 0;
      for (const q of KNIGHT_TARGETS[s]) if (!b[q] || b[q] >> 3 !== c) n++;
      m += (n - 4) * 4; e += (n - 4) * 4;
    } else if (t !== KING) {
      let n = 0;
      for (let d = t === BISHOP ? 4 : 0, end = t === ROOK ? 4 : 8; d < end; d++) {
        for (const q of RAYS[s][d]) { if (b[q]) { if (b[q] >> 3 !== c) n++; break; } n++; }
      }
      if (t === BISHOP) { bishops[c]++; m += (n - 6) * 4; e += (n - 6) * 5; }
      else if (t === ROOK) {
        m += (n - 7) * 2; e += (n - 7) * 4;
        if (!pawns[c][f]) m += pawns[c ^ 1][f] ? 10 : 22;
      } else if (t === QUEEN) { m += n - 12; e += (n - 12) * 2; }
    } else if ((own >> 3) <= 1) {
      // Pawn shield in front of the king.
      for (let k = f - 1; k <= f + 1; k++) if (k >= 1 && k <= 8) m -= pawns[c][k] ? (rear[c][k] > 2 ? 8 : 0) : 20;
    }
    mg += sign * m; eg += sign * e;
  }
  for (const c of [0, 1]) if (bishops[c] > 1) { mg += c ? -28 : 28; eg += c ? -42 : 42; }

  phase = Math.min(24, phase);
  // In won endgames without pawns, drives the enemy king to the edge and brings ours closer.
  if (phase <= 8 && Math.abs(eg) > 350) {
    const win = eg > 0 ? 0 : 1, w = pos.kings[win], l = pos.kings[win ^ 1];
    const gap = Math.max(Math.abs(fileOf(w) - fileOf(l)), Math.abs(rankOf(w) - rankOf(l)));
    eg += (win ? -1 : 1) * ((3 - centrality(l)) * 14 + (7 - gap) * 7);
  }
  const score = Math.round((mg * phase + eg * (24 - phase)) / 24);
  return (pos.side === WHITE ? score : -score) + 10;
}
