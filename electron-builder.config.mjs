import { readFileSync } from 'node:fs';
import { releaseNotes } from './scripts/notes.mjs';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));

/**
 * Where players get updates from, written inside the installed game.
 * GitHub Actions provides the repository by itself; on your computer it comes from "repository" in package.json.
 * With neither, the build works but never updates itself.
 */
const repository = process.env.GITHUB_REPOSITORY ?? /github\.com[/:]([^/]+\/[^/.]+)/.exec(pkg.repository?.url ?? '')?.[1];
const [owner, repo] = repository?.split('/') ?? [];

/** @type {import('electron-builder').Configuration} */
export default {
  // Never change appId: Windows uses it to recognise the installed game, so updates depend on it.
  appId: 'br.penumbra.xadrez',
  productName: 'Penumbra',
  copyright: 'Penumbra',
  directories: { output: 'release', buildResources: 'build' },
  files: ['dist/**', 'electron/**', 'package.json'],
  electronLanguages: ['pt-BR', 'en-US'],
  npmRebuild: false,
  win: { target: 'nsis', icon: 'build/icon.ico' },
  nsis: {
    oneClick: false,
    perMachine: false,
    allowToChangeInstallationDirectory: true,
    createStartMenuShortcut: true,
    createDesktopShortcut: true, // build/installer.nsh adds the page where the player can say no
    shortcutName: 'Penumbra',
    artifactName: 'Penumbra-Setup-${version}.${ext}',
    installerLanguages: ['en_US', 'pt_BR'],
    displayLanguageSelector: false, // follows the language of Windows
  },
  releaseInfo: { releaseNotes: releaseNotes(pkg.version) },
  publish: owner ? { provider: 'github', owner, repo, releaseType: 'draft' } : null,
};
