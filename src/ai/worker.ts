import type { Move } from '../core/types';
import { grade, type Grade } from './grade';
import { isBrilliant } from './judge';
import { LEVELS, chooseMove } from './levels';
import { Searcher } from './search';

export type Request =
  | { id: number; kind: 'move'; fen: string; past: readonly number[]; level: number; timeMs: number }
  | { id: number; kind: 'judge' | 'grade'; fen: string; past: readonly number[]; move: Move };
export type Response = { id: number; move: Move } | { id: number; brilliant: boolean } | { id: number; grade: Grade | null };

const scope = self as unknown as DedicatedWorkerGlobalScope;
const searcher = new Searcher();

scope.onmessage = ({ data }: MessageEvent<Request>) => {
  const reply = (r: Response) => scope.postMessage(r);
  if (data.kind === 'move') reply({ id: data.id, move: chooseMove(searcher, data.fen, LEVELS[data.level], data.past, data.timeMs) });
  else if (data.kind === 'grade') reply({ id: data.id, grade: grade(searcher, data.fen, data.move, data.past) });
  else reply({ id: data.id, brilliant: isBrilliant(searcher, data.fen, data.move, data.past) });
};
