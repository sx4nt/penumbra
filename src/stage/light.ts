import { UniformGroup } from 'pixi.js';
import { v3, v4array } from './gpu';
import type { Rgb } from './palette';
import { MAX_LIGHTS } from './shaders';

export interface Light { x: number; y: number; z: number; reach: number; color: Rgb; power: number }

/** Main light plus a small reserve of passing lights. */
export class LightRig {
  readonly group = new UniformGroup({ uLightPos: v4array(MAX_LIGHTS), uLightColor: v4array(MAX_LIGHTS), uAmbient: v3() } as any);
  readonly key: Light = { x: -240, y: -320, z: 420, reach: 1900, color: [1, 0.93, 0.82], power: 2.6 };
  ambient: Rgb = [0.5, 0.52, 0.58];
  ambientScale = 1;
  private extra: Light[] = [];

  add(light: Light): Light {
    // With no room left, the weakest goes: a new flash matters more than the remains of an old one.
    if (this.extra.length >= MAX_LIGHTS - 1) {
      this.extra.splice(this.extra.reduce((m, l, i, a) => (l.power < a[m].power ? i : m), 0), 1);
    }
    this.extra.push(light);
    return light;
  }

  remove(light: Light) { this.extra = this.extra.filter((l) => l !== light); }
  clear() { this.extra = []; }

  sync() {
    const { uLightPos: pos, uLightColor: color, uAmbient } = this.group.uniforms as unknown as Record<string, Float32Array>;
    for (let i = 0; i < MAX_LIGHTS; i++) {
      const l = i === 0 ? this.key : this.extra[i - 1];
      if (!l || l.power <= 0) { color.fill(0, i * 4, i * 4 + 4); continue; }
      pos.set([l.x, l.y, l.z, l.reach], i * 4);
      color.set([l.color[0] * l.power, l.color[1] * l.power, l.color[2] * l.power, 1], i * 4);
    }
    uAmbient.set(this.ambient.map((c) => c * this.ambientScale));
  }
}
