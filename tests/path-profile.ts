/**
 * A reference surface the trail's tests are worked against: a profile, a chain of straight pieces in
 * (z, y), drawn out along x, with the solid on each piece's right going from its first corner to its
 * next. Its nearest point is found exactly, the way Surface.nearest answers: the nearest point of any
 * piece (the more squarely faced of two as near), the way out the direction from it toward the point
 * asked about, turned back where that point is inside, or the piece's own where it is on the surface;
 * and a point farther than the reach from every piece is refused as SURFACE_NONE.
 */
import type { SurfaceHit } from "../src/surface.js";
import type { PathSurface } from "../src/trail.js";
import { held } from "../src/util.js";

/** A corner of the profile. */
export interface Corner { readonly z: number; readonly y: number }

/**
 * The surface of a profile.
 *
 * Args:
 *   corners (readonly Corner[]): the profile's corners in order, at least two.
 *
 * Returns:
 *   PathSurface: its nearest point.
 */
export function profile(corners: readonly Corner[]): PathSurface {
  const pieces = corners.slice(1).map((b, k) => {
    const a = held(corners[k], k, corners.length), dz = b.z - a.z, dy = b.y - a.y, len = Math.hypot(dz, dy);
    // the way out of a piece running (dz, dy) with the solid on its right: (dz, dy) turned left
    return { a, dz, dy, len, nz: -dy / len, ny: dz / len };
  });
  return {
    nearest(x: number, y: number, z: number, reach: number, out: SurfaceHit): SurfaceHit {
      let best = Infinity, square = -1;
      for (const p of pieces) {
        const t = Math.min(1, Math.max(0, ((z - p.a.z) * p.dz + (y - p.a.y) * p.dy) / (p.len * p.len)));
        const qz = p.a.z + p.dz * t, qy = p.a.y + p.dy * t, d = Math.hypot(z - qz, y - qy);
        const facing = (z - qz) * p.nz + (y - qy) * p.ny;
        if (d > best || (d === best && Math.abs(facing) <= square)) continue;
        best = d; square = Math.abs(facing);
        const side = facing < 0 ? -1 : 1;
        out.x = x; out.y = qy; out.z = qz; out.nx = 0;
        out.ny = d > 0 ? (side * (y - qy)) / d : p.ny;
        out.nz = d > 0 ? (side * (z - qz)) / d : p.nz;
        out.gap = side * d;
      }
      if (best > reach) throw new Error(`SURFACE_NONE: nothing within ${String(reach)} of (${String(x)}, ${String(y)}, ${String(z)})`);
      return out;
    },
  };
}
