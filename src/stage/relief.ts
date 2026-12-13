import { BufferImageSource } from 'pixi.js';
import type { PieceType } from '../core/types';
import { SHAPES, tracePiece } from './silhouettes';

/** Resolution of the piece's cell; enough for squares up to ~380 px. */
const SIZE = 384;
const PX = SIZE / 100;

/** Exact squared Euclidean distance (Felzenszwalb), one line at a time. */
function distance1d(f: Float64Array, n: number, out: Float64Array, v: Int32Array, z: Float64Array) {
  let k = 0;
  v[0] = 0; z[0] = -Infinity; z[1] = Infinity;
  for (let q = 1; q < n; q++) {
    let s: number;
    do {
      const p = v[k];
      s = (f[q] + q * q - f[p] - p * p) / (2 * q - 2 * p);
    } while (s <= z[k] && --k >= 0);
    k++;
    v[k] = q; z[k] = s; z[k + 1] = Infinity;
  }
  for (let q = 0, i = 0; q < n; q++) {
    while (z[i + 1] < q) i++;
    out[q] = (q - v[i]) ** 2 + f[v[i]];
  }
}

/** Distance, in pixels, from each point to the first point where `inside` is false. */
function distanceField(inside: (i: number) => boolean): Float32Array {
  const n = SIZE;
  const grid = new Float64Array(n * n);
  for (let i = 0; i < grid.length; i++) grid[i] = inside(i) ? 1e9 : 0;
  const f = new Float64Array(n), d = new Float64Array(n), v = new Int32Array(n), z = new Float64Array(n + 1);
  for (let x = 0; x < n; x++) {
    for (let y = 0; y < n; y++) f[y] = grid[y * n + x];
    distance1d(f, n, d, v, z);
    for (let y = 0; y < n; y++) grid[y * n + x] = d[y];
  }
  for (let y = 0; y < n; y++) {
    f.set(grid.subarray(y * n, y * n + n));
    distance1d(f, n, d, v, z);
    grid.set(d, y * n);
  }
  return Float32Array.from(grid, Math.sqrt);
}

function blur(src: Float32Array, radius: number): Float32Array {
  const n = SIZE;
  const pass = (a: Float32Array, stride: number, line: number) => {
    const out = new Float32Array(a.length);
    for (let l = 0; l < n; l++) {
      const at = (i: number) => a[l * line + Math.min(n - 1, Math.max(0, i)) * stride];
      let sum = 0;
      for (let i = -radius; i <= radius; i++) sum += at(i);
      for (let i = 0; i < n; i++) { out[l * line + i * stride] = sum / (2 * radius + 1); sum += at(i + radius + 1) - at(i - radius); }
    }
    return out;
  };
  return pass(pass(src, 1, n), n, 1);
}

export interface Relief {
  /** RG = normal, B = stencil cut, A = coverage. */
  source: BufferImageSource;
  /** R = blurred shadow. */
  shadow: BufferImageSource;
  covers(u: number, v: number): boolean;
}

function canvas() {
  const c = document.createElement('canvas');
  c.width = c.height = SIZE;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.scale(PX, PX);
  ctx.fillStyle = ctx.strokeStyle = '#fff';
  return ctx;
}

const alphaOf = (ctx: CanvasRenderingContext2D) => {
  const data = ctx.getImageData(0, 0, SIZE, SIZE).data;
  return Float32Array.from({ length: SIZE * SIZE }, (_, i) => data[i * 4 + 3] / 255);
};

/** Sculpts the silhouette: beveled edges and cuts in low relief. */
export function carve(type: PieceType): Relief {
  const bodyCtx = canvas();
  tracePiece(bodyCtx, type);
  const cutCtx = canvas();
  for (const { d, w } of SHAPES[type].cuts) { cutCtx.lineWidth = w; cutCtx.stroke(new Path2D(d)); }
  const body = alphaOf(bodyCtx), cut = alphaOf(cutCtx);

  const edge = distanceField((i) => body[i] > 0.5);
  const groove = distanceField((i) => cut[i] < 0.5);
  const bevel = 7 * PX, lip = 1.5 * PX;
  const raw = new Float32Array(SIZE * SIZE);
  for (let i = 0; i < raw.length; i++) {
    const e = Math.min(1, edge[i] / bevel);
    const g = Math.min(1, groove[i] / lip);
    raw[i] = Math.sqrt(1 - (1 - e) ** 2) * bevel * 0.42 - (1 - g) * lip * 1.1;
  }
  const height = blur(blur(raw, 2), 2);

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
  const soft = blur(blur(blur(body, 9), 9), 7);
  const shade = new Uint8Array(SIZE * SIZE * 4);
  for (let i = 0; i < soft.length; i++) shade[i * 4] = shade[i * 4 + 3] = soft[i] * 255;

  const texture = (resource: Uint8Array) => new BufferImageSource({
    resource, width: SIZE, height: SIZE, format: 'rgba8unorm', alphaMode: 'no-premultiply-alpha',
    autoGenerateMipmaps: true, scaleMode: 'linear', mipmapFilter: 'linear', addressMode: 'clamp-to-edge',
  });
  return {
    source: texture(pixels),
    shadow: texture(shade),
    covers: (u, v) => body[Math.floor(v * (SIZE - 1)) * SIZE + Math.floor(u * (SIZE - 1))] > 0.5,
  };
}
