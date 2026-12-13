import './ui/styles.css';
import { Audio } from './audio/audio';
import { Stage } from './stage/stage';
import { startLanguage, t } from './i18n';
import { App, shell } from './ui/app';
import { h } from './ui/dom';

const root = document.getElementById('app')!;

async function boot() {
  startLanguage((await shell?.systemLanguage()) ?? navigator.language);
  const stage = await Stage.create(root);
  const app = new App(root, stage, new Audio());
  if (import.meta.env.DEV || new URLSearchParams(location.search).has('debug')) Object.assign(window, { penumbra: { stage, app } });
}

boot().catch((e: unknown) => {
  console.error(e);
  root.append(h('div', { class: 'screen veil' }, h('div', { class: 'sheet narrow' },
    h('h2', {}, t('boot.title')),
    h('p', {}, t('boot.text')))));
});
