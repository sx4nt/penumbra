/** Development-only page: advances the stage by hand and builds contact sheets. */
import '@fontsource-variable/archivo';
import '@fontsource-variable/big-shoulders-stencil';
import { Game } from '../../src/core/game';
import { parseSquare, type PieceType } from '../../src/core/types';
import { Stage } from '../../src/stage/stage';

const host = document.getElementById('host')!;
const stage = await Stage.create(host);
let game = new Game();
const area = () => stage.setBoardArea({ x: 0, y: 0, width: host.clientWidth, height: host.clientHeight }, true);
stage.onResize = area; area();
stage.manual = true;
stage.onCue = (c) => (window as any).lab.cues.push(c.name);

const FPS = 60;
const frames = async (n: number) => { for (let i = 0; i < n; i++) { stage.step(1 / FPS); for (let k = 0; k < 8; k++) await Promise.resolve(); } };
const rules = { canGrab: () => false, targets: () => [], attempt: () => {}, withdraw: () => false, rival: () => null, canSketch: () => true };

async function sheet(seconds: number[], cols = 4, scale = 0.5) {
  const src = host.querySelector('canvas')!;
  const w = Math.round(src.width * scale), h = Math.round(src.height * scale);
  const out = document.createElement('canvas');
  out.width = w * Math.min(cols, seconds.length); out.height = h * Math.ceil(seconds.length / cols);
  const g = out.getContext('2d')!;
  g.font = '14px monospace';
  let at = 0;
  for (let i = 0; i < seconds.length; i++) {
    const target = Math.round(seconds[i] * FPS);
    await frames(Math.max(1, target - at)); at = Math.max(at + 1, target);
    const x = (i % cols) * w, y = Math.floor(i / cols) * h;
    g.drawImage(src, x, y, w, h);
    g.fillStyle = '#ff0'; g.fillText(seconds[i].toFixed(2), x + 6, y + 16);
  }
  return out.toDataURL('image/png');
}

const move = (u: string) => {
  const m = game.find(parseSquare(u), parseSquare(u.slice(2)), (u[4] ? '  nbrq'.indexOf(u[4]) : 0) as PieceType)!;
  return game.play(m);
};

(window as any).lab = {
  stage, cues: [] as string[], frames, sheet, move,
  get game() { return game; },
  async load(fen?: string, flipped = false, settle = 150) {
    game = new Game(fen);
    void stage.startGame(game.position.board, game.turn, flipped, rules);
    await frames(settle);
  },
  play(u: string) { void stage.playMove(move(u)); },
  mate(u: string) { const r = move(u); void stage.playMove(r).then(() => stage.finale(game.outcome()!, r)); },
};
(window as any).ready = true;
