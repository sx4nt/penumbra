import { RECIPES, roomImpulse, type SoundName } from './synth';

export interface Rendered { name: SoundName | 'room'; channels: Float32Array<ArrayBuffer>[] }

const scope = self as unknown as DedicatedWorkerGlobalScope;

/** Generates each sound and delivers it as soon as it is ready; the interface ones come first. */
scope.onmessage = ({ data: rate }: MessageEvent<number>) => {
  const send = (name: Rendered['name'], channels: Float32Array[]) =>
    scope.postMessage({ name, channels }, channels.map((c) => c.buffer as ArrayBuffer));
  const names = Object.keys(RECIPES) as SoundName[];
  const early: SoundName[] = ['hover', 'click', 'back', 'start', 'move', 'deal'];
  for (const n of [...early, ...names.filter((x) => !early.includes(x))]) send(n, [RECIPES[n](rate)]);
  send('room', [roomImpulse(rate, 2.4, 101), roomImpulse(rate, 2.4, 102)]);
  scope.close();
};
