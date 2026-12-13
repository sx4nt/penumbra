import type { EndReason } from '../core/game';
import type { Color } from '../core/types';

export type Score = 0 | 0.5 | 1;
export interface RatedGame {
  date: string;
  opponent: string;
  opponentElo: number;
  color: Color;
  score: Score;
  reason: EndReason;
  before: number;
  after: number;
}
export interface Profile { rating: number; peak: number; wins: number; draws: number; losses: number; games: RatedGame[] }

export const START_RATING = 1000;
export const FLOOR = 100;
export const PROVISIONAL_GAMES = 30;
const KEEP = 200;

export const newProfile = (): Profile => ({ rating: START_RATING, peak: START_RATING, wins: 0, draws: 0, losses: 0, games: [] });
export const played = (p: Profile) => p.wins + p.draws + p.losses;

/** Expected score (0..1) of `a` against `b`. */
export const expected = (a: number, b: number) => 1 / (1 + 10 ** ((b - a) / 400));
export const kFactor = (games: number) => (games < PROVISIONAL_GAMES ? 40 : 20);

/** Rating change if the game ends with each result. */
export function stakes(p: Profile, opponentElo: number): { win: number; draw: number; loss: number } {
  const change = (s: Score) => Math.max(FLOOR, Math.round(p.rating + kFactor(played(p)) * (s - expected(p.rating, opponentElo)))) - p.rating;
  return { win: change(1), draw: change(0.5), loss: change(0) };
}

export function rate(p: Profile, g: Omit<RatedGame, 'before' | 'after'>): Profile {
  const s = stakes(p, g.opponentElo);
  const after = p.rating + (g.score === 1 ? s.win : g.score === 0 ? s.loss : s.draw);
  return {
    rating: after,
    peak: Math.max(p.peak, after),
    wins: p.wins + (g.score === 1 ? 1 : 0),
    draws: p.draws + (g.score === 0.5 ? 1 : 0),
    losses: p.losses + (g.score === 0 ? 1 : 0),
    games: [...p.games, { ...g, before: p.rating, after }].slice(-KEEP),
  };
}

/** Accepts only a sound profile; anything else becomes a new one. */
export function parseProfile(json: string | null): Profile {
  try {
    const p = JSON.parse(json ?? '') as Profile;
    const count = (n: unknown) => Number.isInteger(n) && (n as number) >= 0;
    const ok = Number.isFinite(p.rating) && p.rating >= FLOOR && Number.isFinite(p.peak) && [p.wins, p.draws, p.losses].every(count)
      && Array.isArray(p.games) && p.games.every((g) => g && [g.before, g.after, g.opponentElo].every(Number.isFinite) && [0, 0.5, 1].includes(g.score));
    return ok ? p : newProfile();
  } catch { return newProfile(); }
}
