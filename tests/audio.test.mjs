import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { roomImpulse } from '../src/audio/room';
import { SOUNDS, aim, pickTake, takesOf } from '../src/audio/sounds';

const names = Object.keys(SOUNDS);
const files = readdirSync('src/audio/sounds').sort();

describe('sounds', () => {
  it('every declared take has a file, and every file is used', () =>
    expect(names.flatMap(takesOf).map((t) => `${t}.ogg`).sort()).toEqual(files));
  it.each(files)('%s is a real Opus recording, not a placeholder', (f) => {
    const d = readFileSync(`src/audio/sounds/${f}`);
    expect(d.subarray(0, 4).toString()).toBe('OggS'); expect(d.includes('OpusHead')).toBe(true); expect(d.length).toBeGreaterThan(2000);
  });
  it('no two sounds share the same file', () => expect(new Set(files.map((f) => readFileSync(`src/audio/sounds/${f}`).toString('base64'))).size).toBe(files.length));
  it('every sound has its sources and their license on record', () => {
    const rows = readFileSync('docs/SOUNDS.md', 'utf8').split('\n').filter((l) => l.startsWith('| [')).map((l) => l.split('|')[2].split(',').map((x) => x.trim()));
    expect([...new Set(rows.flat())].sort()).toEqual([...names].sort());
  });
  it('takes never repeat in a row and all of them get used', () => {
    const seen = new Set(); let last;
    for (let i = 0; i < 300; i++) { const t = pickTake(6, last); expect(t).not.toBe(last); expect(t).toBeGreaterThanOrEqual(0); expect(t).toBeLessThan(6); seen.add(t); last = t; }
    expect(seen.size).toBe(6); expect(pickTake(1, 0)).toBe(0);
  });
  it('the climax falls on the moment it announces, early or late', () => {
    expect(aim(0.95, 0.6)).toEqual({ delay: 0, offset: expect.closeTo(0.35) }); expect(aim(0.19, 0.3)).toEqual({ delay: expect.closeTo(0.11), offset: 0 }); expect(aim(0, 0)).toEqual({ delay: 0, offset: 0 });
  });
  it('room without NaN', () => expect(roomImpulse(48000, 2, 1).every(Number.isFinite)).toBe(true));
});
