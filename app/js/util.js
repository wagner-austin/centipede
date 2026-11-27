// Small math helpers shared by the world, the model and the simulation.
import * as THREE from "three";

export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (a, b, v) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
export const fract = v => v - Math.floor(v);
export const wrapHalf = v => v - Math.round(v);           // into [-0.5, 0.5)
export const angleDiff = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));

// Deterministic generator so the world is the same on every load.
export function mulberry32(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Improved Perlin gradient noise in 3D, range roughly [-1, 1].
export function makeNoise3(seed) {
  const rng = mulberry32(seed);
  const p = new Uint8Array(512);
  const base = [...Array(256).keys()];
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [base[i], base[j]] = [base[j], base[i]];
  }
  for (let i = 0; i < 512; i++) p[i] = base[i & 255];
  const fade = t => t * t * t * (t * (t * 6 - 15) + 10);
  const grad = (h, x, y, z) => {
    const k = h & 15;
    const u = k < 8 ? x : y;
    const v = k < 4 ? y : (k === 12 || k === 14 ? x : z);
    return ((k & 1) ? -u : u) + ((k & 2) ? -v : v);
  };
  return (x, y, z) => {
    const X = Math.floor(x) & 255, Y = Math.floor(y) & 255, Z = Math.floor(z) & 255;
    x -= Math.floor(x); y -= Math.floor(y); z -= Math.floor(z);
    const u = fade(x), v = fade(y), w = fade(z);
    const A = p[X] + Y, AA = p[A] + Z, AB = p[A + 1] + Z;
    const B = p[X + 1] + Y, BA = p[B] + Z, BB = p[B + 1] + Z;
    return lerp(
      lerp(lerp(grad(p[AA], x, y, z), grad(p[BA], x - 1, y, z), u),
        lerp(grad(p[AB], x, y - 1, z), grad(p[BB], x - 1, y - 1, z), u), v),
      lerp(lerp(grad(p[AA + 1], x, y, z - 1), grad(p[BA + 1], x - 1, y, z - 1), u),
        lerp(grad(p[AB + 1], x, y - 1, z - 1), grad(p[BB + 1], x - 1, y - 1, z - 1), u), v),
      w);
  };
}

// A unit-length tapered cylinder standing on the origin along +y (base radius r0, tip radius r1).
export function boneGeometry(r0, r1, radial = 8) {
  const g = new THREE.CylinderGeometry(r1, r0, 1, radial, 1, false);
  g.translate(0, 0.5, 0);
  return g;
}

// A leg article of unit length along +y: swollen through its middle (bulge), tapering from r0 to r1,
// necked in at both joints, so a leg reads as jointed segments rather than one rod.
export function articleGeometry(r0, r1, bulge = 0.15, radial = 8) {
  const pts = [];
  const n = 12;
  for (let k = 0; k <= n; k++) {
    const t = k / n;
    const neck = 0.8 + 0.2 * smoothstep(0, 0.1, t) * smoothstep(1, 0.88, t);
    const r = lerp(r0, r1, t) * (1 + bulge * Math.pow(Math.sin(Math.PI * t), 0.8)) * neck;
    pts.push(new THREE.Vector2(Math.max(r, 1e-3), t));
  }
  pts.unshift(new THREE.Vector2(1e-3, 0));
  pts.push(new THREE.Vector2(1e-3, 1));
  return new THREE.LatheGeometry(pts, radial);
}

const UP = new THREE.Vector3(0, 1, 0);
const _dir = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _m = new THREE.Matrix4();

// Place instance idx of a boneGeometry mesh so it spans a -> b, thickened by `thick`.
export function setBone(mesh, idx, a, b, thick = 1) {
  _dir.subVectors(b, a);
  const len = _dir.length();
  if (len < 1e-6) _dir.set(0, 1, 0); else _dir.divideScalar(len);
  _q.setFromUnitVectors(UP, _dir);
  _s.set(thick, Math.max(len, 1e-4), thick);
  _m.compose(a, _q, _s);
  mesh.setMatrixAt(idx, _m);
}

export function setPoint(mesh, idx, p, scale) {
  _s.set(scale, scale, scale);
  _q.identity();
  _m.compose(p, _q, _s);
  mesh.setMatrixAt(idx, _m);
}

// A sclerite: a gently domed shell over a rounded-rectangle footprint (superellipse exponent n),
// thin at the rim, like a real tergite rather than a cushion. Fits the unit cube; planar UVs from above.
// arch bends the whole plate down toward its left and right margins.
export function plateGeometry({ n = 3.2, rim = 0.3, dome = 0.7, under = 0.45, shear = 0, arch = 0 }) {
  const g = new THREE.SphereGeometry(1, 40, 24);
  const pos = g.attributes.position;
  const uv = g.attributes.uv;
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

// A tube along a curve whose radius tapers from r0 to r1; optional per-ring colour.
export function taperedTube(points, r0, r1, tubular = 24, radial = 8, colorAt = null) {
  const curve = new THREE.CatmullRomCurve3(points);
  const g = new THREE.TubeGeometry(curve, tubular, 1, radial, false);
  const pos = g.attributes.position;
  const ring = radial + 1;
  const colors = colorAt ? new Float32Array(pos.count * 3) : null;
  const c = new THREE.Vector3(), v = new THREE.Vector3();
  for (let i = 0; i <= tubular; i++) {
    const t = i / tubular;
    curve.getPointAt(t, c);
    const r = lerp(r0, r1, Math.pow(t, 0.8));
    for (let j = 0; j < ring; j++) {
      const k = i * ring + j;
      v.fromBufferAttribute(pos, k).sub(c).multiplyScalar(r).add(c);
      pos.setXYZ(k, v.x, v.y, v.z);
      if (colors) {
        const col = colorAt(t);
        colors.set([col.r, col.g, col.b], k * 3);
      }
    }
  }
  if (colors) g.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  g.computeVertexNormals();
  return g;
}

// A string hash to a 32-bit seed, so a place in the world can seed its own generator.
export function hashSeed(...parts) {
  let h = 2166136261;
  for (const ch of parts.join(":")) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

// Many placed geometries as one: parts are { geo, matrix, color? }. Positions and normals are
// transformed; a part without vertex colours takes `color` (or white), one without uvs gets zeros.
// The result carries position, normal, color and uv, unindexed, so one draw call renders it all.
export function mergePlaced(parts) {
  let count = 0;
  for (const p of parts) count += p.geo.index ? p.geo.index.count : p.geo.attributes.position.count;
  const pos = new Float32Array(count * 3), nrm = new Float32Array(count * 3);
  const col = new Float32Array(count * 3), uv = new Float32Array(count * 2);
  const v = new THREE.Vector3(), n = new THREE.Matrix3();
  let o = 0;
  for (const { geo, matrix, color } of parts) {
    const P = geo.attributes.position, N = geo.attributes.normal, C = geo.attributes.color, U = geo.attributes.uv;
    const idx = geo.index, m = idx ? idx.count : P.count;
    n.getNormalMatrix(matrix);
    for (let k = 0; k < m; k++, o++) {
      const i = idx ? idx.getX(k) : k;
      v.fromBufferAttribute(P, i).applyMatrix4(matrix);
      pos[o * 3] = v.x; pos[o * 3 + 1] = v.y; pos[o * 3 + 2] = v.z;
      v.fromBufferAttribute(N, i).applyMatrix3(n).normalize();
      nrm[o * 3] = v.x; nrm[o * 3 + 1] = v.y; nrm[o * 3 + 2] = v.z;
      if (C) { col[o * 3] = C.getX(i); col[o * 3 + 1] = C.getY(i); col[o * 3 + 2] = C.getZ(i); }
      else { col[o * 3] = color?.r ?? 1; col[o * 3 + 1] = color?.g ?? 1; col[o * 3 + 2] = color?.b ?? 1; }
      if (U) { uv[o * 2] = U.getX(i); uv[o * 2 + 1] = U.getY(i); }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.BufferAttribute(nrm, 3));
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  g.computeBoundingSphere();
  return g;
}
