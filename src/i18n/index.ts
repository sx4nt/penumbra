import i18next, { type ParseKeys } from 'i18next';
import en from './en-US.json';
import pt from './pt-BR.json';

/** Every language the game speaks. To add one: create its JSON file and list it here. */
export const LANGUAGES = {
  'pt-BR': { name: 'Português', texts: pt },
  'en-US': { name: 'English', texts: en as typeof pt },
} as const;
export type Language = keyof typeof LANGUAGES;
export type Key = ParseKeys;

declare module 'i18next' {
  interface CustomTypeOptions { defaultNS: 'translation'; resources: { translation: typeof pt } }
}

const DEFAULT: Language = 'pt-BR';
const STORED = 'penumbra.language';
const known = (v: unknown): v is Language => typeof v === 'string' && Object.hasOwn(LANGUAGES, v);

void i18next.init({
  lng: DEFAULT, fallbackLng: DEFAULT, initAsync: false,
  resources: Object.fromEntries(Object.entries(LANGUAGES).map(([id, l]) => [id, { translation: l.texts }])),
  // Texts reach the page through textContent, so escaping here would show up as "&amp;".
  interpolation: { escapeValue: false },
});

export const t = i18next.t;
export const language = () => i18next.language as Language;

/** English systems get English; Portuguese and everything else get Brazilian Portuguese. */
export const detect = (system: string): Language => (/^en\b/i.test(system) ? 'en-US' : DEFAULT);

export function setLanguage(id: Language) {
  void i18next.changeLanguage(id);
  if (typeof document !== 'undefined') document.documentElement.lang = id;
  if (typeof localStorage !== 'undefined') localStorage.setItem(STORED, id);
}

/** Uses the saved choice; on the first run, decides from the system language and remembers it. */
export function startLanguage(system: string) {
  const saved = localStorage.getItem(STORED);
  setLanguage(known(saved) ? saved : detect(system));
}
