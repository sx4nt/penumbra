/**
 * Guards a release. Used by GitHub Actions; it also runs on your computer.
 *   node scripts/verify-release.mjs before v1.2.3   the tag, the version and the notes agree
 *   node scripts/verify-release.mjs after v1.2.3    the files built are the right ones; gathers them in release/upload/
 */
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { pageNotes, releaseNotes } from './notes.mjs';

const at = (p) => new URL(`../${p}`, import.meta.url);
const fail = (why) => { throw new Error(why); };

export function before(tag) {
  const { version } = JSON.parse(readFileSync(at('package.json'), 'utf8'));
  if (!/^v\d+\.\d+\.\d+$/.test(tag)) fail(`"${tag}" is not a stable version tag such as v1.2.3.`);
  if (tag !== `v${version}`) fail(`The tag is ${tag}, but package.json says ${version}.`);
  releaseNotes(version);
  return version;
}

/** What the installer will tell players' games: version, file, size and fingerprint. */
export function checkManifest(info, version, file) {
  const entry = info.files?.[0];
  if (info.version !== version) fail(`latest.yml announces ${info.version}, not ${version}.`);
  if (entry?.url !== file.name || info.path !== file.name) fail(`latest.yml points to ${entry?.url}, not ${file.name}.`);
  if (entry.size !== file.size || entry.sha512 !== file.sha512 || info.sha512 !== file.sha512) fail('latest.yml does not match the installer.');
  for (const l of ['en-US', 'pt-BR']) if (!info.releaseNotes?.includes(`<!-- ${l} -->`)) fail(`latest.yml has no notes in ${l}.`);
}

async function after(tag) {
  const version = before(tag), repository = process.env.GITHUB_REPOSITORY;
  const { load } = await import('js-yaml'), asar = await import('@electron/asar');
  const name = `Penumbra-Setup-${version}.exe`, data = readFileSync(at(`release/${name}`));
  checkManifest(load(readFileSync(at('release/latest.yml'), 'utf8')), version, { name, size: data.length, sha512: createHash('sha512').update(data).digest('base64') });

  const source = load(readFileSync(at('release/win-unpacked/resources/app-update.yml'), 'utf8'));
  if (source.provider !== 'github' || (repository && `${source.owner}/${source.repo}` !== repository)) fail(`The game would look for updates in ${source.provider}:${source.owner}/${source.repo}.`);

  const top = new Set(asar.listPackage(fileName('release/win-unpacked/resources/app.asar')).map((p) => p.split(/[\\/]/)[1]));
  for (const p of top) if (!['dist', 'electron', 'node_modules', 'package.json'].includes(p)) fail(`"${p}" should not be inside the game.`);
  for (const p of ['dist', 'electron', 'node_modules', 'package.json']) if (!top.has(p)) fail(`"${p}" is missing from the game.`);

  rmSync(at('release/upload'), { recursive: true, force: true }); mkdirSync(at('release/upload'));
  for (const f of [name, `${name}.blockmap`, 'latest.yml']) copyFileSync(at(`release/${f}`), at(`release/upload/${f}`));
  writeFileSync(at('release/upload/notes.md'), pageNotes(version));
  console.log(`${name}: ${(statSync(at(`release/${name}`)).size / 1e6).toFixed(1)} MB, updates from ${source.owner}/${source.repo}`);
}

const fileName = (p) => decodeURIComponent(at(p).pathname).replace(/^\/([A-Za-z]:)/, '$1');

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [, , step, tag = ''] = process.argv;
  try {
    if (step === 'before') before(tag); else if (step === 'after') await after(tag); else fail('Say "before" or "after".');
    console.log(`${tag}: ok`);
  } catch (e) { console.error(e.message); process.exit(1); }
}
