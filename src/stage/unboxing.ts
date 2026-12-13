import { KING, QUEEN, makePiece, type Piece } from '../core/types';
import { RARITIES, SKINS, type Rarity, type SkinId } from '../skins/catalog';
import { MOODS } from './climate';
import type { StageSet } from './director';
import type { Point } from './geometry';
import type { Light } from './light';
import { INK, type Rgb } from './palette';
import type { PieceView } from './pieces';
import { BOX } from './silhouettes';
import { ease, lerp } from './timeline';

/** The dark floor beyond the board: far enough that no square is ever in the picture. */
const FLOOR: Point = { x: 0, y: -1750 };
const SIZE = 2.5;

/** The opening of a box, away from the board and with pieces of its own. */
export class Unboxing {
  /** A box is being opened and the camera belongs to it. */
  open = false;
  /** 1 = the picture is fully lit, 0 = black; leaving the board and coming back happen in the dark. */
  shutter = 1;
  private readonly cast = new Set<PieceView>();

  constructor(private readonly s: StageSet, private readonly intensity: () => number) {}

  private at(x: number, y = 0): Point { return { x: FLOOR.x + x, y: FLOOR.y + y }; }

  private actor(piece: Piece, x: number, skin: SkinId): PieceView {
    const p = this.at(x), v = this.s.pieces.add(piece, p.x, p.y, skin);
    v.scale = SIZE;
    this.cast.add(v);
    return v;
  }

  private spot(x: number, y: number, z: number, reach: number, color: Rgb, power: number): Light {
    return this.s.lights.add({ ...this.at(x, y), z, reach, color, power });
  }

  private async blink(to: 0 | 1, dur: number) { const from = this.shutter; await this.s.timeline.tween(dur, (k) => { this.shutter = lerp(from, to, k); }, ease.linear); }

  /** The skin stays on show until `leave` settles. Whatever happens inside, the board always returns. */
  async play(skin: SkinId, leave: Promise<unknown>, revealed: () => void) {
    const { camera, climate, lights, fx } = this.s;
    await this.blink(0, 0.12);
    this.open = true;
    try {
      lights.clear();
      climate.set(MOODS.unboxing); climate.cut();
      await this.perform(skin, revealed);
      await leave;
      await this.blink(0, 0.12);
    } finally {
      for (const v of this.cast) this.s.pieces.remove(v);
      this.cast.clear();
      fx.clear(); lights.clear();
      this.open = false;
      camera.rest(); camera.cut();
      void this.blink(1, 0.16);
    }
  }

  /** The box drops, strains against the light inside and bursts. */
  private async perform(skin: SkinId, revealed: () => void) {
    const { timeline, fx, camera, pieces } = this.s, k1 = this.intensity();
    const rarity: Rarity = SKINS[skin].rarity ?? 'common', { ink } = RARITIES[rarity], rank = Object.keys(RARITIES).indexOf(rarity);
    const box = this.actor(BOX | 8, 0, 'original');
    camera.frame({ ...this.at(0), zoom: 1.15, angle: 0 }); camera.cut();
    camera.frame({ ...this.at(0), zoom: 1.4, angle: 0 }, 1.2);
    const front = this.spot(-260, -280, 230, 950, INK.ivory, 5), inside = this.spot(0, 20, 60, 520, ink, 0);
    box.innerInk = ink;
    void this.blink(1, 0.1);
    await timeline.tween(0.32, (k) => { box.height = 420 * (1 - k); }, ease.inQuad);
    this.s.cue({ name: 'drop', power: 1, pan: 0 });
    camera.shake(0.35 * k1);
    fx.particles.burst({ at: this.at(0, 100), count: 40, ink: INK.ivory, speed: [80, 420], size: [1.6, 4], life: [0.3, 0.8], power: 0.6, radius: 110, drag: 4 });
    await timeline.wait(0.3);
    // Each pull is stronger and lets out more of the color.
    this.s.cue({ name: 'strain', power: 1, pan: 0 });
    for (let i = 1; i <= 3; i++) {
      const before = box.inner, power = inside.power;
      await timeline.tween(0.30, (k) => {
        box.sway = Math.sin(k * 30) * 5 * i * (1 - k); box.angle = Math.sin(k * 26) * 0.018 * i * (1 - k);
        box.inner = lerp(before, 1.4 * i, k); inside.power = lerp(power, (2 + rank) * i, k);
      }, ease.linear);
      await timeline.wait(0.06);
    }
    await timeline.tween(0.16, (k) => { box.scale = SIZE * (1 + 0.1 * k); box.flashInk = ink; box.flash = 0.7 * k; }, ease.inQuad);
    pieces.shatter(box, [0, -40], ink, 12);
    this.cast.delete(box);
    this.s.cue({ name: rank >= 2 ? 'marvel' : 'reveal', power: 1, pan: 0 });
    camera.shake((0.4 + 0.15 * rank) * k1);
    fx.ring(this.at(0), ink, 520 + 120 * rank, 1, 1.8);
    fx.particles.burst({ at: this.at(0), count: 90 + 40 * rank, ink, speed: [160, 900], size: [2, 5], life: [0.6, 1.8], power: 1.8, radius: 120, drag: 2.4 });
    const halo = fx.corona(this.at(0, -12), ink, 150);
    void timeline.tween(0.7, (k) => {
      halo.power = (0.55 + 0.15 * rank) * k; halo.open = lerp(0.5, 1.08, k);
      inside.power = lerp(16, 0, k); front.power = lerp(5, 1.7, k);
    });
    // White and Black side by side: a skin always brings both. Each gets the light its color needs.
    this.spot(300, -220, 200, 620, INK.ivory, 5);
    const pair = [this.actor(makePiece(0, KING), -125, skin), this.actor(makePiece(1, QUEEN), 125, skin)];
    for (const v of pair) { v.dissolve = 1; v.dissolveInk = ink; v.scale = SIZE * 0.86; }
    await timeline.tween(0.5, (k) => { for (const v of pair) { v.dissolve = 1 - k; v.height = 80 * (1 - k); } }, ease.outQuad);
    revealed();
  }
}
