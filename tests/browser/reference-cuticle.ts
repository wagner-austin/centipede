/**
 * The plate cuticle as docs/plans/body-antennae.md ("The cuticle") specifies it, built independently of
 * src/model.ts: the code scatters each pit and socket over the texels round it into single-precision
 * arrays, while this gathers every texel's height and roughness from every feature, in double
 * precision. The maps are packed from a field as the same section says. The cuticle test checks the
 * packing against values worked by hand, then requires the game's field and maps to match these.
 */
import { held } from "../../src/util.js";
import { seededRandom } from "../../src/world/random.js";

/** The tile's side, in texels. */
export const TILE = 256;

/** A height and roughness field over the tile, texel (x, y) at y * TILE + x. */
export interface Field { readonly height: Float64Array; readonly rough: Float64Array; readonly n: number }

/** One pit or socket: its centre, radius, height profile and dullness. */
interface Feature { readonly cx: number; readonly cy: number; readonly r: number; readonly depth: (q: number) => number; readonly dull: number }

const ease = (f: number): number => f * f * (3 - 2 * f);
const wrap = (v: number, n: number): number => ((v % n) + n) % n;

/**
 * The cuticle field the plan gives for a seed.
 *
 * Args:
 *   seed (number): the seededRandom seed.
 *
 * Returns:
 *   Field: the field, double precision.
 */
export function referenceCuticle(seed: number): Field {
  const rng = seededRandom(seed), n = TILE;
  const octaves = [{ cells: 64, amp: 0.3 }, { cells: 128, amp: 0.15 }].map(o => ({ ...o, lattice: Array.from({ length: o.cells * o.cells }, () => rng()) }));
  const features: Feature[] = [];
  const draw = (count: number, base: number, depth: (q: number) => number, dull: number): void => {
    for (let i = 0; i < count; i++) {
      const cx = rng() * n, cy = rng() * n, r = base + rng();
      features.push({ cx, cy, r, depth, dull });
    }
  };
  draw(260, 1, q => -0.25 * Math.exp(-2 * q * q), 0.75);
  draw(40, 1.5, q => 0.25 * Math.exp(-2 * q * q) - 0.2 * Math.exp(-16 * q * q), 0.65);
  const height = new Float64Array(n * n), rough = new Float64Array(n * n);
  for (let ty = 0; ty < n; ty++) for (let tx = 0; tx < n; tx++) {
    let h = 0;
    for (const { cells, amp, lattice } of octaves) {
      const u = (tx / n) * cells, v = (ty / n) * cells, i = Math.floor(u), j = Math.floor(v), fu = ease(u - i), fv = ease(v - j);
      const c = (a: number, b: number): number => {
        const k = wrap(b, cells) * cells + wrap(a, cells);
        return held(lattice[k], k, lattice.length);
      };
      h += amp * (c(i, j) * (1 - fu) * (1 - fv) + c(i + 1, j) * fu * (1 - fv) + c(i, j + 1) * (1 - fu) * fv + c(i + 1, j + 1) * fu * fv);
    }
    let r = 0.5 - 0.2 * h;
    for (const f of features) {
      // the one place in the feature's square, unwrapped, that lands on this texel, if any
      const reach = Math.ceil(2 * f.r), x0 = Math.round(f.cx) - reach, y0 = Math.round(f.cy) - reach;
      const x = x0 + wrap(tx - x0, n), y = y0 + wrap(ty - y0, n);
      if (x - x0 > 2 * reach || y - y0 > 2 * reach) continue;
      const q = Math.hypot(x - f.cx, y - f.cy) / f.r;
      h += f.depth(q);
      r += (f.dull - r) * Math.exp(-2 * q * q);
    }
    height[ty * n + tx] = h;
    rough[ty * n + tx] = r;
  }
  return { height, rough, n };
}

/** A field's height and roughness at texel (x, y), wrapped. */
export interface Readable { readonly height: ArrayLike<number>; readonly rough: ArrayLike<number>; readonly n: number }

/**
 * The normal map's bytes for a field at a relief, as the plan packs them: image row n - 1 - y holds
 * tile row y, each texel red, green, blue, alpha.
 *
 * Args:
 *   f (Readable): the field.
 *   relief (number): the slope of a unit of height across one texel.
 *
 * Returns:
 *   Uint8Array: n * n * 4 bytes.
 */
export function referenceNormalBytes(f: Readable, relief: number): Uint8Array {
  const { n } = f, out = new Uint8Array(n * n * 4), h = (x: number, y: number): number => {
    const k = wrap(y, n) * n + wrap(x, n);
    return held(f.height[k], k, f.height.length);
  };
  const pack = (c: number): number => Math.round((c / 2 + 1 / 2) * 255);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const sx = (h(x + 1, y) - h(x - 1, y)) * relief, sy = (h(x, y + 1) - h(x, y - 1)) * relief, len = Math.hypot(sx, sy, 1);
    out.set([pack(-sx / len), pack(-sy / len), pack(1 / len), 255], ((n - 1 - y) * n + x) * 4);
  }
  return out;
}

/**
 * The roughness map's bytes for a field: grey at the roughness times 255, rounded, opaque, flipped as
 * the normal map is.
 *
 * Args:
 *   f (Readable): the field.
 *
 * Returns:
 *   Uint8Array: n * n * 4 bytes.
 */
export function referenceRoughBytes(f: Readable): Uint8Array {
  const { n } = f, out = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const k = y * n + x, g = Math.round(held(f.rough[k], k, f.rough.length) * 255);
    out.set([g, g, g, 255], ((n - 1 - y) * n + x) * 4);
  }
  return out;
}
