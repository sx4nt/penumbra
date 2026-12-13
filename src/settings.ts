export interface Settings {
  master: number; pieces: number; impact: number; interface: number; music: number;
  effects: 'full' | 'soft' | 'minimal';
  quality: 'high' | 'medium' | 'low';
  cameraMotion: boolean; shake: boolean;
  coordinates: boolean; hints: boolean; premove: boolean; brilliant: boolean; grades: boolean; autoFlip: boolean;
}

const reduced = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

export const defaults = (): Settings => ({
  master: 0.8, pieces: 0.85, impact: 0.85, interface: 0.5, music: 0.4,
  effects: reduced() ? 'soft' : 'full', quality: 'high', cameraMotion: !reduced(), shake: !reduced(),
  coordinates: true, hints: true, premove: true, brilliant: true, grades: false, autoFlip: false,
});

const OPTIONS: Partial<Record<keyof Settings, string[]>> = { effects: ['full', 'soft', 'minimal'], quality: ['high', 'medium', 'low'] };

/** Keeps every valid field and ignores the rest. */
export function parseSettings(json: string | null): Settings {
  const out = defaults() as unknown as Record<string, unknown>;
  let raw: Record<string, unknown> = {};
  try { raw = Object(JSON.parse(json ?? '')); } catch { /* keeps the default */ }
  for (const k of Object.keys(out)) {
    const v = raw[k], d = out[k];
    if (typeof v !== typeof d) continue;
    if (typeof v === 'number') { if (Number.isFinite(v)) out[k] = Math.min(1, Math.max(0, v)); }
    else if (typeof v === 'boolean' || OPTIONS[k as keyof Settings]?.includes(v as string)) out[k] = v;
  }
  return out as unknown as Settings;
}
