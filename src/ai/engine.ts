import type { Move } from '../core/types';
import type { MoveSource, TurnContext } from '../match/match';
import type { Grade } from './grade';
import { LEVELS } from './levels';
import type { Request, Response } from './worker';

type Ask = Request extends infer R ? (R extends { id: number } ? Omit<R, 'id'> : never) : never;

/** Talks to the AI in a parallel process; cancelling tears it down and starts another. */
class Engine {
  private worker: Worker | null = null;
  private next = 1;
  private readonly pending = new Map<number, { resolve: (r: Response) => void; reject: (e: Error) => void }>();

  ask(request: Ask): Promise<Response> {
    const id = this.next++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ensure().postMessage({ ...request, id });
    });
  }

  private ensure(): Worker {
    if (this.worker) return this.worker;
    const w = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    w.onmessage = ({ data }: MessageEvent<Response>) => { this.pending.get(data.id)?.resolve(data); this.pending.delete(data.id); };
    w.onerror = (e) => {
      const error = new Error(e.message || 'A IA falhou');
      for (const p of this.pending.values()) p.reject(error);
      this.pending.clear();
      this.drop();
    };
    return (this.worker = w);
  }

  private drop() { this.worker?.terminate(); this.worker = null; }
  cancel() { if (this.pending.size) { this.pending.clear(); this.drop(); } }
  dispose() { this.pending.clear(); this.drop(); }
}

export class ComputerSource implements MoveSource {
  readonly kind = 'computer';
  private readonly engine = new Engine();

  /** `pace` lets the presentation finish before the answer; it does not delay the calculation. */
  constructor(private readonly level: number, private readonly pace: () => Promise<unknown>) {}

  async request(t: TurnContext): Promise<Move> {
    const full = LEVELS[this.level].timeMs;
    const timeMs = t.remainingMs === null ? full : Math.max(30, Math.min(full, t.remainingMs / 28 + t.incrementMs * 0.5));
    const [r] = await Promise.all([this.engine.ask({ kind: 'move', fen: t.fen, past: t.past, level: this.level, timeMs }), this.pace()]);
    return (r as { move: Move }).move;
  }
  cancel() { this.engine.cancel(); }
  dispose() { this.engine.dispose(); }
}

/** Judges moves without competing for the opponent AI's process. */
export class Judge {
  private readonly engine = new Engine();
  async brilliant(fen: string, past: readonly number[], move: Move): Promise<boolean> {
    try { return ((await this.engine.ask({ kind: 'judge', fen, past, move })) as { brilliant: boolean }).brilliant; } catch { return false; }
  }
  async grade(fen: string, past: readonly number[], move: Move): Promise<Grade | null> {
    try { return ((await this.engine.ask({ kind: 'grade', fen, past, move })) as { grade: Grade | null }).grade; } catch { return null; }
  }
  cancel() { this.engine.cancel(); }
  dispose() { this.engine.dispose(); }
}
