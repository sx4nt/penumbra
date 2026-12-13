import { BufferImageSource } from 'pixi.js';
import type { PieceType } from '../core/types';
import { DETAIL, sketch } from './drawing';
import { SIZE, blur, distanceField } from './field';
import { shapeOf, tracePiece, type BOX, type Form } from './silhouettes';

const PX = SIZE / 100;

export interface Relief {
  /** RG = normal, B = stencil cut, A = coverage. In cutouts B is the depth into the print (see `paste`). */
  source: BufferImageSource;
  /** R = blurred shadow. */
  shadow: BufferImageSource;
  covers(u: number, v: number): boolean;
}

function canvas(scale = 1) {
  const c = document.createElement('canvas');
  c.width = c.height = SIZE;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.scale(PX, PX);
  // Shrinks toward the foot of the piece.
  ctx.translate(50 * (1 - scale), 88 * (1 - scale));
  ctx.scale(scale, scale);
  ctx.fillStyle = ctx.strokeStyle = '#fff';
  return ctx;
}

const alphaOf = (ctx: CanvasRenderingContext2D) => {
  const data = ctx.getImageData(0, 0, SIZE, SIZE).data;
  return Float32Array.from({ length: SIZE * SIZE }, (_, i) => data[i * 4 + 3] / 255);
};

/** Width of the paper left around a cutout, in cell units, before the scissors wander. */
const MARGIN = 3.7;
/** How many cell units the blue channel of a cutout covers on each side of the outline. */
const DEPTH = 8;

/** Lattice noise joined by straight lines: the scissors cut in short strokes. */
function snips(x: number, y: number, seed: number) {
  const at = (i: number, j: number) => { const s = Math.sin(i * 127.1 + j * 311.7 + seed * 74.7) * 43758.5453; return s - Math.floor(s); };
  const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j;
  return (at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - v) + (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * v;
}

/**
 * A print cut out of paper. The normals describe the object that was photographed, not the paper;
 * B tells how deep into the print a point is: below half is the margin, just above it the line of ink.
 */
function paste(body: Float32Array, cut: Float32Array, seed: number) {
  const inside = distanceField((i) => body[i] > 0.5), outside = distanceField((i) => body[i] < 0.5);
  const line = distanceField((i) => cut[i] < 0.5), round = 12 * PX;
  const raw = new Float32Array(SIZE * SIZE), depth = new Float32Array(SIZE * SIZE), cover = new Float32Array(SIZE * SIZE);
  for (let i = 0; i < raw.length; i++) {
    const x = (i % SIZE) / PX, y = Math.floor(i / SIZE) / PX;
    // A line never goes shallower than ink, or it would read as a slit of bare paper.
    const within = Math.min(inside[i], line[i] + 0.8 * PX), e = Math.min(1, within / round);
    raw[i] = Math.sqrt(1 - (1 - e) ** 2) * round * 0.8;
    depth[i] = Math.min(1, Math.max(0, 0.5 + (body[i] > 0.5 ? within : -outside[i]) / (2 * DEPTH * PX)));
    const margin = MARGIN + (snips(x / 7, y / 7, seed) - 0.5) * 3 + (snips(x / 1.7, y / 1.7, seed + 3) - 0.5) * 0.7;
    cover[i] = Math.min(1, Math.max(0, margin * PX - outside[i] + 0.5));
  }
  return { raw, depth, cover };
}

/** Sculpts the silhouette: beveled edges and cuts in low relief. */
export function carve(type: PieceType | typeof BOX, form: Form): Relief {
  if (form === 'drawn' && type !== 7) { const { pixels, cover } = sketch(type); return pack(pixels, cover, DETAIL); }
  // The paper around a cutout has to fit in the square too.
  const scale = form === 'cutout' && type !== 7 ? 0.94 : 1;
  const bodyCtx = canvas(scale);
  const shape = shapeOf(type, form);
  tracePiece(bodyCtx, shape);
  const cutCtx = canvas(scale);
  for (const { d, w } of shape.cuts) { cutCtx.lineWidth = w; cutCtx.stroke(new Path2D(d)); }
  const drawn = alphaOf(bodyCtx), lines = alphaOf(cutCtx);
  if (form === 'cutout' && type !== 7) {
    const { raw, depth, cover } = paste(drawn, lines, type);
    return bake(blur(blur(raw, 3), 3), depth, cover);
  }
  return bake(sculpt(drawn, lines, form === 'facet' && type !== 7), lines, drawn);
}

function sculpt(body: Float32Array, cut: Float32Array, gem: boolean): Float32Array {
  const edge = distanceField((i) => body[i] > 0.5);
  const groove = distanceField((i) => cut[i] < 0.5);
  // Gems have wide, straight bevels; everything else is rounded.
  const bevel = (gem ? 13 : 7) * PX, lip = 1.5 * PX;
  const raw = new Float32Array(SIZE * SIZE);
  for (let i = 0; i < raw.length; i++) {
    const e = Math.min(1, edge[i] / bevel);
    const g = Math.min(1, groove[i] / lip);
    raw[i] = (gem ? e * 0.8 : Math.sqrt(1 - (1 - e) ** 2)) * bevel * 0.42 - (1 - g) * lip * 1.1;
  }
  return blur(blur(raw, 2), 2);
}

/** Turns height, cut and coverage into the textures the shaders read. */
function bake(height: Float32Array, cut: Float32Array, body: Float32Array): Relief {
  const pixels = new Uint8Array(SIZE * SIZE * 4);
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const i = y * SIZE + x;
      const dx = height[y * SIZE + Math.min(SIZE - 1, x + 1)] - height[y * SIZE + Math.max(0, x - 1)];
      const dy = height[Math.min(SIZE - 1, y + 1) * SIZE + x] - height[Math.max(0, y - 1) * SIZE + x];
      const len = Math.hypot(dx / 2, dy / 2, 1);
      pixels[i * 4] = 127.5 - (dx / 2 / len) * 127.5;
      pixels[i * 4 + 1] = 127.5 - (dy / 2 / len) * 127.5;
      pixels[i * 4 + 2] = cut[i] * 255;
      pixels[i * 4 + 3] = body[i] * 255;
    }
  }
  return pack(pixels, body, SIZE);
}

/** Adds the blurred shadow and sends everything to the graphics card. */
function pack(pixels: Uint8Array, body: Float32Array, size: number): Relief {
  // A shadow is all blur: the finer drawings make do with one at half the resolution.
  const step = size > SIZE ? 2 : 1, n = size / step, reach = (r: number) => Math.round((r * n) / SIZE);
  const base = step === 1 ? body : Float32Array.from({ length: n * n }, (_, i) => body[Math.floor(i / n) * step * size + (i % n) * step]);
  const soft = blur(blur(blur(base, reach(9), n), reach(9), n), reach(7), n);
  const shade = new Uint8Array(n * n * 4);
  for (let i = 0; i < soft.length; i++) shade[i * 4] = shade[i * 4 + 3] = soft[i] * 255;

  const texture = (resource: Uint8Array, size: number) => new BufferImageSource({
    resource, width: size, height: size, format: 'rgba8unorm', alphaMode: 'no-premultiply-alpha',
    autoGenerateMipmaps: true, scaleMode: 'linear', mipmapFilter: 'linear', addressMode: 'clamp-to-edge',
  });
  return {
    source: texture(pixels, size),
    shadow: texture(shade, n),
    covers: (u, v) => body[Math.floor(v * (size - 1)) * size + Math.floor(u * (size - 1))] > 0.5,
  };
}
