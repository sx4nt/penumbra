/** Noise with a fixed seed: the same room on every run. */
function noiseSource(seed: number) {
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 2147483648 - 1; };
}

/** Room tail for the music's reverb: noise that darkens as it dies. */
export function roomImpulse(rate: number, seconds: number, seed: number): Float32Array {
  const out = new Float32Array(Math.round(rate * seconds)), rnd = noiseSource(seed);
  let low = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / out.length;
    low += (rnd() - low) * (0.75 * (1 - t) ** 2 + 0.05);
    out[i] = low * (1 - t) ** 3.2;
  }
  return out;
}
