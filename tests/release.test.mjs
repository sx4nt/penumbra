import { describe, expect, it } from 'vitest';
import { before, checkManifest } from '../scripts/verify-release.mjs';
import pkg from '../package.json';

const file = { name: 'Penumbra-Setup-2.0.0.exe', size: 10, sha512: 'abc' };
const info = (change = {}) => ({ version: '2.0.0', path: file.name, sha512: 'abc', files: [{ url: file.name, size: 10, sha512: 'abc' }], releaseNotes: '<!-- en-US -->\n- a\n<!-- pt-BR -->\n- b', ...change });

describe('release checks', () => {
  it('accepts only the tag of the current version', () => {
    expect(before(`v${pkg.version}`)).toBe(pkg.version);
    for (const t of [pkg.version, 'v0.0.1', `v${pkg.version}-beta.1`, 'latest', '']) expect(() => before(t)).toThrow();
  });
  it('accepts only an announcement that matches the installer', () => {
    checkManifest(info(), '2.0.0', file);
    expect(() => checkManifest(info({ version: '1.0.0' }), '2.0.0', file)).toThrow('announces');
    expect(() => checkManifest(info({ path: 'other.exe' }), '2.0.0', file)).toThrow('points to');
    expect(() => checkManifest(info({ sha512: 'abd' }), '2.0.0', file)).toThrow('does not match');
    expect(() => checkManifest(info({ releaseNotes: '<!-- en-US -->' }), '2.0.0', file)).toThrow('pt-BR');
  });
});
