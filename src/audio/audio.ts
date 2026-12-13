import type { Cue } from '../stage/director';
import type { Settings } from '../settings';
import { Music } from './music';
import type { SoundName } from './synth';
import type { Rendered } from './worker';

type Bus = 'pieces' | 'impact' | 'interface' | 'music';

const ROUTE: Record<SoundName, { bus: Bus; wet: number }> = {
  lift: { bus: 'pieces', wet: 0.1 }, move: { bus: 'pieces', wet: 0.16 }, castle: { bus: 'pieces', wet: 0.2 }, capture: { bus: 'pieces', wet: 0.26 },
  illegal: { bus: 'pieces', wet: 0.06 }, deal: { bus: 'pieces', wet: 0.35 }, promote: { bus: 'impact', wet: 0.4 },
  check: { bus: 'impact', wet: 0.4 }, mate: { bus: 'impact', wet: 0.5 }, brilliant: { bus: 'impact', wet: 0.55 }, draw: { bus: 'impact', wet: 0.5 },
  hover: { bus: 'interface', wet: 0 }, click: { bus: 'interface', wet: 0.06 }, back: { bus: 'interface', wet: 0.06 }, start: { bus: 'interface', wet: 0.35 }, tick: { bus: 'interface', wet: 0 },
};

/** Perceived volume is roughly quadratic. */
const curve = (v: number) => v * v;

export class Audio {
  private readonly ctx = new AudioContext({ latencyHint: 'interactive' });
  private readonly master = new GainNode(this.ctx);
  private readonly reverb: ConvolverNode;
  private readonly buses = {} as Record<Bus, GainNode>;
  private readonly sounds = new Map<SoundName, AudioBuffer>();
  private readonly music: Music;
  private musicOn = false;
  private lastHover = 0;

  constructor() {
    const { ctx, master } = this;
    const limiter = new DynamicsCompressorNode(ctx, { threshold: -7, knee: 5, ratio: 12, attack: 0.002, release: 0.16 });
    master.connect(limiter).connect(ctx.destination);
    this.reverb = new ConvolverNode(ctx);
    for (const b of ['pieces', 'impact', 'interface', 'music'] as Bus[]) { this.buses[b] = new GainNode(ctx); this.buses[b].connect(master); }
    // The effects' reverb return follows the master volume; the send already carries the channel's volume.
    this.reverb.connect(new GainNode(ctx, { gain: 0.8 })).connect(master);
    const musicRoom = new ConvolverNode(ctx);
    musicRoom.connect(this.buses.music);
    this.music = new Music(ctx, this.buses.music, musicRoom);
    const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data: { name, channels } }: MessageEvent<Rendered>) => {
      const buffer = ctx.createBuffer(channels.length, channels[0].length, ctx.sampleRate);
      channels.forEach((c, i) => buffer.copyToChannel(c, i));
      if (name === 'room') this.reverb.buffer = musicRoom.buffer = buffer;
      else this.sounds.set(name, buffer);
    };
    worker.onerror = (e) => console.error('Audio synthesis failed', e.message);
    worker.postMessage(ctx.sampleRate);
    // Minimized window: silence.
    document.addEventListener('visibilitychange', () => void (document.hidden ? ctx.suspend() : ctx.resume()));
    // Browsers only release audio after a gesture; in the app it starts released.
    const unlock = () => { if (ctx.state === 'suspended') void ctx.resume(); };
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
  }

  configure(s: Settings) {
    const set = (p: AudioParam, v: number) => p.setTargetAtTime(v, this.ctx.currentTime, 0.04);
    set(this.master.gain, curve(s.master));
    set(this.buses.pieces.gain, curve(s.pieces));
    set(this.buses.impact.gain, curve(s.impact));
    set(this.buses.interface.gain, curve(s.interface));
    set(this.buses.music.gain, curve(s.music) * 1.6);
    const on = s.music > 0 && s.master > 0;
    if (on !== this.musicOn) { this.musicOn = on; if (on) this.music.start(); else this.music.stop(); }
  }

  set tension(v: number) { this.music.tension = v; }

  play(name: SoundName, { gain = 1, pan = 0, pitch = 1 } = {}) {
    const { bus, wet } = ROUTE[name];
    const { ctx } = this;
    const buffer = this.sounds.get(name);
    if (!buffer) return;
    const src = new AudioBufferSourceNode(ctx, { buffer, playbackRate: pitch });
    const amp = new GainNode(ctx, { gain });
    src.connect(amp);
    amp.connect(new StereoPannerNode(ctx, { pan })).connect(this.buses[bus]);
    if (wet) amp.connect(new GainNode(ctx, { gain: wet * this.buses[bus].gain.value })).connect(this.reverb);
    src.start();
  }

  /** Sound of a stage event; the strength of the scene changes volume and pitch. */
  cue({ name, power, pan }: Cue) {
    const vary = 1 + (Math.random() - 0.5) * 0.07;
    if (name === 'capture') this.play(name, { pan, gain: 0.6 + 0.5 * power, pitch: (1.12 - 0.26 * power) * vary });
    else if (name === 'move' || name === 'castle' || name === 'lift') this.play(name, { pan, gain: 0.65 + 0.35 * power, pitch: (1.14 - 0.24 * power) * vary });
    else this.play(name, { pan: pan * 0.5 });
  }

  hover() {
    if (performance.now() - this.lastHover < 45) return;
    this.lastHover = performance.now();
    this.play('hover', { pitch: 0.96 + Math.random() * 0.08 });
  }
}
