import { Geometry, Mesh, Shader, UniformGroup, type GlProgram, type TextureSource } from 'pixi.js';

type Uniform = { value: any; type: any; size?: number };
type Uniforms = Record<string, Uniform>;

export const f = (value = 0): Uniform => ({ value, type: 'f32' });
export const v2 = (x = 0, y = 0): Uniform => ({ value: new Float32Array([x, y]), type: 'vec2<f32>' });
export const v3 = (x = 0, y = 0, z = 0): Uniform => ({ value: new Float32Array([x, y, z]), type: 'vec3<f32>' });
export const v4 = (x = 0, y = 0, z = 0, w = 0): Uniform => ({ value: new Float32Array([x, y, z, w]), type: 'vec4<f32>' });
export const v4array = (n: number): Uniform => ({ value: new Float32Array(n * 4), type: 'vec4<f32>', size: n });

/** Rectangle in local coordinates with configurable UV. */
export function quad(x0: number, y0: number, x1: number, y1: number, uv: [number, number, number, number] = [0, 0, 1, 1]) {
  return new Geometry({
    attributes: {
      aPosition: new Float32Array([x0, y0, x1, y0, x1, y1, x0, y1]),
      aUV: new Float32Array([uv[0], uv[1], uv[2], uv[1], uv[2], uv[3], uv[0], uv[3]]),
    },
    indexBuffer: new Uint32Array([0, 1, 2, 0, 2, 3]),
  });
}

/** Mesh with its own set of uniforms and shared groups (lights, time). */
export class ShadedMesh {
  readonly mesh: Mesh<Geometry, Shader>;
  readonly u: Record<string, any>;

  constructor(
    glProgram: GlProgram, readonly geometry: Geometry, uniforms: Uniforms,
    textures: Record<string, TextureSource> = {}, shared: Record<string, UniformGroup> = {},
  ) {
    const own = new UniformGroup(uniforms as any);
    this.u = own.uniforms;
    this.mesh = new Mesh({ geometry, shader: new Shader({ glProgram, resources: { own, ...shared, ...textures } }) });
  }

  set(name: string, ...values: number[]) { (this.u[name] as Float32Array).set(values); }

  destroy() {
    // Releases the material's textures before someone destroys them.
    this.mesh.shader?.destroy();
    this.mesh.destroy();
    this.geometry.destroy(true);
  }
}
