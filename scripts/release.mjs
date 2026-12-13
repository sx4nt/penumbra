/**
 * Prepares a version on this computer: checks everything, sets the number, commits and tags.
 * It sends nothing to GitHub; the last line it prints is the command that does.
 * Usage: npm run release -- 1.4.0
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { releaseNotes } from './notes.mjs';

process.chdir(fileURLToPath(new URL('../', import.meta.url)));
const git = (...a) => execFileSync('git', a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const npm = (line) => execFileSync(`npm ${line}`, { stdio: 'inherit', shell: true });
const attempt = (fn) => { try { return fn(); } catch { return ''; } };
const stop = (why) => { console.error(`\nNothing was changed. ${why}`); process.exit(1); };
const number = (v) => v.split('.').reduce((n, x) => n * 1e5 + +x, 0);

const version = process.argv[2] ?? '', tag = `v${version}`;
const { version: current } = JSON.parse(readFileSync('package.json', 'utf8'));
if (!/^\d+\.\d+\.\d+$/.test(version)) stop('Say the new version, for example: npm run release -- 1.4.0');
if (!attempt(() => git('rev-parse', '--git-dir'))) stop('This folder is not a git repository yet. See PUBLISHING.md.');
if (!/github\.com/.test(attempt(() => git('remote', 'get-url', 'origin')))) stop('This folder is not connected to a GitHub repository yet. See PUBLISHING.md.');
if (git('branch', '--show-current') !== 'main') stop('Switch to the main branch first.');
if (git('status', '--porcelain')) stop('There are changes that were not committed. Commit them first.');
if (git('tag', '--list', tag)) stop(`${tag} already exists. A published number is never used twice: choose the next one.`);
if (number(version) < number(current)) stop(`${version} is older than the current version, ${current}.`);
try { releaseNotes(version); } catch (e) { stop(e.message); }
try { npm('test'); } catch { stop('The tests failed.'); }

if (version !== current) {
  npm(`version ${version} --no-git-tag-version`);
  git('add', 'package.json', 'package-lock.json');
  git('commit', '-m', `Release ${version}`);
}
git('tag', '-a', tag, '-m', `Penumbra ${version}`);
console.log(`\n${tag} is ready on this computer. Nothing was sent yet.\nTo build the installer and create the draft release on GitHub:\n\n  git push origin main ${tag}\n`);
