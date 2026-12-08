/**
 * An oracle for bark contact that reads only the delivered tree meshes, never the production contact
 * queries: every built bark triangle (the scanned trunk and its limbs) is read back from its
 * geometry in world space, hashed by the cells its bounds touch, and a point is inside bark when the
 * nearest triangle of some solid (a mesh's userData.component) lies in front of it, the point more than
 * the tolerance behind that triangle's face. Triangles face the way three.js draws them, so a mesh
 * wound or normalled wrongly reads as wrong here.
 *
 * Also gathers what the oracle checks on a centipede: every walking leg's femur, tibia and tarsus
 * sampled along their length with the foot, the belly and flank points measure.ts takes on each
 * segment, and the points along both antennae.
 */
import * as THREE from "three";
import type { Centipede } from "../../src/centipede.js";
import { SEGMENTS, segWidth } from "../../src/dimensions.js";
import { bellyPoints } from "../../src/measure.js";
import { held } from "../../src/util.js";

/** No leg or body point more than this inside the delivered bark (docs/plans/trees.md, Traversal): 0.15 mm. */
export const BARK_TOLERANCE = 0.02;
/** Hash cell side and the reach used for penetration checks. Nearest queries state their own reach. */
const CELL = 2;

interface Tri { readonly a: THREE.Vector3; readonly b: THREE.Vector3; readonly c: THREE.Vector3; readonly n: THREE.Vector3; readonly solid: string }

/** A column's own small integer: no two XY columns within 8000 units of the origin share one. */
const key = (i: number, j: number): number => (i + 4096) * 8192 + (j + 4096);

// Closest-point queries are synchronous; their temporaries never escape into the stored triangles.
const ab = new THREE.Vector3(), ac = new THREE.Vector3(), ap = new THREE.Vector3();
const bp = new THREE.Vector3(), cp = new THREE.Vector3(), bc = new THREE.Vector3();

/** The point of triangle abc nearest p (Ericson, Real-Time Collision Detection, 5.1.5), written to out. */
export function closestOnTriangle(p: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
  ab.subVectors(b, a); ac.subVectors(c, a); ap.subVectors(p, a);
  const d1 = ab.dot(ap), d2 = ac.dot(ap);
  if (d1 <= 0 && d2 <= 0) return out.copy(a);
  bp.subVectors(p, b);
  const d3 = ab.dot(bp), d4 = ac.dot(bp);
  if (d3 >= 0 && d4 <= d3) return out.copy(b);
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) return out.copy(a).addScaledVector(ab, d1 / (d1 - d3));
  cp.subVectors(p, c);
  const d5 = ab.dot(cp), d6 = ac.dot(cp);
  if (d6 >= 0 && d5 <= d6) return out.copy(c);
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) return out.copy(a).addScaledVector(ac, d2 / (d2 - d6));
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) return out.copy(b).addScaledVector(bc.subVectors(c, b), (d4 - d3) / (d4 - d3 + (d5 - d6)));
  const denom = 1 / (va + vb + vc);
  return out.copy(a).addScaledVector(ab, vb * denom).addScaledVector(ac, vc * denom);
}

/** The nearest bark of one solid to a point: how far behind (negative) or in front of its face, and which triangle. */
export interface Nearest { readonly solid: string; readonly distance: number; readonly signed: number; readonly tri: Tri }

export class BarkOracle {
  private readonly cells = new Map<number, Map<number, Tri[]>>();
  private readonly neighborhoods = new Map<string, readonly Tri[]>();
  private readonly read = new Set<THREE.Mesh>();
  triangles = 0;

  /** Read every bark mesh not yet read: its triangles in world space, each hashed into the cells its bounds touch. */
  index(meshes: readonly THREE.Mesh[]): void {
    for (const mesh of meshes) {
      if (this.read.has(mesh)) continue;
      this.read.add(mesh);
      this.neighborhoods.clear();
      mesh.updateWorldMatrix(true, false);
      const pos = mesh.geometry.getAttribute("position"), idx = mesh.geometry.getIndex();
      if (idx === null) throw new Error(`BARK_MESH_UNINDEXED: ${mesh.name}`);
      const solid = `${mesh.name.split(":").slice(0, 2).join(":")}:${String(mesh.userData["component"])}`;
      const v = (i: number): THREE.Vector3 => new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
      for (let t = 0; t < idx.count; t += 3) {
        const a = v(idx.getX(t)), b = v(idx.getX(t + 1)), c = v(idx.getX(t + 2));
        const n = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a));
        if (n.lengthSq() === 0) continue;
        n.normalize();
        const tri = { a, b, c, n, solid };
        const lo = (q: number, r: number, s: number): number => Math.floor(Math.min(q, r, s) / CELL), hi = (q: number, r: number, s: number): number => Math.floor(Math.max(q, r, s) / CELL);
        for (let i = lo(a.x, b.x, c.x); i <= hi(a.x, b.x, c.x); i++) for (let j = lo(a.y, b.y, c.y); j <= hi(a.y, b.y, c.y); j++) {
          const columnKey = key(i, j);
          let column = this.cells.get(columnKey);
          if (column === undefined) { column = new Map<number, Tri[]>(); this.cells.set(columnKey, column); }
          for (let k = lo(a.z, b.z, c.z); k <= hi(a.z, b.z, c.z); k++) {
            const list = column.get(k);
            if (list) list.push(tri); else column.set(k, [tri]);
          }
        }
        this.triangles++;
      }
    }
  }

  /**
   * The nearest part of each solid at or above minY within reach of p, with p's signed distance from
   * its face. Use -Infinity for the complete triangles. The search reads every intersecting cell;
   * clipping changes the candidate point, never which solid owns the delivered triangle.
   */
  nearest(p: THREE.Vector3, reach: number, minY: number): Nearest[] {
    const best = new Map<string, Nearest>(), q = new THREE.Vector3();
    const lo = (x: number): number => Math.floor((x - reach) / CELL), hi = (x: number): number => Math.floor((x + reach) / CELL);
    const x0 = lo(p.x), x1 = hi(p.x), y0 = lo(p.y), y1 = hi(p.y), z0 = lo(p.z), z1 = hi(p.z);
    const neighborhood = `${x0},${x1},${y0},${y1},${z0},${z1}`;
    let triangles = this.neighborhoods.get(neighborhood);
    if (triangles === undefined) {
      const seen = new Set<Tri>();
      for (let i = x0; i <= x1; i++) for (let j = y0; j <= y1; j++) {
        const column = this.cells.get(key(i, j));
        if (column === undefined) continue;
        for (let k = z0; k <= z1; k++) for (const tri of column.get(k) ?? []) seen.add(tri);
      }
      triangles = [...seen];
      this.neighborhoods.set(neighborhood, triangles);
    }
    for (const tri of triangles) {
      if (Math.max(tri.a.y, tri.b.y, tri.c.y) < minY) continue;
      closestOnTriangle(p, tri.a, tri.b, tri.c, q);
      if (q.y < minY) {
        // A convex triangle's constrained minimum lies on the clipping boundary when its
        // unconstrained minimum is outside: the plane cuts a segment, or one tangent vertex.
        const cuts: THREE.Vector3[] = [];
        for (const [a, b] of [[tri.a, tri.b], [tri.b, tri.c], [tri.c, tri.a]] as const) {
          if (a.y === minY) cuts.push(a);
          if ((a.y < minY && b.y > minY) || (b.y < minY && a.y > minY)) {
            cuts.push(a.clone().lerp(b, (minY - a.y) / (b.y - a.y)));
          }
        }
        q.copy(held(cuts[0], 0, cuts.length));
        if (cuts.length === 2) new THREE.Line3(q.clone(), held(cuts[1], 1, cuts.length)).closestPointToPoint(p, true, q);
      }
      const distance = q.distanceTo(p), previous = best.get(tri.solid);
      if (distance > reach) continue;
      const signed = q.subVectors(p, q).dot(tri.n);
      const cos = distance > 0 ? Math.abs(signed) / distance : 1;
      const prevCos = previous === undefined ? -1 : previous.distance > 0 ? Math.abs(previous.signed) / previous.distance : 1;
      // At a shared vertex/edge where multiple triangles tie within float64 rounding tolerance, pick
      // the face the point faces most squarely (largest |cos|), matching src/bark-nearest.ts.
      if (previous && (previous.distance < distance - 1e-10 || (Math.abs(previous.distance - distance) <= 1e-10 && prevCos >= cos))) continue;
      best.set(tri.solid, { solid: tri.solid, distance, signed, tri });
    }
    return [...best.values()];
  }

  /** The solid p is inside, more than `tolerance` behind the face of its nearest triangle, or null. */
  inside(p: THREE.Vector3, tolerance: number): string | null {
    for (const n of this.nearest(p, CELL, -Infinity)) if (n.signed < -tolerance) return n.solid;
    return null;
  }
}

const _seg = new THREE.Vector3();

/** Every leg, body and antenna point of a centipede the oracle checks, as fresh vectors. */
export function bugPoints(bug: Centipede): THREE.Vector3[] {
  const out: THREE.Vector3[] = [];
  const along = (a: THREE.Vector3, b: THREE.Vector3): void => { for (const f of [0, 0.35, 0.7, 1]) out.push(new THREE.Vector3().lerpVectors(a, b, f)); };
  for (const leg of bug.gait.legs) { along(leg.hip, leg.knee); along(leg.knee, leg.ankle); along(leg.ankle, leg.foot); }
  for (let i = 0; i < SEGMENTS; i++) {
    for (const [x, y, z] of bellyPoints(segWidth(i))) out.push(_seg.set(x, y, z).applyMatrix4(bug.body.segMat(i)).clone());
  }
  for (const p of bug.antennaPoints) out.push(p.clone());
  return out;
}
