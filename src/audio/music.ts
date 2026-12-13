/** Generative score: slow chords, bass and loose notes; the tension of the game brings in the pulse. */
const ROOTS = [38, 34, 41, 36]; // D, B flat, F, C
const CHORDS = [[62, 65, 69, 76], [58, 65, 69, 74], [60, 65, 69, 72], [60, 64, 67, 74]];
const SCALE = [74, 76, 77, 81, 84, 86, 89];
const BEAT = 60 / 74;
const BAR = BEAT * 4;
const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

export class Music {
  /** 0 = calm, 1 = tense. */
  tension = 0;
  private bar = 0;
  private next = 0;
  private timer: number | undefined;
  private readonly filter: BiquadFilterNode;

  constructor(private readonly ctx: AudioContext, private readonly out: AudioNode, reverb: AudioNode) {
    this.filter = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 620, Q: 0.6 });
    this.filter.connect(out);
    this.filter.connect(new GainNode(ctx, { gain: 0.6 })).connect(reverb);
    this.space = new GainNode(ctx, { gain: 0.8 });
    this.space.connect(reverb);
  }
  private readonly space: GainNode;

  start() {
    if (this.timer !== undefined) return;
    this.next = this.ctx.currentTime + 0.1;
    const pump = () => {
      // After a long suspension, resumes from the present instead of firing everything at once.
      if (this.next < this.ctx.currentTime - 1) this.next = this.ctx.currentTime + 0.1;
      while (this.next < this.ctx.currentTime + 1.5) { this.schedule(this.bar++, this.next); this.next += BAR; }
    };
    pump();
    this.timer = window.setInterval(pump, 400);
  }

  stop() { clearInterval(this.timer); this.timer = undefined; }

  private voice(type: OscillatorType, freq: number, at: number, dur: number, gain: number, attack: number, to: AudioNode[], detune = 0) {
    const osc = new OscillatorNode(this.ctx, { type, frequency: freq, detune });
    const amp = new GainNode(this.ctx, { gain: 0 });
    amp.gain.setValueAtTime(0, at);
    amp.gain.linearRampToValueAtTime(gain, at + attack);
    amp.gain.setTargetAtTime(0, at + Math.max(attack, dur * 0.55), dur * 0.2);
    osc.connect(amp);
    for (const n of to) amp.connect(n);
    osc.start(at);
    osc.stop(at + dur * 1.7);
    return osc;
  }

  private schedule(bar: number, at: number) {
    const step = Math.floor(bar / 2) % 4, k = this.tension;
    this.filter.frequency.setTargetAtTime(560 + 900 * k + 240 * Math.sin(bar * 0.7), at, 1.2);
    if (bar % 2 === 0) {
      for (const n of CHORDS[step]) for (const d of [-7, 6]) this.voice('sawtooth', hz(n), at, BAR * 2, 0.022, 1.6, [this.filter], d);
      this.voice('sine', hz(ROOTS[step]), at, BAR * 2, 0.15, 0.5, [this.out]);
    }
    // Loose notes, with more silence than sound.
    for (let i = 0; i < 8; i++) {
      if (Math.random() > 0.2 + 0.16 * k) continue;
      const n = SCALE[Math.floor(Math.random() * SCALE.length)];
      this.voice('triangle', hz(n), at + i * BEAT * 0.5, 0.7, 0.035, 0.006, [this.out, this.space]);
    }
    if (k < 0.35) return;
    // Pulse: a sliding low note and a short metallic bell, distant heirs of phonk.
    for (const b of [0, 1.5, 2.5]) {
      const o = this.voice('sine', hz(ROOTS[step] + 12), at + b * BEAT, 0.5, 0.17 * k, 0.004, [this.out]);
      o.frequency.setTargetAtTime(hz(ROOTS[step]), at + b * BEAT + 0.02, 0.07);
    }
    for (const b of [0.5, 1.25, 2, 3, 3.5]) {
      const n = CHORDS[step][Math.floor(b * 2) % 4] + 12;
      for (const r of [1, 1.48]) this.voice('square', hz(n) * r, at + b * BEAT, 0.13, 0.009 * k, 0.002, [this.space]);
    }
  }
}
