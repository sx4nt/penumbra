/** Resolution of the sculpted pieces' cell; enough for squares up to ~380 px. */
export const SIZE = 384;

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
export function distanceField(inside: (i: number) => boolean, w = SIZE, h = w): Float32Array {
  const grid = new Float64Array(w * h), n = Math.max(w, h);
  for (let i = 0; i < grid.length; i++) grid[i] = inside(i) ? 1e9 : 0;
  const f = new Float64Array(n), d = new Float64Array(n), v = new Int32Array(n), z = new Float64Array(n + 1);
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) f[y] = grid[y * w + x];
    distance1d(f, h, d, v, z);
    for (let y = 0; y < h; y++) grid[y * w + x] = d[y];
  }
  for (let y = 0; y < h; y++) {
    f.set(grid.subarray(y * w, y * w + w));
    distance1d(f, w, d, v, z);
    grid.set(d.subarray(0, w), y * w);
  }
  return Float32Array.from(grid, Math.sqrt);
}

export function blur(src: Float32Array, radius: number, w = SIZE, h = w): Float32Array {
  const pass = (a: Float32Array, n: number, lines: number, stride: number, line: number) => {
    const out = new Float32Array(a.length);
    for (let l = 0; l < lines; l++) {
      const at = (i: number) => a[l * line + Math.min(n - 1, Math.max(0, i)) * stride];
      let sum = 0;
      for (let i = -radius; i <= radius; i++) sum += at(i);
      for (let i = 0; i < n; i++) { out[l * line + i * stride] = sum / (2 * radius + 1); sum += at(i + radius + 1) - at(i - radius); }
    }
    return out;
  };
  return pass(pass(src, w, h, 1, w), h, w, w, 1);
}
