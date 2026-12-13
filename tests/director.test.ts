import { describe, expect, it } from 'vitest';
import { Game } from '../src/core/game';
import { parseSquare, type Piece } from '../src/core/types';
import { Director, type StageSet } from '../src/stage/director';
import { Orientation } from '../src/stage/geometry';
import { Pose } from '../src/stage/pose';
import { Timeline } from '../src/stage/timeline';

class FakeView extends Pose { constructor(readonly piece: Piece) { super(); } }

/** The stage without graphics: everything that only draws answers anything. */
function rig() {
  const mute: any = new Proxy(() => mute, { get: (_, k) => (k === 'then' ? undefined : k === Symbol.toPrimitive ? () => 0 : mute), set: () => true, apply: () => mute });
  const views = new Set<FakeView>();
  const timeline = new Timeline(), orientation = new Orientation();
  const pieces = {
    views, setTurn() {}, toFront() {}, clear() { views.clear(); },
    add(p: Piece, x: number, y: number) { const v = new FakeView(p); v.place(x, y); views.add(v); return v; },
    remove(v: FakeView) { views.delete(v); }, shatter(v: FakeView) { views.delete(v); },
  };
  const director = new Director({ timeline, orientation, pieces, camera: mute, climate: mute, lights: mute, fx: mute, board: mute, pipeline: { invert: {} }, cue() {} } as unknown as StageSet);
  const run = async (seconds: number, fps = 60) => { for (let i = 0; i < seconds * fps; i++) { timeline.advance(1 / fps); for (let k = 0; k < 12; k++) await Promise.resolve(); } };
  /** Pieces drawn away from the square where the rules say they are. */
  const misplaced = (board: ArrayLike<Piece>) => {
    const out: string[] = [];
    for (let s = 0; s < 64; s++) {
      const v = director.at.get(s) as FakeView | undefined, c = orientation.center(s);
      if ((v?.piece ?? 0) !== board[s]) out.push(`${s}: ${v?.piece ?? 0} instead of ${board[s]}`);
      else if (v && (Math.hypot(v.x + v.sway - c.x, v.y - c.y) > 0.01 || v.height || v.angle)) out.push(`${s}: drawn at ${v.x},${v.y}`);
    }
    if (views.size !== director.at.size) out.push(`${views.size} drawn, ${director.at.size} known`);
    return out;
  };
  return { director, timeline, orientation, run, misplaced };
}

describe('staging', () => {
  it('a king that steps out of check lands on its new square, however soon it moves', async () => {
    for (let ms = 0; ms <= 1200; ms += 50) {
      const { director, run, misplaced } = rig();
      const game = new Game();
      const play = (u: string) => director.move(game.play(game.find(parseSquare(u), parseSquare(u.slice(2)))!), false);
      director.set(game.position.board, 0);
      for (const u of ['e2e4', 'e7e5', 'f1c4', 'a7a6']) { void play(u); await run(1.5); }
      void play('c4f7');
      await run(0.6 + ms / 1000);
      void play('e8f7');
      await run(2.5);
      expect(misplaced(game.position.board), `king moved ${ms} ms after the blow`).toEqual([]);
    }
  });

  it('a piece put back by hand does not pull away the move that follows', async () => {
    const { director, orientation, run, misplaced } = rig();
    const game = new Game();
    director.set(game.position.board, 0);
    const e2 = parseSquare('e2'), v = director.at.get(e2)!;
    v.place(120, -40);
    void director.glide(v, orientation.center(e2), 0.5, 0);
    await run(0.1);
    void director.move(game.play(game.find(e2, parseSquare('e4'))!), false);
    await run(1.5);
    expect(misplaced(game.position.board)).toEqual([]);
  });

  it('random games at any pace end with every piece where the rules say', async () => {
    let seed = 7;
    const random = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    for (let g = 0; g < 6; g++) {
      const { director, run, misplaced } = rig();
      const game = new Game();
      director.set(game.position.board, 0);
      let queue: Promise<unknown> = Promise.resolve();
      for (let i = 0; i < 120 && !game.outcome(); i++) {
        const moves = game.position.legalMoves();
        // Prefers moves that give check: that is where kings hurry.
        const checks = moves.filter((m) => { game.position.make(m); const c = game.position.inCheck(); game.position.unmake(); return c; });
        const list = checks.length && random() < 0.7 ? checks : moves;
        const r = game.play(list[Math.floor(random() * list.length)]);
        queue = queue.then(() => director.move(r, false));
        await run(0.1 + random() * 1.1);
      }
      await run(30);
      expect(misplaced(game.position.board)).toEqual([]);
    }
  });

  it('after the final scene, looking back stands the king up again', async () => {
    const { director, run, misplaced } = rig();
    const game = new Game();
    director.set(game.position.board, 0);
    for (const u of ['f2f3', 'e7e5', 'g2g4', 'd8h4']) { void director.move(game.play(game.find(parseSquare(u), parseSquare(u.slice(2)))!), false); await run(1.5); }
    void director.finale(game.outcome()!, game.last); await run(8);
    expect(director.at.get(parseSquare('e1'))!.angle).not.toBe(0);
    void director.reconcile(game.at(2).board, 0); await run(1);
    expect(misplaced(game.at(2).board)).toEqual([]);
  });
});
