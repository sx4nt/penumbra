/** Every effect of the game, the channel it plays in and how many recordings it alternates between. */
export type Bus = 'pieces' | 'impact' | 'interface';

interface Sound {
  bus: Bus;
  takes: number;
  /** Seconds until the sound's own climax, for the ones that build up to something seen on screen. */
  climax?: number;
}

export const SOUNDS = {
  lift: { bus: 'pieces', takes: 3 },
  move: { bus: 'pieces', takes: 6 },
  castle: { bus: 'pieces', takes: 2 },
  rook: { bus: 'pieces', takes: 2 },
  capture: { bus: 'pieces', takes: 3 },
  illegal: { bus: 'pieces', takes: 2 },
  deal: { bus: 'pieces', takes: 1 },
  promote: { bus: 'impact', takes: 1 },
  crown: { bus: 'impact', takes: 1 },
  check: { bus: 'impact', takes: 1, climax: 0.19 },
  doom: { bus: 'impact', takes: 1, climax: 0.95 },
  mate: { bus: 'impact', takes: 1 },
  fall: { bus: 'impact', takes: 1 },
  draw: { bus: 'impact', takes: 1 },
  brilliant: { bus: 'impact', takes: 1 },
  drop: { bus: 'impact', takes: 1 },
  strain: { bus: 'impact', takes: 1 },
  reveal: { bus: 'impact', takes: 1 },
  marvel: { bus: 'impact', takes: 1 },
  click: { bus: 'interface', takes: 3 },
  back: { bus: 'interface', takes: 2 },
  open: { bus: 'interface', takes: 1 },
  close: { bus: 'interface', takes: 1 },
  tick: { bus: 'interface', takes: 2 },
} satisfies Record<string, Sound>;

export type SoundName = keyof typeof SOUNDS;

/** Names of the files in `sounds/`, without the extension. */
export const takesOf = (name: SoundName) =>
  SOUNDS[name].takes === 1 ? [name] : Array.from({ length: SOUNDS[name].takes }, (_, i) => `${name}-${i + 1}`);

/** When to start a sound so that its climax falls `lead` seconds from now: waits, or skips part of the build-up. */
export const aim = (climax: number, lead: number) => ({ delay: Math.max(0, lead - climax), offset: Math.max(0, climax - lead) });

/** Picks a take, never the same twice in a row. */
export function pickTake(count: number, last: number | undefined, random = Math.random) {
  if (count < 2 || last === undefined) return Math.floor(random() * count);
  return (last + 1 + Math.floor(random() * (count - 1))) % count;
}
