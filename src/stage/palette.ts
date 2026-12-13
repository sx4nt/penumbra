/** Colors in linear space; values above 1 feed the glow. */
export type Rgb = readonly [number, number, number];

export const INK = {
  ivory: [1.0, 0.86, 0.62],
  lamp: [1.15, 0.36, 0.05],
  ember: [1.0, 0.36, 0.06],
  crimson: [1.0, 0.035, 0.07],
  jade: [0.10, 1.0, 0.46],
  ultramarine: [0.07, 0.20, 1.0],
  gold: [1.0, 0.62, 0.14],
  ash: [0.55, 0.60, 0.70],
} as const satisfies Record<string, Rgb>;

export const scaleRgb = (c: Rgb, k: number): Rgb => [c[0] * k, c[1] * k, c[2] * k];

/** The scene light that shows on screen as the color `#rrggbb`, after the tone curve of the final composition. */
export function sceneColor(hex: string): Rgb {
  const channel = (i: number) => {
    const y = (parseInt(hex.slice(i, i + 2), 16) / 255) ** 2.2;
    // Inverse of y = x(2.51x + .03) / (x(2.43x + .59) + .14).
    const a = 2.51 - 2.43 * y, b = 0.03 - 0.59 * y, c = -0.14 * y;
    return (-b + Math.sqrt(b * b - 4 * a * c)) / (2 * a);
  };
  return [channel(1), channel(3), channel(5)];
}
