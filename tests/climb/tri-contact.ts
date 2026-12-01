/**
 * Whether two triangles of one surface meet anywhere they should not: the pairwise test the climbing
 * oracle's solids are held to (mesh-solid.ts, board task 389b1076's obligation (d)). Triangles that
 * share no corner must be disjoint. Triangles that share one corner may meet only at it. Triangles that
 * share an edge may meet only along it, so they must not fold flat onto each other.
 *
 * The arithmetic is plain doubles over corners that are float32 scan vertices stood at a tree's scale.
 * A test that lands within PLANE_EPS of a decision (a corner on the other's plane, two planes parallel)
 * is not left to luck: it counts as touching, so a near contact fails by name rather than passing.
 */
import { held } from "../../src/util.js";

/** A point, x y z. */
export interface P3 { readonly x: number; readonly y: number; readonly z: number }

/** A triangle's three corners. */
export interface Tri3 extends ReadonlyArray<P3> { readonly 0: P3; readonly 1: P3; readonly 2: P3; readonly length: 3 }

/** A corner within this of the other triangle's plane, relative to the pair's size, counts as on it. */
export const PLANE_EPS = 1e-9;

const sub = (a: P3, b: P3): P3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const dot = (a: P3, b: P3): number => a.x * b.x + a.y * b.y + a.z * b.z;
const cross = (a: P3, b: P3): P3 => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });
const len = (a: P3): number => Math.sqrt(dot(a, a));
const same = (a: P3, b: P3): boolean => a.x === b.x && a.y === b.y && a.z === b.z;
const normal = (t: Tri3): P3 => cross(sub(t[1], t[0]), sub(t[2], t[0]));

/** How two triangles meet: not at all, only where their shared corners allow, or somewhere else. */
export enum Contact { Apart = "apart", Shared = "shared", Crossing = "crossing" }

/** A point's signed distance from triangle t's plane, snapped to 0 within tol. */
function side(t: Tri3, p: P3, tol: number): number {
  const n = normal(t), v = dot(n, sub(p, t[0])) / len(n);
  return Math.abs(v) <= tol ? 0 : v;
}

/**
 * The stretch of the line through o along u that triangle t covers, given its corners' signed
 * distances s from the other triangle's plane: the interval of the line's parameter, or null when t
 * misses that plane.
 */
function interval(t: Tri3, s: readonly number[], o: P3, u: P3): readonly [number, number] | null {
  const along: number[] = [];
  for (let i = 0; i < 3; i++) {
    const p = held(t[i], i, t.length), q = held(t[(i + 1) % 3], (i + 1) % 3, t.length), sp = held(s[i], i, s.length), sq = held(s[(i + 1) % 3], (i + 1) % 3, s.length), tp = dot(sub(p, o), u);
    if (sp === 0) along.push(tp);
    if ((sp < 0 && sq > 0) || (sp > 0 && sq < 0)) along.push(tp + (sp / (sp - sq)) * (dot(sub(q, o), u) - tp));
  }
  return along.length === 0 ? null : [Math.min(...along), Math.max(...along)];
}

/** Whether two coplanar triangles overlap or touch: no edge of either, turned in the plane, separates them. */
function coplanarTouch(t1: Tri3, t2: Tri3, n: P3, tol: number): boolean {
  for (const t of [t1, t2]) for (let i = 0; i < 3; i++) {
    const axis = cross(n, sub(held(t[(i + 1) % 3], (i + 1) % 3, t.length), held(t[i], i, t.length))), scale = len(axis);
    const lo = (q: Tri3): number => Math.min(...q.map(p => dot(p, axis))), hi = (q: Tri3): number => Math.max(...q.map(p => dot(p, axis)));
    if (hi(t1) < lo(t2) - tol * scale || hi(t2) < lo(t1) - tol * scale) return false;
  }
  return true;
}

/** The corners of t that are not v, in order. */
function others(t: Tri3, shared: readonly P3[]): P3[] {
  return t.filter(p => !shared.some(q => same(p, q)));
}

/**
 * Whether two coplanar triangles sharing corner v overlap past it: whether their wedges at v, as
 * angles in the plane, overlap in more than a ray.
 */
function coplanarPastCorner(t1: Tri3, t2: Tri3, v: P3, n: P3): boolean {
  const corners = others(t1, [v]);
  const ref = sub(held(corners[0], 0, corners.length), v), across = cross(n, ref);
  const angle = (p: P3): number => { const d = sub(p, v); return Math.atan2(dot(d, across) / len(across), dot(d, ref) / len(ref)); };
  const wedge = (t: Tri3): readonly [number, number] => {
    const ends = others(t, [v]).map(angle), lo = Math.min(held(ends[0], 0, ends.length), held(ends[1], 1, ends.length)), hi = Math.max(held(ends[0], 0, ends.length), held(ends[1], 1, ends.length));
    // a triangle's corner is less than a half turn, so its wedge is the smaller turn between its edges
    return hi - lo > Math.PI ? [hi, lo + 2 * Math.PI] : [lo, hi];
  };
  const [a0, a1] = wedge(t1), [b0, b1] = wedge(t2);
  return [-2 * Math.PI, 0, 2 * Math.PI].some(k => Math.min(a1, b1 + k) - Math.max(a0, b0 + k) > PLANE_EPS);
}

/**
 * How two triangles meet, their shared corners being those equal by value (the solid's vertices are
 * welded, so a shared vertex is the same point).
 *
 * Args:
 *   t1, t2 (Tri3): the triangles' corners.
 *
 * Returns:
 *   Contact: Apart when they share no corner and do not meet; Shared when they meet only at the
 *   corner or edge they share; Crossing when they meet anywhere else: the same three corners, a
 *   shared-edge pair folded flat onto each other, a shared-corner pair overlapping past it, or a
 *   pair sharing nothing that touches or crosses.
 */
export function contact(t1: Tri3, t2: Tri3): Contact {
  const shared = t1.filter(p => t2.some(q => same(p, q)));
  const size = Math.max(...[...t1, ...t2].map(p => len(sub(p, t1[0])))), tol = PLANE_EPS * size;
  if (shared.length === 3) return Contact.Crossing;
  if (shared.length === 2) {
    // planes at an angle meet in the shared edge's line alone, so the triangles meet only along the
    // edge; flat onto each other with their far corners on the same side of it, they overlap
    const corners1 = others(t1, shared);
    const far1 = held(corners1[0], 0, corners1.length);
    const corners2 = others(t2, shared);
    const far2 = held(corners2[0], 0, corners2.length);
    if (side(t1, far2, tol) !== 0) return Contact.Shared;
    const a = held(shared[0], 0, shared.length), e = sub(held(shared[1], 1, shared.length), a), n = normal(t1);
    const across = (p: P3): number => dot(cross(e, sub(p, a)), n);
    return across(far1) * across(far2) > 0 ? Contact.Crossing : Contact.Shared;
  }
  const none = shared.length === 0 ? Contact.Apart : Contact.Shared;
  const s1 = t1.map(p => side(t2, p, tol)), s2 = t2.map(p => side(t1, p, tol));
  if ([s1, s2].some(s => s.every(v => v > 0) || s.every(v => v < 0))) return none;
  const n1 = normal(t1), n2 = normal(t2), u = cross(n1, n2), ul = len(u);
  if (ul <= PLANE_EPS * len(n1) * len(n2)) {
    // parallel planes that are not apart are one plane
    if (shared.length === 0) return coplanarTouch(t1, t2, n1, tol) ? Contact.Crossing : Contact.Apart;
    return coplanarPastCorner(t1, t2, held(shared[0], 0, shared.length), n1) ? Contact.Crossing : Contact.Shared;
  }
  const i1 = interval(t1, s1, t1[0], u), i2 = interval(t2, s2, t1[0], u);
  if (i1 === null || i2 === null) return none;
  const lo = Math.max(i1[0], i2[0]), hi = Math.min(i1[1], i2[1]);
  // sharing nothing, any overlap is a contact; sharing a corner, which lies in both intervals, only a
  // stretch past it is
  if (shared.length === 0) return hi >= lo - tol * ul ? Contact.Crossing : Contact.Apart;
  return hi - lo > tol * ul ? Contact.Crossing : Contact.Shared;
}
