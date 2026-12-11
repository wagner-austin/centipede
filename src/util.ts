/**
 * Small math and geometry helpers shared by the world, the model and the simulation.
 */
import * as THREE from "three";
import { clamp } from "./overlay/CursorState.js";
import { seededRandom } from "./world/random.js";

/** The point a share t of the way from a to b. */
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
/** Hermite ease from 0 at a to 1 at b. */
export const smoothstep = (a: number, b: number, v: number): number => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
/** The fractional part, in [0, 1). */
export const fract = (v: number): number => v - Math.floor(v);
/** The distance to the nearest whole number, in [-0.5, 0.5]. */
export const wrapHalf = (v: number): number => v - Math.round(v);
/** The signed angle from b to a, in (-pi, pi]. */
export const angleDiff = (a: number, b: number): number => Math.atan2(Math.sin(a - b), Math.cos(a - b));

/**
 * The element a caller read at index i of a list of n, checked. Array access stays at the caller,
 * where the engine sees the array kind at that site; this function owns the undefined-element check.
 *
 * Args:
 *   v (T | undefined): list[i], as the caller read it.
 *   i (number): the index read.
 *   n (number): the list's length.
 *
 * Returns:
 *   T: the element.
 *
 * Raises:
 *   RangeError: INDEX_OUT_OF_RANGE when i names no element, so the read gave undefined.
 */
export function held<T>(v: T | undefined, i: number, n: number): T {
  if (v === undefined) throw new RangeError(`INDEX_OUT_OF_RANGE: index ${i} of a list of ${n}`);
  return v;
}

/**
 * The first index among a list's first n at which it holds s or more, by binary search, or n when none
 * does: where s would be inserted to keep those entries in order, ahead of any equal to it.
 *
 * Args:
 *   list (ArrayLike<number>): entries that never decrease over the first n.
 *   n (number): how many of them are searched, no more than its length.
 *   s (number): the value sought.
 *
 * Returns:
 *   number: that index, 0 to n.
 *
 * Raises:
 *   RangeError: INDEX_OUT_OF_RANGE when the search reads past the list's end, as an n past it can make it.
 */
export function firstAtLeast(list: ArrayLike<number>, n: number, s: number): number {
  let lo = 0, hi = n;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (held(list[mid], mid, list.length) < s) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/**
 * Draws of uniform numbers in [0, 1): the shape of slime's seededRandom (src/world/random.ts, lifted),
 * which every generator here is made from, so the world is the same on every load.
 */
export interface Uniform { (): number }

/** Gradient noise over 3D space. */
export interface Noise3 { (x: number, y: number, z: number): number }

const fade = (t: number): number => t * t * t * (t * (t * 6 - 15) + 10);
const grad = (h: number, x: number, y: number, z: number): number => {
  const k = h & 15;
  const u = k < 8 ? x : y;
  const v = k < 4 ? y : k === 12 || k === 14 ? x : z;
  return ((k & 1) !== 0 ? -u : u) + ((k & 2) !== 0 ? -v : v);
};

/**
 * Improved Perlin gradient noise in 3D, range within [-1, 1], zero at every lattice point: Ken Perlin's
 * 2002 reference implementation (https://mrl.cs.nyu.edu/~perlin/noise/) over a permutation of its own.
 *
 * Args:
 *   seed (number): seeds the permutation table: 0 to 255 shuffled by Fisher-Yates from the top, the
 *     entry at i (255 down to 1) swapped with the one at floor(r * (i + 1)), r the next draw of
 *     seededRandom(seed).
 *
 * Returns:
 *   Noise3: the noise function.
 */
export function makeNoise3(seed: number): Noise3 {
  const rng = seededRandom(seed);
  const base = Array.from({ length: 256 }, (_, i) => i);
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const t = held(base[i], i, base.length);
    base[i] = held(base[j], j, base.length);
    base[j] = t;
  }
  // the shuffled 256 twice over, so an index up to 511 needs no wrap
  const p = Uint8Array.from([...base, ...base]);
  const perm = (k: number): number => held(p[k], k, p.length);
  return (x, y, z) => {
    const X = Math.floor(x) & 255, Y = Math.floor(y) & 255, Z = Math.floor(z) & 255;
    x -= Math.floor(x); y -= Math.floor(y); z -= Math.floor(z);
    const u = fade(x), v = fade(y), w = fade(z);
    const A = perm(X) + Y, AA = perm(A) + Z, AB = perm(A + 1) + Z;
    const B = perm(X + 1) + Y, BA = perm(B) + Z, BB = perm(B + 1) + Z;
    return lerp(
      lerp(lerp(grad(perm(AA), x, y, z), grad(perm(BA), x - 1, y, z), u),
        lerp(grad(perm(AB), x, y - 1, z), grad(perm(BB), x - 1, y - 1, z), u), v),
      lerp(lerp(grad(perm(AA + 1), x, y, z - 1), grad(perm(BA + 1), x - 1, y, z - 1), u),
        lerp(grad(perm(AB + 1), x, y - 1, z - 1), grad(perm(BB + 1), x - 1, y - 1, z - 1), u), v),
      w);
  };
}

/**
 * A unit-length tapered cylinder standing on the origin along +y.
 *
 * Args:
 *   r0 (number): the base radius.
 *   r1 (number): the tip radius.
 *   radial (number): segments round it.
 *
 * Returns:
 *   THREE.CylinderGeometry: the geometry, its base at y = 0 and its tip at y = 1.
 */
export function boneGeometry(r0: number, r1: number, radial: number): THREE.CylinderGeometry {
  const g = new THREE.CylinderGeometry(r1, r0, 1, radial, 1, false);
  g.translate(0, 0.5, 0);
  return g;
}

/**
 * A leg article of unit length along +y: swollen through its middle, tapering from r0 to r1 and
 * necked in at both joints, so a leg reads as jointed segments rather than one rod.
 *
 * Args:
 *   r0 (number): the radius at the base.
 *   r1 (number): the radius at the tip.
 *   bulge (number): how much the middle swells, as a share of the radius.
 *   radial (number): segments round it.
 *
 * Returns:
 *   THREE.LatheGeometry: the article, closed at both ends.
 */
export function articleGeometry(r0: number, r1: number, bulge: number, radial: number): THREE.LatheGeometry {
  const pts = [new THREE.Vector2(1e-3, 0)];
  const n = 12;
  for (let k = 0; k <= n; k++) {
    const t = k / n;
    const neck = 0.8 + 0.2 * smoothstep(0, 0.1, t) * smoothstep(1, 0.88, t);
    const r = lerp(r0, r1, t) * (1 + bulge * Math.pow(Math.sin(Math.PI * t), 0.8)) * neck;
    pts.push(new THREE.Vector2(Math.max(r, 1e-3), t));
  }
  pts.push(new THREE.Vector2(1e-3, 1));
  return new THREE.LatheGeometry(pts, radial);
}

const UP = new THREE.Vector3(0, 1, 0);
const _dir = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _m = new THREE.Matrix4();

/**
 * Place instance idx of a boneGeometry mesh so it spans a to b.
 *
 * Args:
 *   mesh (THREE.InstancedMesh): the mesh.
 *   idx (number): the instance.
 *   a (THREE.Vector3): where the bone starts.
 *   b (THREE.Vector3): where it ends; at a, it stands straight up with no length.
 *   thick (number): the scale across it.
 */
export function setBone(mesh: THREE.InstancedMesh, idx: number, a: THREE.Vector3, b: THREE.Vector3, thick: number): void {
  _dir.subVectors(b, a);
  const len = _dir.length();
  if (len < 1e-6) _dir.set(0, 1, 0); else _dir.divideScalar(len);
  _q.setFromUnitVectors(UP, _dir);
  _s.set(thick, Math.max(len, 1e-4), thick);
  _m.compose(a, _q, _s);
  mesh.setMatrixAt(idx, _m);
}

/**
 * Place instance idx of a mesh at p, unrotated, at a uniform scale.
 *
 * Args:
 *   mesh (THREE.InstancedMesh): the mesh.
 *   idx (number): the instance.
 *   p (THREE.Vector3): where.
 *   scale (number): how big.
 */
export function setPoint(mesh: THREE.InstancedMesh, idx: number, p: THREE.Vector3, scale: number): void {
  _s.set(scale, scale, scale);
  _q.identity();
  _m.compose(p, _q, _s);
  mesh.setMatrixAt(idx, _m);
}

/** The shape of a sclerite (see plateGeometry). */
export interface PlateShape {
  readonly n: number;       // superellipse exponent of the footprint
  readonly rim: number;     // thickness at the margin
  readonly dome: number;    // rise of the top over the margin
  readonly under: number;   // depth of the underside
  readonly shear: number;   // tilts the top forward along z
  readonly arch: number;    // bends the plate down toward its left and right margins
}

/**
 * A sclerite: a gently domed shell over a rounded-rectangle footprint, thin at the rim, like a real
 * tergite rather than a cushion. Fits the unit cube, with planar UVs from above.
 *
 * Args:
 *   shape (PlateShape): its proportions.
 *
 * Returns:
 *   THREE.SphereGeometry: the reshaped sphere, its normals recomputed.
 */
export function plateGeometry(shape: PlateShape): THREE.SphereGeometry {
  const { n, rim, dome, under, shear, arch } = shape;
  const g = new THREE.SphereGeometry(1, 40, 24);
  const pos = g.getAttribute("position");
  const uv = g.getAttribute("uv");
  const top = rim + dome;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const rho = Math.min(1, Math.hypot(x, z));
    const th = Math.atan2(z, x);
    const c = Math.cos(th), s = Math.sin(th);
    const k = Math.pow(Math.pow(Math.abs(c), n) + Math.pow(Math.abs(s), n), -1 / n);
    const X = rho * c * k, Z = rho * s * k;
    const lip = rim * Math.pow(Math.abs(y), 0.35);
    let Y = y >= 0 ? (lip + dome * (1 - rho * rho)) / top : -(lip + under * (1 - rho * rho)) / top;
    Y += -Z * shear - arch * X * X;
    pos.setXYZ(i, X, Y, Z);
    uv.setXY(i, X * 0.5 + 0.5, Z * 0.5 + 0.5);
  }
  g.computeVertexNormals();
  return g;
}

/**
 * A tube along a curve whose radius tapers from r0 to r1, with an optional colour per ring.
 *
 * Args:
 *   points (THREE.Vector3[]): the curve's control points.
 *   r0 (number): the radius at the start.
 *   r1 (number): the radius at the end.
 *   tubular (number): rings along it.
 *   radial (number): segments round it.
 *   colorAt ((t: number) => THREE.Color) | null: the colour at share t along it, or none.
 *
 * Returns:
 *   THREE.TubeGeometry: the tube, with a color attribute when colorAt is given.
 */
export function taperedTube(points: THREE.Vector3[], r0: number, r1: number, tubular: number, radial: number,
  colorAt: ((t: number) => THREE.Color) | null = null): THREE.TubeGeometry {
  const curve = new THREE.CatmullRomCurve3(points);
  const g = new THREE.TubeGeometry(curve, tubular, 1, radial, false);
  const pos = g.getAttribute("position");
  const ring = radial + 1;
  const colors = new Float32Array(colorAt ? pos.count * 3 : 0);
  const c = new THREE.Vector3(), v = new THREE.Vector3();
  for (let i = 0; i <= tubular; i++) {
    const t = i / tubular;
    curve.getPointAt(t, c);
    const r = lerp(r0, r1, Math.pow(t, 0.8));
    const col = colorAt?.(t);
    for (let j = 0; j < ring; j++) {
      const k = i * ring + j;
      v.set(pos.getX(k), pos.getY(k), pos.getZ(k)).sub(c).multiplyScalar(r).add(c);
      pos.setXYZ(k, v.x, v.y, v.z);
      if (col) colors.set([col.r, col.g, col.b], k * 3);
    }
  }
  if (colorAt) g.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  g.computeVertexNormals();
  return g;
}

/** One geometry placed by a matrix, tinted by color where it has no vertex colours. */
export interface Placed {
  readonly geo: THREE.BufferGeometry;
  readonly matrix: THREE.Matrix4;
  readonly color?: THREE.Color;
}

/**
 * Many placed geometries as one, unindexed, so one draw call renders it all. Positions and normals
 * are transformed; a part without vertex colours takes its color (or white), one without uvs zeros.
 *
 * Args:
 *   parts (readonly Placed[]): the geometries; each must carry position and normal.
 *
 * Returns:
 *   THREE.BufferGeometry: position, normal, color and uv, with a bounding sphere.
 */
export function mergePlaced(parts: readonly Placed[]): THREE.BufferGeometry {
  let count = 0;
  for (const p of parts) count += p.geo.index ? p.geo.index.count : p.geo.getAttribute("position").count;
  const pos = new Float32Array(count * 3), nrm = new Float32Array(count * 3);
  const col = new Float32Array(count * 3), uv = new Float32Array(count * 2);
  const n = new THREE.Matrix3();
  let o = 0;
  for (const { geo, matrix, color } of parts) {
    const P = geo.getAttribute("position"), N = geo.getAttribute("normal");
    const C = geo.hasAttribute("color") ? geo.getAttribute("color") : null;
    const U = geo.hasAttribute("uv") ? geo.getAttribute("uv") : null;
    const idx = geo.index, m = idx ? idx.count : P.count;
    const me = matrix.elements;
    const m0 = held(me[0], 0, 16), m1 = held(me[1], 1, 16), m2 = held(me[2], 2, 16), m3 = held(me[3], 3, 16);
    const m4 = held(me[4], 4, 16), m5 = held(me[5], 5, 16), m6 = held(me[6], 6, 16), m7 = held(me[7], 7, 16);
    const m8 = held(me[8], 8, 16), m9 = held(me[9], 9, 16), m10 = held(me[10], 10, 16), m11 = held(me[11], 11, 16);
    const m12 = held(me[12], 12, 16), m13 = held(me[13], 13, 16), m14 = held(me[14], 14, 16), m15 = held(me[15], 15, 16);
    n.getNormalMatrix(matrix);
    const ne = n.elements;
    const n0 = held(ne[0], 0, 9), n1 = held(ne[1], 1, 9), n2 = held(ne[2], 2, 9);
    const n3 = held(ne[3], 3, 9), n4 = held(ne[4], 4, 9), n5 = held(ne[5], 5, 9);
    const n6 = held(ne[6], 6, 9), n7 = held(ne[7], 7, 9), n8 = held(ne[8], 8, 9);
    const pureTranslate = m0 === 1 && m5 === 1 && m10 === 1 && m15 === 1
      && m1 === 0 && m2 === 0 && m3 === 0 && m4 === 0 && m6 === 0 && m7 === 0 && m8 === 0 && m9 === 0 && m11 === 0;
    const pArr = P.array, nArr = N.array, cArr = C ? C.array : null, uArr = U ? U.array : null;
    const pLen = pArr.length, nLen = nArr.length;
    const cr = color ? color.r : 1, cg = color ? color.g : 1, cb = color ? color.b : 1;
    if (idx === null) {
      if (pureTranslate) {
        for (let k = 0, po = o * 3; k < pLen; k += 3, po += 3) {
          pos[po] = held(pArr[k], k, pLen) + m12;
          pos[po + 1] = held(pArr[k + 1], k + 1, pLen) + m13;
          pos[po + 2] = held(pArr[k + 2], k + 2, pLen) + m14;
        }
        nrm.set(nArr, o * 3);
      } else {
        for (let k = 0, po = o * 3; k < pLen; k += 3, po += 3) {
          const ax = held(pArr[k], k, pLen), ay = held(pArr[k + 1], k + 1, pLen), az = held(pArr[k + 2], k + 2, pLen);
          const w = 1 / (m3 * ax + m7 * ay + m11 * az + m15);
          pos[po] = (m0 * ax + m4 * ay + m8 * az + m12) * w;
          pos[po + 1] = (m1 * ax + m5 * ay + m9 * az + m13) * w;
          pos[po + 2] = (m2 * ax + m6 * ay + m10 * az + m14) * w;
          const bx = held(nArr[k], k, nLen), by = held(nArr[k + 1], k + 1, nLen), bz = held(nArr[k + 2], k + 2, nLen);
          const nx = n0 * bx + n3 * by + n6 * bz;
          const ny = n1 * bx + n4 * by + n7 * bz;
          const nz = n2 * bx + n5 * by + n8 * bz;
          const inv = 1 / (Math.sqrt(nx * nx + ny * ny + nz * nz) || 1);
          nrm[po] = nx * inv; nrm[po + 1] = ny * inv; nrm[po + 2] = nz * inv;
        }
      }
      if (cArr !== null) col.set(cArr, o * 3);
      else for (let k = o * 3, end = (o + m) * 3; k < end; k += 3) { col[k] = cr; col[k + 1] = cg; col[k + 2] = cb; }
      if (uArr !== null) uv.set(uArr, o * 2);
      o += m;
    } else {
      const iArr = idx.array, iLen = iArr.length;
      const cLen = cArr ? cArr.length : 0, uLen = uArr ? uArr.length : 0;
      for (let q = 0; q < iLen; q++) {
        const i = held(iArr[q], q, iLen);
        const i3 = i * 3, o3 = o * 3, o2 = o * 2;
        const px = held(pArr[i3], i3, pLen), py = held(pArr[i3 + 1], i3 + 1, pLen), pz = held(pArr[i3 + 2], i3 + 2, pLen);
        const nx0 = held(nArr[i3], i3, nLen), ny0 = held(nArr[i3 + 1], i3 + 1, nLen), nz0 = held(nArr[i3 + 2], i3 + 2, nLen);
        if (pureTranslate) {
          pos[o3] = px + m12; pos[o3 + 1] = py + m13; pos[o3 + 2] = pz + m14;
          nrm[o3] = nx0; nrm[o3 + 1] = ny0; nrm[o3 + 2] = nz0;
        } else {
          const w = 1 / (m3 * px + m7 * py + m11 * pz + m15);
          pos[o3] = (m0 * px + m4 * py + m8 * pz + m12) * w;
          pos[o3 + 1] = (m1 * px + m5 * py + m9 * pz + m13) * w;
          pos[o3 + 2] = (m2 * px + m6 * py + m10 * pz + m14) * w;
          const nx = n0 * nx0 + n3 * ny0 + n6 * nz0;
          const ny = n1 * nx0 + n4 * ny0 + n7 * nz0;
          const nz = n2 * nx0 + n5 * ny0 + n8 * nz0;
          const inv = 1 / (Math.sqrt(nx * nx + ny * ny + nz * nz) || 1);
          nrm[o3] = nx * inv; nrm[o3 + 1] = ny * inv; nrm[o3 + 2] = nz * inv;
        }
        if (cArr !== null) {
          col[o3] = held(cArr[i3], i3, cLen); col[o3 + 1] = held(cArr[i3 + 1], i3 + 1, cLen); col[o3 + 2] = held(cArr[i3 + 2], i3 + 2, cLen);
        } else {
          col[o3] = cr; col[o3 + 1] = cg; col[o3 + 2] = cb;
        }
        if (uArr !== null) {
          const i2 = i * 2;
          uv[o2] = held(uArr[i2], i2, uLen); uv[o2 + 1] = held(uArr[i2 + 1], i2 + 1, uLen);
        }
        o++;
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.BufferAttribute(nrm, 3));
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  if (count === 0) {
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), 0);
  } else {
    const pTotal = count * 3;
    let minX = Infinity, minY = Infinity, minZ = Infinity, maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    for (let k = 0; k < pTotal; k += 3) {
      const x = held(pos[k], k, pTotal), y = held(pos[k + 1], k + 1, pTotal), z = held(pos[k + 2], k + 2, pTotal);
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
      if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
    }
    const cx = 0.5 * (minX + maxX), cy = 0.5 * (minY + maxY), cz = 0.5 * (minZ + maxZ);
    let maxR2 = 0;
    for (let k = 0; k < pTotal; k += 3) {
      const dx = held(pos[k], k, pTotal) - cx, dy = held(pos[k + 1], k + 1, pTotal) - cy, dz = held(pos[k + 2], k + 2, pTotal) - cz;
      const r2 = dx * dx + dy * dy + dz * dz;
      if (r2 > maxR2) maxR2 = r2;
    }
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(cx, cy, cz), Math.sqrt(maxR2));
  }
  return g;
}
