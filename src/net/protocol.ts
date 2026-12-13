import type { EndReason, Outcome } from '../core/game';
import type { Color, PieceType, Square } from '../core/types';
import { t } from '../i18n';
import { knownSkin, type SkinId } from '../skins/catalog';
import type { TimeControl } from '../match/clock';

/**
 * Changes when two versions of the game stop understanding each other. The skin did not need it:
 * a version without skins ignores the field, and its absence means the original pieces.
 */
export const PROTOCOL = 1;

export interface WireMove { ply: number; from: Square; to: Square; promo: PieceType | 0; left: number | null }
/** The seat of someone who was already in the game and came back after a drop. */
export interface Seat { token: string; game: number; plies: number; left: number | null }

export type Message =
  | { t: 'hello'; v: number; name: string; skin: SkinId; seat: Seat | null }
  | { t: 'welcome'; name: string; skin: SkinId; token: string }
  | { t: 'refuse'; why: 'version' | 'busy' | 'gone' }
  | { t: 'start'; game: number; color: Color; time: TimeControl | null }
  | { t: 'resync'; plies: number; left: number | null }
  | ({ t: 'move' } & WireMove)
  | ({ t: 'end' } & Outcome)
  | { t: 'draw' } | { t: 'no-draw' } | { t: 'rematch' } | { t: 'bye' };

export interface Advert { id: string; name: string; port: number; v: number; color: Color | 'random'; time: TimeControl | null }
export type Found = Advert & { address: string };

const REMOTE_ENDS: EndReason[] = ['resign', 'timeout', 'timeout-material', 'agreement'];
const whole = (n: unknown, lo: number, hi: number): n is number => Number.isInteger(n) && (n as number) >= lo && (n as number) <= hi;
const isColor = (c: unknown): c is Color => c === 0 || c === 1;
const isText = (s: unknown, max: number): s is string => typeof s === 'string' && s.length > 0 && s.length <= max;
const isLeft = (n: unknown): n is number | null => n === null || (typeof n === 'number' && n >= 0 && n < 1e8);

/** A name without breaks or invisible characters, in a size that fits the panel. */
export function cleanName(s: unknown): string {
  return (typeof s === 'string' ? s : '').replace(/[\p{C}\p{Zl}\p{Zp}]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 16).trim() || t('common.player');
}

function parseTime(t: any): TimeControl | null | undefined {
  if (t === null) return null;
  return t && whole(t.baseMs, 1000, 3 * 3600e3) && whole(t.incrementMs, 0, 60e3) ? { baseMs: t.baseMs, incrementMs: t.incrementMs } : undefined;
}

/** Checks everything that comes from the network; returns only known fields, or `null`. */
export function parseMessage(raw: unknown): Message | null {
  const m = raw as any;
  if (!m || typeof m !== 'object') return null;
  switch (m.t) {
    case 'hello': {
      if (!whole(m.v, 0, 1e6)) return null;
      const s = m.seat;
      if (s !== null && !(s && isText(s.token, 64) && whole(s.game, 1, 1e6) && whole(s.plies, 0, 1e5) && isLeft(s.left))) return null;
      return { t: 'hello', v: m.v, name: cleanName(m.name), skin: knownSkin(m.skin), seat: s && { token: s.token, game: s.game, plies: s.plies, left: s.left } };
    }
    case 'welcome': return isText(m.token, 64) ? { t: 'welcome', name: cleanName(m.name), skin: knownSkin(m.skin), token: m.token } : null;
    case 'refuse': return ['version', 'busy', 'gone'].includes(m.why) ? { t: 'refuse', why: m.why } : null;
    case 'start': {
      const time = parseTime(m.time);
      return whole(m.game, 1, 1e6) && isColor(m.color) && time !== undefined ? { t: 'start', game: m.game, color: m.color, time } : null;
    }
    case 'resync': return whole(m.plies, 0, 1e5) && isLeft(m.left) ? { t: 'resync', plies: m.plies, left: m.left } : null;
    case 'move': return whole(m.ply, 0, 1e5) && whole(m.from, 0, 63) && whole(m.to, 0, 63) && [0, 2, 3, 4, 5].includes(m.promo) && isLeft(m.left)
      ? { t: 'move', ply: m.ply, from: m.from, to: m.to, promo: m.promo, left: m.left } : null;
    case 'end': return (m.winner === null || isColor(m.winner)) && REMOTE_ENDS.includes(m.reason) ? { t: 'end', winner: m.winner, reason: m.reason } : null;
    case 'draw': case 'no-draw': case 'rematch': case 'bye': return { t: m.t };
    default: return null;
  }
}

/** Games announced on the network; discards malformed announcements. */
export function parseFound(raw: unknown): Found[] {
  return (Array.isArray(raw) ? raw : []).flatMap((a: any) => {
    const time = parseTime(a?.time);
    const ok = a && isText(a.id, 64) && isText(a.address, 15) && whole(a.port, 1, 65535) && whole(a.v, 0, 1e6) && (isColor(a.color) || a.color === 'random') && time !== undefined;
    return ok ? [{ id: a.id, name: cleanName(a.name), address: a.address, port: a.port, v: a.v, color: a.color, time }] : [];
  });
}
