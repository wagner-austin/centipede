/**
 * How far a point, a limb and a patch of body are clear of the delivered bark, read from the closed
 * solids mesh-solid.ts builds out of the drawn meshes and never from the game's own contact queries
 * (board task 389b1076's tolerance design, v4, accepted by Codex in message 6058).
 *
 * A point's distance is to the Euclidean nearest point of any triangle. Its sign is the side of the
 * angle-weighted pseudonormal of the feature that nearest point lies on (Baerentzen and Aanaes,
 * "Signed distance computation using the angle weighted pseudonormal", IEEE TVCG 11(3), 2005): the
 * face's normal inside a face; the sum of its two faces' normals on an edge; at a vertex, each face's
 * normal weighted by its angle there. The sign is exact for a closed, embedded, manifold surface,
 * which is what mesh-solid.ts refuses anything less than.
 *
 * The signed distance is 1-Lipschitz, so a limb (a segment swept by a radius) is bounded by
 * sampling: a stretch of length L whose middle is d clear is clear by at least d - L / 2 everywhere.
 * A limb is halved until each stretch is either proved clear of the floor asked or no longer than
 * h, which leaves the bound within h / 2 of the truth. A body patch is cut into triangles no edge of
 * which is longer than h, each point of which is within h / sqrt(3) of a corner.
 */
import { held } from "../../src/util.js";
import { triCorners, type Solid } from "./mesh-solid.js";
import type { P3 } from "./tri-contact.js";

/** The closest-point feature of a triangle: inside its face, on one of its edges, or at one of its corners. */
export enum Feature { Face = "face", Edge = "edge", Vertex = "vertex" }

/** The nearest bark to a point: its signed distance (negative inside the wood), where, and on which solid, triangle and feature. */
export interface BarkNear {
  readonly distance: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly solid: string;
  readonly tri: number;
  readonly feature: Feature;
}

/** A solid's own lookups: unit face normals, pseudonormals for each vertex and each edge, and its hash. */
interface Indexed {
  readonly solid: Solid;
  readonly face: Float64Array;
  readonly vertex: Float64Array;
  /** Each edge's pseudonormal by its key min * n + max, n the vertex count. */
  readonly edge: Map<number, readonly [number, number, number]>;
  readonly hash: Map<string, number[]>;
  /** The solid's bounds. */
  readonly lo: readonly number[];
  readonly hi: readonly number[];
}

/** The closest point of a triangle to p, and which of its features it lies on: corner or edge by index. */
interface Closest { x: number; y: number; z: number; feature: Feature; which: number }

/**
 * The point of triangle abc nearest p and its feature (Ericson, Real-Time Collision Detection, 5.1.5).
 * Corner `which` is 0, 1, 2 for a, b, c; edge `which` is 0, 1, 2 for ab, bc, ca.
 */
export function closestFeature(p: P3, a: P3, b: P3, c: P3, out: Closest): Closest {
  const set = (x: number, y: number, z: number, feature: Feature, which: number): Closest => {
    out.x = x; out.y = y; out.z = z; out.feature = feature; out.which = which;
    return out;
  };
  const abx = b.x - a.x, aby = b.y - a.y, abz = b.z - a.z, acx = c.x - a.x, acy = c.y - a.y, acz = c.z - a.z;
  const apx = p.x - a.x, apy = p.y - a.y, apz = p.z - a.z;
  const d1 = abx * apx + aby * apy + abz * apz, d2 = acx * apx + acy * apy + acz * apz;
  if (d1 <= 0 && d2 <= 0) return set(a.x, a.y, a.z, Feature.Vertex, 0);
  const bpx = p.x - b.x, bpy = p.y - b.y, bpz = p.z - b.z;
  const d3 = abx * bpx + aby * bpy + abz * bpz, d4 = acx * bpx + acy * bpy + acz * bpz;
  if (d3 >= 0 && d4 <= d3) return set(b.x, b.y, b.z, Feature.Vertex, 1);
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) { const v = d1 / (d1 - d3); return set(a.x + v * abx, a.y + v * aby, a.z + v * abz, Feature.Edge, 0); }
  const cpx = p.x - c.x, cpy = p.y - c.y, cpz = p.z - c.z;
  const d5 = abx * cpx + aby * cpy + abz * cpz, d6 = acx * cpx + acy * cpy + acz * cpz;
  if (d6 >= 0 && d5 <= d6) return set(c.x, c.y, c.z, Feature.Vertex, 2);
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) { const w = d2 / (d2 - d6); return set(a.x + w * acx, a.y + w * acy, a.z + w * acz, Feature.Edge, 2); }
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
    const w = (d4 - d3) / (d4 - d3 + (d5 - d6));
    return set(b.x + w * (c.x - b.x), b.y + w * (c.y - b.y), b.z + w * (c.z - b.z), Feature.Edge, 1);
  }
  const denom = 1 / (va + vb + vc), v = vb * denom, w = vc * denom;
  return set(a.x + abx * v + acx * w, a.y + aby * v + acy * w, a.z + abz * v + acz * w, Feature.Face, 0);
}

const corner = (s: Solid, v: number): P3 => ({ x: held(s.positions[v * 3], v * 3, s.positions.length), y: held(s.positions[v * 3 + 1], v * 3 + 1, s.positions.length), z: held(s.positions[v * 3 + 2], v * 3 + 2, s.positions.length) });

/** A solid's face normals, angle-weighted vertex pseudonormals, edge pseudonormals and hash of cubes of side `cell`. */
function indexSolid(solid: Solid, cell: number): Indexed {
  const nTri = solid.tris.length / 3, n = solid.positions.length / 3;
  const face = new Float64Array(nTri * 3), vertex = new Float64Array(n * 3), edge = new Map<number, readonly [number, number, number]>();
  const hash = new Map<string, number[]>(), cube = (q: number): number => Math.floor(q / cell);
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let v = 0; v < n; v++) for (let axis = 0; axis < 3; axis++) {
    lo[axis] = Math.min(held(lo[axis], axis, lo.length), held(solid.positions[v * 3 + axis], v * 3 + axis, solid.positions.length));
    hi[axis] = Math.max(held(hi[axis], axis, hi.length), held(solid.positions[v * 3 + axis], v * 3 + axis, solid.positions.length));
  }
  for (let t = 0; t < nTri; t++) {
    const ids = [0, 1, 2].map(c => { const k = t * 3 + c; return held(solid.tris[k], k, solid.tris.length); }), [a, b, c] = triCorners(solid, t);
    const ux = b.x - a.x, uy = b.y - a.y, uz = b.z - a.z, wx = c.x - a.x, wy = c.y - a.y, wz = c.z - a.z;
    const nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx, l = Math.hypot(nx, ny, nz);
    face.set([nx / l, ny / l, nz / l], t * 3);
    const pts = [a, b, c];
    for (let k = 0; k < 3; k++) {
      // the angle at corner k, between its two edges
      const o = held(pts[k], k, pts.length), p = held(pts[(k + 1) % 3], (k + 1) % 3, pts.length), q = held(pts[(k + 2) % 3], (k + 2) % 3, pts.length);
      const ex = p.x - o.x, ey = p.y - o.y, ez = p.z - o.z, fx = q.x - o.x, fy = q.y - o.y, fz = q.z - o.z;
      const angle = Math.acos(Math.max(-1, Math.min(1, (ex * fx + ey * fy + ez * fz) / (Math.hypot(ex, ey, ez) * Math.hypot(fx, fy, fz)))));
      const v = held(ids[k], k, ids.length);
      for (let axis = 0; axis < 3; axis++) vertex[v * 3 + axis] = held(vertex[v * 3 + axis], v * 3 + axis, vertex.length) + angle * held(face[t * 3 + axis], t * 3 + axis, face.length);
      const u = held(ids[k], k, ids.length), w = held(ids[(k + 1) % 3], (k + 1) % 3, ids.length), key = Math.min(u, w) * n + Math.max(u, w), accumulated = edge.get(key) ?? [0, 0, 0];
      edge.set(key, [accumulated[0] + held(face[t * 3], t * 3, face.length), accumulated[1] + held(face[t * 3 + 1], t * 3 + 1, face.length), accumulated[2] + held(face[t * 3 + 2], t * 3 + 2, face.length)]);
    }
    for (let i = cube(Math.min(a.x, b.x, c.x)); i <= cube(Math.max(a.x, b.x, c.x)); i++) {
      for (let j = cube(Math.min(a.y, b.y, c.y)); j <= cube(Math.max(a.y, b.y, c.y)); j++) {
        for (let k = cube(Math.min(a.z, b.z, c.z)); k <= cube(Math.max(a.z, b.z, c.z)); k++) {
          const key = `${String(i)},${String(j)},${String(k)}`, list = hash.get(key);
          if (list) list.push(t); else hash.set(key, [t]);
        }
      }
    }
  }
  return { solid, face, vertex, edge, hash, lo, hi };
}

/**
 * The solid's winding number about p: the solid angle its triangles subtend at p over 4 pi (Van
 * Oosterom and Strackee, "The solid angle of a plane triangle", IEEE Trans. Biomed. Eng. 30(2),
 * 1983), 1 inside a closed outward surface and 0 outside.
 */
export function winding(s: Pick<Solid, "positions" | "tris">, p: P3): number {
  let sum = 0;
  for (let t = 0; t < s.tris.length / 3; t++) {
    const [q, r, u] = triCorners(s, t);
    const ax = q.x - p.x, ay = q.y - p.y, az = q.z - p.z, bx = r.x - p.x, by = r.y - p.y, bz = r.z - p.z, cx = u.x - p.x, cy = u.y - p.y, cz = u.z - p.z;
    const la = Math.hypot(ax, ay, az), lb = Math.hypot(bx, by, bz), lc = Math.hypot(cx, cy, cz);
    const det = ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx);
    const den = la * lb * lc + (ax * bx + ay * by + az * bz) * lc + (ax * cx + ay * cy + az * cz) * lb + (bx * cx + by * cy + bz * cz) * la;
    sum += 2 * Math.atan2(det, den);
  }
  return sum / (4 * Math.PI);
}

/** The delivered bark's signed distance, and the limb and patch bounds built on it. */
export class CapsuleOracle {
  private readonly solids: readonly Indexed[];
  private readonly cell: number;
  private readonly hit: Closest = { x: NaN, y: NaN, z: NaN, feature: Feature.Face, which: 0 };

  /**
   * Args:
   *   solids (readonly Solid[]): closed, embedded, manifold solids (mesh-solid.ts's drawnSolids).
   *   cell (number): the hash cube's side: a search reads the cubes within its reach.
   */
  constructor(solids: readonly Solid[], cell: number) {
    this.cell = cell;
    this.solids = solids.map(s => indexSolid(s, cell));
  }

  /**
   * The nearest bark to p within reach, signed by its feature's pseudonormal, or null when no bark
   * is within reach (so p is at least that clear of every solid).
   */
  nearest(p: P3, reach: number): BarkNear | null {
    let best: BarkNear | null = null, bestD = reach, bestSide = NaN;
    const cube = (q: number): number => Math.floor(q / this.cell);
    for (const ix of this.solids) {
      const s = ix.solid, seen = new Set<number>();
      for (let i = cube(p.x - reach); i <= cube(p.x + reach); i++) for (let j = cube(p.y - reach); j <= cube(p.y + reach); j++) {
        for (let k = cube(p.z - reach); k <= cube(p.z + reach); k++) {
          for (const t of ix.hash.get(`${String(i)},${String(j)},${String(k)}`) ?? []) {
            if (seen.has(t)) continue;
            seen.add(t);
            const ids = [0, 1, 2].map(c => { const k = t * 3 + c; return held(s.tris[k], k, s.tris.length); });
            const q = closestFeature(p, corner(s, held(ids[0], 0, ids.length)), corner(s, held(ids[1], 1, ids.length)), corner(s, held(ids[2], 2, ids.length)), this.hit);
            const dx = p.x - q.x, dy = p.y - q.y, dz = p.z - q.z, d = Math.hypot(dx, dy, dz);
            if (d > bestD) continue;
            const [nx, ny, nz] = this.pseudonormal(ix, t, ids, q);
            // the sign is only the nearest feature's to give: a farther candidate's may be anything
            bestSide = dx * nx + dy * ny + dz * nz;
            bestD = d;
            best = { distance: bestSide < 0 ? -d : d, x: q.x, y: q.y, z: q.z, solid: s.name, tri: t, feature: q.feature };
          }
        }
      }
    }
    if (best !== null && best.distance !== 0 && bestSide === 0) {
      throw new Error(`ORACLE_SIDE_UNDECIDED: (${String(p.x)}, ${String(p.y)}, ${String(p.z)}) lies along ${best.solid}'s surface at triangle ${String(best.tri)}`);
    }
    return best;
  }

  /** The pseudonormal of the feature q lies on, of triangle t with vertices ids. */
  private pseudonormal(ix: Indexed, t: number, ids: readonly number[], q: Closest): readonly [number, number, number] {
    if (q.feature === Feature.Face) return [held(ix.face[t * 3], t * 3, ix.face.length), held(ix.face[t * 3 + 1], t * 3 + 1, ix.face.length), held(ix.face[t * 3 + 2], t * 3 + 2, ix.face.length)];
    if (q.feature === Feature.Vertex) {
      const v = held(ids[q.which], q.which, ids.length);
      return [held(ix.vertex[v * 3], v * 3, ix.vertex.length), held(ix.vertex[v * 3 + 1], v * 3 + 1, ix.vertex.length), held(ix.vertex[v * 3 + 2], v * 3 + 2, ix.vertex.length)];
    }
    const n = ix.solid.positions.length / 3, u = held(ids[q.which], q.which, ids.length), w = held(ids[(q.which + 1) % 3], (q.which + 1) % 3, ids.length);
    const e = ix.edge.get(Math.min(u, w) * n + Math.max(u, w));
    if (e === undefined) throw new Error(`ORACLE_EDGE_UNKNOWN: ${ix.solid.name}'s edge ${String(u)}-${String(w)}`);
    return e;
  }

  /**
   * A lower bound on p's signed distance from the bark: the distance itself when bark is within
   * reach; `reach` when none is and p is outside every solid; and when p is inside one deeper than
   * reach (its winding number 1), the distance itself, found by widening the search until it meets
   * that solid's bark.
   */
  signed(p: P3, reach: number): number {
    const near = this.nearest(p, reach);
    if (near !== null) return near.distance;
    for (const ix of this.solids) {
      const inBox = [p.x, p.y, p.z].every((q, axis) => q >= held(ix.lo[axis], axis, ix.lo.length) && q <= held(ix.hi[axis], axis, ix.hi.length));
      if (!inBox || winding(ix.solid, p) < 0.5) continue;
      for (let wide = reach * 2; ; wide *= 2) {
        const deep = this.nearest(p, wide);
        if (deep !== null) return deep.distance;
      }
    }
    return reach;
  }

  /**
   * A lower bound on how far the limb from a to b, of radius r, is clear of the bark (negative: how
   * deep in), never more than h / 2 below the truth wherever it is under `floor`. Stretches proved
   * at least `floor` clear are not refined, and the bound returned is then at least `floor`.
   *
   * Args:
   *   a, b (P3): the limb's ends.
   *   r (number): its radius.
   *   h (number): the longest stretch sampled once.
   *   floor (number): the clearance past which no more is asked.
   *   reach (number): the search's reach, at least floor + r + |ab| / 2.
   *
   * Returns:
   *   number: the bound.
   */
  limb(a: P3, b: P3, r: number, h: number, floor: number, reach: number): number {
    const go = (ax: number, ay: number, az: number, bx: number, by: number, bz: number): number => {
      const len = Math.hypot(bx - ax, by - ay, bz - az), mid = { x: (ax + bx) / 2, y: (ay + by) / 2, z: (az + bz) / 2 };
      const bound = this.signed(mid, reach) - r - len / 2;
      if (bound >= floor || len <= h) return bound;
      return Math.min(go(ax, ay, az, mid.x, mid.y, mid.z), go(mid.x, mid.y, mid.z, bx, by, bz));
    };
    return go(a.x, a.y, a.z, b.x, b.y, b.z);
  }

  /**
   * A lower bound on how far triangle abc of a body's surface is clear of the bark, never more than
   * h / sqrt(3) below the truth: the triangle is cut into n^2 copies of itself, n the least that
   * makes every edge at most h, and each corner of the cut is measured.
   */
  patch(a: P3, b: P3, c: P3, h: number, reach: number): number {
    const n = Math.max(1, Math.ceil(Math.max(Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z), Math.hypot(c.x - b.x, c.y - b.y, c.z - b.z), Math.hypot(a.x - c.x, a.y - c.y, a.z - c.z)) / h));
    let low = Infinity;
    for (let i = 0; i <= n; i++) for (let j = 0; i + j <= n; j++) {
      const u = i / n, v = j / n, w = 1 - u - v;
      low = Math.min(low, this.signed({ x: w * a.x + u * b.x + v * c.x, y: w * a.y + u * b.y + v * c.y, z: w * a.z + u * b.z + v * c.z }, reach));
    }
    return low - h / Math.sqrt(3);
  }
}
