import { readFileSync } from 'node:fs';

/** One changelog per language; the game shows the player only the one in their language. */
const CHANGELOGS = { 'en-US': 'CHANGELOG.md', 'pt-BR': 'CHANGELOG.pt-BR.md' };
const root = new URL('../', import.meta.url);

/** The text under `## [1.2.3]`, up to the next version; empty when that version is not there. */
export function section(text, version) {
  const lines = text.split(/\r?\n/), start = lines.findIndex((l) => l.startsWith(`## [${version}]`));
  if (start < 0) return '';
  const end = lines.findIndex((l, i) => i > start && l.startsWith('## '));
  return lines.slice(start + 1, end < 0 ? undefined : end).join('\n').trim();
}

/** Notes for the in-game update window, each language under a hidden mark. Throws when one is missing. */
export function releaseNotes(version) {
  return Object.entries(CHANGELOGS).map(([language, file]) => {
    const text = section(readFileSync(new URL(file, root), 'utf8'), version);
    if (!/^- /m.test(text)) throw new Error(`${file} has no list of changes under "## [${version}]".`);
    return `<!-- ${language} -->\n${text}\n`;
  }).join('\n');
}

/** The same notes for the release page on GitHub, where people read every language. */
export function pageNotes(version) {
  const visible = releaseNotes(version).replace('<!-- en-US -->', '### What’s new').replace('<!-- pt-BR -->', '### Novidades');
  return `**Windows 10 or 11 (64-bit):** download \`Penumbra-Setup-${version}.exe\` below. The other files are used by automatic updates.\n\n${visible}`;
}
