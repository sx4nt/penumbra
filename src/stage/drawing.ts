import type { PieceType } from '../core/types';
import { distanceField, blur } from './field';
import { FIGURES, SHEET, type Part } from './figures';

/** Resolution of the cell; higher than the sculpted pieces, because a pencil line is thin. */
export const DETAIL = 640;
const K = (DETAIL / 100) * SHEET.scale;
const KX = (DETAIL / 100) * SHEET.wide;
const N = DETAIL * DETAIL;
/** Where the sheet starts inside the cell, in pixels. */
const OX = (SHEET.x * DETAIL) / 100, OY = (SHEET.y * DETAIL) / 100;

/** Shades of gray of one side, from 0 (black) to 1, and the layers of strokes: turn, spacing, threshold. */
interface Look { low: number; high: number; line: number; stroke: number; edge: number; chalk: boolean; hatch: [number, number, number][] }
const CHARCOAL: Look = { low: 0.78, high: 0.965, line: 0.11, stroke: 0.14, edge: 2.2, chalk: false, hatch: [[0, 3.1, 0.47], [0.34, 3.4, 0.64], [-0.8, 3.6, 0.8]] };
const CHALK: Look = { low: 0.08, high: 0.26, line: 0.82, stroke: 0.86, edge: 2.6, chalk: true, hatch: [[0, 3.5, 0.67], [0.3, 4, 0.86]] };
const PIT = 0.03;

/** The part of the cell a volume takes up; working only there is what makes drawing fast. */
interface Box { x: number; y: number; w: number; h: number }
const WHOLE: Box = { x: 0, y: 0, w: DETAIL, h: DETAIL };

const LATTICE = Float32Array.from({ length: 65536 }, (_, i) => { const v = Math.sin(i * 12.9898) * 43758.5453; return v - Math.floor(v); });
const hash = (i: number, j: number, s: number) => LATTICE[(i + j * 157 + s * 7919) & 65535];
function noise(x: number, y: number, s: number) {
  const i = Math.floor(x), j = Math.floor(y);
  let u = x - i, v = y - j; u *= u * (3 - 2 * u); v *= v * (3 - 2 * v);
  return (hash(i, j, s) * (1 - u) + hash(i + 1, j, s) * u) * (1 - v) + (hash(i, j + 1, s) * (1 - u) + hash(i + 1, j + 1, s) * u) * v;
}
const clamp = (v: number) => Math.min(1, Math.max(0, v));
const gray = (v: number, a = 1) => { const b = Math.round(v * 255); return `rgba(${b},${b},${b},${a})`; };

function layer(box = WHOLE) {
  const c = document.createElement('canvas'); c.width = box.w; c.height = box.h;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.setTransform(KX, 0, 0, K, OX - box.x, OY - box.y);
  return g;
}
const read = (g: CanvasRenderingContext2D) => g.getImageData(0, 0, g.canvas.width, g.canvas.height).data;
/** Draws one canvas over another, pixel by pixel. */
const stamp = (to: CanvasRenderingContext2D, from: CanvasRenderingContext2D, box: Box, how: GlobalCompositeOperation = 'source-over') => {
  to.save(); to.resetTransform(); to.globalCompositeOperation = how; to.drawImage(from.canvas, box.x, box.y); to.restore();
};

function trace(g: CanvasRenderingContext2D, p: Part) {
  const z = p.zoom ?? 1;
  g.translate(100 * (1 - z), 270 * (1 - z)); g.scale(z, z); g.translate(p.dx ?? 0, 0);
  if (p.turn) { g.translate(100, 150); g.rotate(p.turn); g.translate(-100, -150); }
  if (p.band) {
    const [a, b, t] = p.band;
    g.beginPath(); g.moveTo(-20, a + t); g.lineTo(220, a - t); g.lineTo(220, b - t); g.lineTo(-20, b + t); g.clip();
  }
  g.fillStyle = '#fff'; g.fill(new Path2D(p.d));
  return g;
}

/** Finds where the part is by looking at a tiny version of it. */
function boxOf(p: Part): Box {
  const step = 8, n = DETAIL / step, c = document.createElement('canvas'); c.width = c.height = n;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.setTransform(KX / step, 0, 0, K / step, OX / step, OY / step);
  const a = read(trace(g, p));
  let x0 = n, y0 = n, x1 = 0, y1 = 0;
  for (let i = 0; i < n * n; i++) {
    if (!a[i * 4 + 3]) continue;
    const x = i % n, y = Math.floor(i / n);
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  // One extra cell all around: room for the blur and for what the tiny version missed.
  x0 = Math.max(0, x0 - 1); y0 = Math.max(0, y0 - 1); x1 = Math.min(n - 1, x1 + 1); y1 = Math.min(n - 1, y1 + 1);
  return { x: x0 * step, y: y0 * step, w: (x1 - x0 + 1) * step, h: (y1 - y0 + 1) * step };
}

/** How much light reaches each point of the part, as if it were solid and lit from the upper left. */
function volume(edge: Float32Array, round: number, { w }: Box) {
  const R = round * K, n = edge.length, light = new Float32Array(n);
  let h: Float32Array = new Float32Array(n);
  for (let i = 0; i < n; i++) { const e = Math.min(1, edge[i] / R); h[i] = Math.sqrt(1 - (1 - e) ** 2) * R * 0.9; }
  h = blur(blur(h, 3, w, n / w), 3, w, n / w);
  for (let i = w; i < n - w; i++) {
    if (edge[i] <= 0) continue;
    const nx = (h[i - 1] - h[i + 1]) / 2, ny = (h[i - w] - h[i + w]) / 2;
    light[i] = (0.59 - nx * 0.66 - ny * 0.46) / Math.hypot(nx, ny, 1);
  }
  return light;
}

function shade(p: Part, index: number, box: Box, edge: Float32Array, light: Float32Array, look: Look, random: () => number) {
  const g = layer(box), { w, h } = box, img = g.createImageData(w, h), out = img.data, tone = new Float32Array(w * h);
  const lift = (p.bias ?? 0) + (look.chalk && (p.round ?? 0) >= 25 ? 0.11 : 0);
  for (let i = 0; i < w * h; i++) {
    if (edge[i] <= 0) continue;
    const x = (box.x + (i % w)) / K, y = (box.y + Math.floor(i / w)) / K;
    tone[i] = clamp(light[i] + lift + (noise(x / 15, y / 15, index) - 0.5) * 0.16);
    // The outline is drawn twice, and the two passes never quite agree.
    const pass = (q: number, wander: number, width: number) =>
      (1 - clamp(edge[i] + (noise(x / 10, y / 10, q * 9 + index) - 0.5) * wander * K - width * K * 0.8)) * (0.78 + 0.3 * noise(x, y, q));
    const ink = Math.min(1, Math.max(pass(1, 0.9, look.edge), pass(2, 2.3, look.edge - 1.3) * 0.6));
    const ground = look.low + (look.high - look.low) * clamp(tone[i] * 1.1 - noise(x * 1.6, y * 1.6, 5) * 0.14 - noise(x / 3.5, y / 3.5, 6) * 0.1);
    out[i * 4] = out[i * 4 + 1] = out[i * 4 + 2] = (ground + (look.line - ground) * ink) * 255;
    out[i * 4 + 3] = Math.min(1, edge[i]) * 255;
  }
  g.putImageData(img, 0, 0);
  g.globalCompositeOperation = 'source-atop'; g.lineCap = 'round';

  const jitter = () => (random() - 0.5) * 1.1;
  // Middle of the box in sheet units, and how far a line has to go to cross it.
  const mx = (box.x + w / 2 - OX) / KX, my = (box.y + h / 2 - OY) / K, far = Math.hypot(w / KX, h / K) / 2;
  for (const [turn, gap, threshold] of look.hatch) {
    const a = (p.angle ?? 1) + turn, dx = Math.cos(a), dy = Math.sin(a);
    for (let o = -far; o < far; o += gap * (0.8 + random() * 0.4)) {
      const X = (t: number) => mx - dy * o + dx * t, Y = (t: number) => my + dx * o + dy * t;
      let from = NaN, reach = 0;
      for (let t = -far; t < far; t += 0.8) {
        const px = Math.round(X(t) * KX + OX) - box.x, i = (Math.round(Y(t) * K + OY) - box.y) * w + px;
        const want = px >= 0 && px < w && edge[i] > 0 ? (look.chalk ? tone[i] : 1 - tone[i]) : 0, drawing = from === from;
        const on = want > threshold + (drawing ? -0.03 : random() * 0.12);
        if (on && !drawing) { from = t; reach = 16 + random() * 26; }
        if (!drawing || (on && t - from <= reach)) continue;
        const n = t - from;
        if (n > 2) {
          g.beginPath(); g.moveTo(X(from) + jitter(), Y(from) + jitter());
          g.quadraticCurveTo(X(from + n / 2) - dy * n * 0.035 + jitter(), Y(from + n / 2) + dx * n * 0.035 + jitter(), X(t) + jitter(), Y(t) + jitter());
          g.strokeStyle = gray(look.stroke, 0.5 + random() * 0.4); g.lineWidth = 0.7 + random() * 0.7; g.stroke();
        }
        from = NaN; t += random() * 2;
      }
    }
  }
  g.strokeStyle = gray(look.line, 0.85);
  for (const d of p.marks ?? []) { g.lineWidth = 1.6; g.stroke(new Path2D(d)); }
  return g;
}

/** Draws the figure by hand, once for each side: R = charcoal on paper, G = chalk on charcoal, B = hollow, A = coverage. */
export function sketch(type: PieceType) {
  let seed = 77 + type;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const pale = layer(), dark = layer(), pit = layer();
  for (const [index, p] of FIGURES[type].entries()) {
    const box = boxOf(p), shape = trace(layer(box), p);
    if (p.hollow) {
      stamp(pit, shape, box);
      shape.globalCompositeOperation = 'source-in'; shape.resetTransform(); shape.fillStyle = gray(PIT); shape.fillRect(0, 0, box.w, box.h);
      stamp(pale, shape, box); stamp(dark, shape, box);
      continue;
    }
    stamp(pit, shape, box, 'destination-out');
    const alpha = read(shape), edge = distanceField((i) => alpha[i * 4 + 3] > 127, box.w, box.h), light = volume(edge, p.round ?? 16, box);
    stamp(pale, shade(p, index, box, edge, light, CHARCOAL, random), box); stamp(dark, shade(p, index, box, edge, light, CHALK, random), box);
  }
  const r = read(pale), g = read(dark), b = read(pit), pixels = new Uint8Array(N * 4), cover = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const k = i * 4;
    pixels[k] = r[k]; pixels[k + 1] = g[k]; pixels[k + 2] = b[k + 3]; pixels[k + 3] = r[k + 3];
    cover[i] = r[k + 3] / 255;
  }
  return { pixels, cover };
}
