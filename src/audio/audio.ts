import type { Cue } from '../stage/director';
import type { Settings } from '../settings';
import { Music } from './music';
import { roomImpulse } from './room';
import { SOUNDS, aim, pickTake, takesOf, type Bus, type SoundName } from './sounds';

const FILES = import.meta.glob<string>('./sounds/*.ogg', { query: '?url', import: 'default', eager: true });

/** Brings the recordings, mixed against each other, to the level of the music at the default volumes. */
const LEVEL: Record<Bus, number> = { pieces: 1.6, impact: 1.6, interface: 3.2 };

/** Perceived volume is roughly quadratic. */
const curve = (v: number) => v * v;

export class Audio {
  private readonly ctx = new AudioContext({ latencyHint: 'interactive' });
  private readonly master = new GainNode(this.ctx);
  private readonly buses = {} as Record<Bus | 'music', GainNode>;
  private readonly sounds = new Map<string, AudioBuffer>();
  private readonly last = new Map<SoundName, number>();
  private readonly music: Music;
  private musicOn = false;

  constructor() {
    const { ctx, master } = this;
    const limiter = new DynamicsCompressorNode(ctx, { threshold: -7, knee: 5, ratio: 12, attack: 0.002, release: 0.16 });
    master.connect(limiter).connect(ctx.destination);
    for (const b of ['pieces', 'impact', 'interface', 'music'] as const) { this.buses[b] = new GainNode(ctx); this.buses[b].connect(master); }
    const tail = [101, 102].map((seed) => roomImpulse(ctx.sampleRate, 2.4, seed));
    const buffer = ctx.createBuffer(2, tail[0].length, ctx.sampleRate);
    tail.forEach((c, i) => buffer.copyToChannel(c as Float32Array<ArrayBuffer>, i));
    const room = new ConvolverNode(ctx, { buffer });
    room.connect(this.buses.music);
    this.music = new Music(ctx, this.buses.music, room);
    for (const name of Object.keys(SOUNDS) as SoundName[]) for (const take of takesOf(name)) void this.load(take);
    // Minimized window: silence.
    document.addEventListener('visibilitychange', () => void (document.hidden ? ctx.suspend() : ctx.resume()));
    // Browsers only release audio after a gesture; in the app it starts released.
    const unlock = () => { if (ctx.state === 'suspended') void ctx.resume(); };
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
  }

  private async load(take: string) {
    try {
      const file = await fetch(FILES[`./sounds/${take}.ogg`]);
      this.sounds.set(take, await this.ctx.decodeAudioData(await file.arrayBuffer()));
    } catch (e) { console.error(`Sound "${take}" could not be loaded`, e); }
  }

  configure(s: Settings) {
    const set = (p: AudioParam, v: number) => p.setTargetAtTime(v, this.ctx.currentTime, 0.04);
    set(this.master.gain, curve(s.master));
    for (const b of ['pieces', 'impact', 'interface'] as const) set(this.buses[b].gain, curve(s[b]) * LEVEL[b]);
    set(this.buses.music.gain, curve(s.music) * 1.6);
    const on = s.music > 0 && s.master > 0;
    if (on !== this.musicOn) { this.musicOn = on; if (on) this.music.start(); else this.music.stop(); }
  }

  set tension(v: number) { this.music.tension = v; }

  /** `lead`: seconds until what the sound announces happens on screen. */
  play(name: SoundName, { gain = 1, pan = 0, pitch = 1, lead }: { gain?: number; pan?: number; pitch?: number; lead?: number } = {}) {
    const { ctx } = this, sound: { bus: Bus; climax?: number } = SOUNDS[name], takes = takesOf(name);
    const take = pickTake(takes.length, this.last.get(name));
    this.last.set(name, take);
    const buffer = this.sounds.get(takes[take]);
    if (!buffer) return;
    const { delay, offset } = aim(sound.climax ?? 0, lead ?? sound.climax ?? 0);
    const src = new AudioBufferSourceNode(ctx, { buffer, playbackRate: pitch }), amp = new GainNode(ctx, { gain });
    src.connect(amp).connect(new StereoPannerNode(ctx, { pan })).connect(this.buses[sound.bus]);
    src.start(ctx.currentTime + delay, offset);
  }

  /** Sound of a stage event; the weight of the piece and of the scene changes volume and pitch. */
  cue({ name, power, pan, lead }: Cue) {
    const vary = 1 + (Math.random() - 0.5) * 0.05;
    if (name === 'capture') this.play(name, { pan, gain: 0.6 + 0.5 * power, pitch: (1.12 - 0.26 * power) * vary });
    else if (name === 'move') this.play(name, { pan, gain: 0.72 + 0.4 * power, pitch: (1.14 - 0.24 * power) * vary });
    else if (name === 'lift' || name === 'castle' || name === 'rook' || name === 'illegal') this.play(name, { pan, pitch: vary });
    else this.play(name, { pan: pan * 0.5, lead });
  }
}
