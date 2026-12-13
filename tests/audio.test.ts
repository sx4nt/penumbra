import { describe, expect, it } from 'vitest';
import { RECIPES, roomImpulse } from '../src/audio/synth';

describe('sounds', () => {
  it.each(Object.entries(RECIPES))('%s: clean, no clipping, ends in silence', (_n, recipe) => {
    const d = recipe(48000);
    let peak = 0, sum = 0;
    for (const v of d) { if (!Number.isFinite(v)) throw new Error('NaN'); peak = Math.max(peak, Math.abs(v)); sum += v; }
    expect(peak).toBeGreaterThan(0.05); expect(peak).toBeLessThanOrEqual(1);
    expect(Math.abs(sum / d.length)).toBeLessThan(0.02);
    expect(Math.abs(d[d.length - 1])).toBeLessThan(0.001);
    // The end is already practically silence: nothing is cut in the middle.
    const tail = d.slice(-Math.round(d.length * 0.04));
    expect(Math.sqrt(tail.reduce((a, v) => a + v * v, 0) / tail.length)).toBeLessThan(0.02);
    // The noise filter stays stable at another sample rate.
    for (const v of recipe(44100)) if (!Number.isFinite(v)) throw new Error('unstable');
  }, 60000);
  it('room without NaN', () => expect(roomImpulse(48000, 2, 1).every(Number.isFinite)).toBe(true));
});
