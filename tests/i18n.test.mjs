import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { LANGUAGES, detect, setLanguage, t } from '../src/i18n';
import { newer, notesIn } from '../src/ui/updates';

const flat = (o, at = '') => Object.entries(o).flatMap(([k, v]) => (typeof v === 'string' ? [[at + k, v]] : flat(v, `${at}${k}.`)));
const slots = (s) => (s.match(/\{\{\w+\}\}/g) ?? []).sort();
const files = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? files(join(dir, f.name)) : [join(dir, f.name)]));

describe('translations', () => {
  afterAll(() => setLanguage('pt-BR'));
  const pt = new Map(flat(LANGUAGES['pt-BR'].texts));

  it('every language has the same keys, the same placeholders and no empty text', () => {
    for (const [id, l] of Object.entries(LANGUAGES)) {
      const texts = new Map(flat(l.texts));
      expect([...texts.keys()].sort(), id).toEqual([...pt.keys()].sort());
      for (const [k, v] of texts) { expect(v.trim(), k).not.toBe(''); expect(slots(v), k).toEqual(slots(pt.get(k))); }
    }
  });
  it('every key is used somewhere in the code', () => {
    const code = files('src').filter((f) => f.endsWith('.ts')).map((f) => readFileSync(f, 'utf8')).join('\n');
    const families = [...code.matchAll(/`([a-z]+(?:\.[a-z]+)*)\.\$\{/gi)].map((m) => `${m[1]}.`);
    const unused = [...pt.keys()].filter((k) => !code.includes(`'${k}'`) && !families.some((f) => k.startsWith(f)));
    expect(unused).toEqual([]);
  });
  it('no text is written straight into the code', () => {
    const texts = [...new Set(Object.values(LANGUAGES).flatMap((l) => flat(l.texts).map(([, v]) => v)))].filter((v) => v.length > 3 && !/^[a-z]+$/.test(v));
    const found = files('src/ui').filter((f) => f.endsWith('.ts')).flatMap((f) => { const s = readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, ''); return texts.filter((v) => ["'", '"', '`'].some((q) => s.includes(q + v + q))).map((v) => `${f}: ${v}`); });
    expect(found).toEqual([]);
  });
  it('chooses by the system language: English gets English, everything else Portuguese', () => {
    expect(['en-US', 'en-GB', 'en', 'EN-us', 'pt-BR', 'pt-PT', 'es-ES', 'fr', 'enm', ''].map(detect)).toEqual(['en-US', 'en-US', 'en-US', 'en-US', 'pt-BR', 'pt-BR', 'pt-BR', 'pt-BR', 'pt-BR', 'pt-BR']);
  });
  it('switches at once and fills in values', () => {
    setLanguage('en-US'); expect(t('lan.drawAsked', { name: '<Ana & Leo>' })).toBe('<Ana & Leo> offers a draw.');
    setLanguage('pt-BR'); expect(t('lan.drawAsked', { name: 'Ana' })).toBe('Ana propõe empate.');
  });
});

describe('update notes', () => {
  const both = '<!-- en-US -->\n### New\n- **Arrows** on the board\n- Second\n\n<!-- pt-BR -->\n### Novo\n- Setas no tabuleiro\n';
  it('shows only the section in the chosen language', () => {
    expect(notesIn(both, 'en-US')).toEqual(['Arrows on the board', 'Second']); expect(notesIn(both, 'pt-BR')).toEqual(['Setas no tabuleiro']);
  });
  it('falls back to English, then to the plain text, and never keeps markup', () => {
    expect(notesIn('<!-- en-US -->\n- Only English', 'pt-BR')).toEqual(['Only English']);
    expect(notesIn('- <img src=x onerror=alert(1)>Hello', 'pt-BR')).toEqual(['Hello']); expect(notesIn('', 'pt-BR')).toEqual([]);
  });
  it('compares versions by number', () => { expect(newer('1.10.0', '1.9.9')).toBe(true); expect(newer('1.3.0', '1.3.0')).toBe(false); expect(newer('1.2.9', '1.3.0')).toBe(false); });
});
