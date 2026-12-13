/**
 * Games between levels, to anchor the ratings. Usage: node tests/arena.mjs <a> <b> <games> [pace]
 * <a> and <b> are indices into LEVELS or a partial JSON, to experiment: {"depth":2,"noise":60}
 */
import { LEVELS, chooseMove, type Level } from '../src/ai/levels';
import { Searcher } from '../src/ai/search';
import { Game } from '../src/core/game';

const parse = (s: string): Level => (s.startsWith('{') ? { ...LEVELS[2], key: s, ...JSON.parse(s) } : LEVELS[Number(s)]);

export function duel(specA: string, specB: string, games: number, pace = 1) {
  const a = parse(specA), b = parse(specB);
  let score = 0, w = 0, d = 0, l = 0;
  for (let i = 0; i < games; i++) {
    const g = new Game(), white = i % 2 ? b : a;
    const ids = [white, white === a ? b : a];
    const s = [new Searcher(), new Searcher()];
    const past: number[] = [];
    while (!g.outcome() && g.records.length < 240) {
      const c = g.turn, lv = ids[c];
      // `pace` < 1 shortens both sides' time; it distorts the levels that think up to the limit.
      const m = chooseMove(s[c], g.position.toFen(), lv, past, lv.timeMs * pace);
      past.push(g.position.lo, g.position.hi);
      g.play(m);
    }
    const o = g.outcome();
    const r = !o || o.winner === null ? 0.5 : ids[o.winner] === b ? 1 : 0;
    score += r; if (r === 1) w++; else if (r === 0) l++; else d++;
  }
  const p = Math.min(1 - 0.5 / games, Math.max(0.5 / games, score / games));
  return { pair: `${b.key} x ${a.key}`, w, d, l, diff: Math.round(-400 * Math.log10(1 / p - 1)) };
}
