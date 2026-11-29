/**
 * Rock meshes: noise-displaced icosahedra with strata, fracture faces, mineral grain and lichen. The
 * same generator makes the big boulders the centipede walks around and the low stones it climbs
 * over; a stone is flatter and rounder, like a water-worn pebble.
 */
import * as THREE from "three";
import { clamp } from "./overlay/CursorState.js";
import { at, smoothstep, type Noise3, type Uniform } from "./util.js";

/** Something standing on the ground that the centipede steers round: a boulder or a seedling's stem. */
export interface Obstacle {
  readonly kind: "rock" | "stem";
  x: number;
  z: number;
  /** The height its envelope is measured from. */
  readonly y: number;
  /** Its footprint radius. */
  readonly r: number;
  /**
   * Its height envelope by radial bin, from the middle out (see rockEnvelope): never higher further
   * out, as each bin is the highest point at its radius or beyond.
   */
  readonly env: Float32Array;
}

/** How a rock is shaped beyond its size. */
export interface RockShape {
  /** When given, the rock is rescaled vertically so its base is at y = 0 and its top here. */
  readonly height?: number;
  /** Water-worn: rounder, smoother, without strata or fracture faces. */
  readonly worn?: boolean;
}

/**
 * A rock's geometry, with vertex colours.
 *
 * Args:
 *   noise (Noise3): the displacement and colour noise.
 *   rng (Uniform): draws its proportions and turn.
 *   radius (number): its size.
 *   detail (number): the icosahedron's subdivision.
 *   shape (RockShape): its height and whether it is worn.
 *
 * Returns:
 *   THREE.IcosahedronGeometry: the rock, indexed and uv-mapped when worn.
 */
export function rockGeometry(noise: Noise3, rng: Uniform,radius: number, detail: number,
  shape: RockShape = {}): THREE.IcosahedronGeometry {
  const worn = shape.worn === true;
  const g = new THREE.IcosahedronGeometry(1, detail);
  const pos = g.getAttribute("position");
  const sx = 0.8 + rng() * 0.5, sz = 0.8 + rng() * 0.5, sy = 0.42 + rng() * 0.3;
  const o = rng() * 100;
  const n = new THREE.Vector3();
  const rough = worn ? 0.55 : 1;
  for (let i = 0; i < pos.count; i++) {
    n.set(pos.getX(i), pos.getY(i), pos.getZ(i)).normalize();
    let d = 1 + 0.24 * noise(n.x * 1.2 + o, n.y * 1.2, n.z * 1.2)
      + rough * (0.1 * noise(n.x * 3.1 + o, n.y * 3.1 + 7, n.z * 3.1)
      + 0.045 * noise(n.x * 7 + o, n.y * 7, n.z * 7 + 3)
      + 0.018 * noise(n.x * 17 + o, n.y * 17 + 5, n.z * 17));
    if (!worn) {
      // sharp-edged strata: quantise a little of the radius into ledges
      d += 0.03 * (Math.round(n.y * 6 + noise(n.x * 2, n.z * 2, o) * 2) / 6 - n.y);
      // a couple of flat fracture faces
      d = Math.min(d, 1.05 - 0.25 * Math.max(0, n.x * 0.7 + n.y * 0.7));
    }
    const x = n.x * d * sx, z = n.z * d * sz;
    let y = n.y * d * sy;
    if (y < -0.1) y = -0.1 + (y + 0.1) * 0.25;           // flattened base
    pos.setXYZ(i, x * radius, y * radius, z * radius);
  }
  if (shape.height !== undefined) {
    let top = -Infinity, bottom = Infinity;
    for (let i = 0; i < pos.count; i++) { top = Math.max(top, pos.getY(i)); bottom = Math.min(bottom, pos.getY(i)); }
    const k = shape.height / (top - bottom);
    for (let i = 0; i < pos.count; i++) pos.setY(i, (pos.getY(i) - bottom) * k);
  }
  g.rotateY(rng() * Math.PI * 2);
  if (worn) weld(g);          // shared vertices, so the normals are smooth: a water-worn surface
  g.computeVertexNormals();
  // vertex colours: mineral grain, darker crevices, lichen on the upper faces
  const p = g.getAttribute("position"), nrm = g.getAttribute("normal");
  const col = new Float32Array(p.count * 3);
  // colours worked in sRGB (setHSL's default is the linear working space, which washes rock out to white)
  const hue = 0.06 + rng() * 0.06, sat = 0.05 + rng() * 0.1, light = (worn ? 0.26 : 0.22) + rng() * 0.12;
  const lichenCol = new THREE.Color(0x5d6236);
  const c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i) / radius, y = p.getY(i) / radius, z = p.getZ(i) / radius;
    const grain = noise(x * 9 + o, y * 9, z * 9) * 0.5 + noise(x * 23, y * 23 + o, z * 23) * 0.25;
    const crev = noise(x * 2.5, y * 2.5, z * 2.5 + o);
    c.setHSL(hue, sat, clamp(light + grain * 0.12 - Math.max(0, -crev) * 0.14, 0.06, 0.55), THREE.SRGBColorSpace);
    const lichen = smoothstep(0.6, 0.9, nrm.getY(i)) * smoothstep(0.25, 0.5, noise(x * 5 + 9, y * 5, z * 5 + o));
    c.lerp(lichenCol, lichen * (worn ? 0.25 : 0.45));
    if (y < -0.05) c.multiplyScalar(0.7);               // damp soil-stained base
    col.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  return g;
}

/**
 * Turn the polyhedron's triangle soup into an indexed mesh by merging coincident corners (they were
 * displaced identically, so they coincide exactly). Keeps positions, adds a planar uv for the bump
 * texture, and drops every other attribute.
 */
function weld(g: THREE.BufferGeometry): void {
  const pos = g.getAttribute("position");
  const map = new Map<string, number>(), verts: number[] = [], index: number[] = [];
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const key = `${Math.round(x * 1e5)},${Math.round(y * 1e5)},${Math.round(z * 1e5)}`;
    let k = map.get(key);
    if (k === undefined) { k = verts.length / 3; map.set(key, k); verts.push(x, y, z); }
    index.push(k);
  }
  for (const name of Object.keys(g.attributes)) g.deleteAttribute(name);
  g.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3));
  const uv: number[] = [];
  for (let k = 0; k < verts.length; k += 3) {
    const x = at(verts, k), y = at(verts, k + 1), z = at(verts, k + 2);
    uv.push((x + y * 0.5) * 1.3, (z + y * 0.5) * 1.3);
  }
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
}

/**
 * The world-space triangles of a geometry placed at (x, y, z), indexed or not.
 *
 * Args:
 *   g (THREE.BufferGeometry): the geometry.
 *   x (number): offset along x.
 *   y (number): offset along y.
 *   z (number): offset along z.
 *
 * Returns:
 *   Float32Array: 9 floats per triangle, its three corners in turn.
 */
export function trianglesAt(g: THREE.BufferGeometry, x: number, y: number, z: number): Float32Array {
  const pos = g.getAttribute("position"), idx = g.index;
  const n = idx ? idx.count : pos.count, out = new Float32Array(n * 3);
  for (let k = 0; k < n; k++) {
    const v = idx ? idx.getX(k) : k;
    out[k * 3] = pos.getX(v) + x; out[k * 3 + 1] = pos.getY(v) + y; out[k * 3 + 2] = pos.getZ(v) + z;
  }
  return out;
}

/** A rock's footprint radius and height envelope. */
export interface Envelope { readonly rMax: number; readonly env: Float32Array }

/**
 * The height envelope of a rock: for each radial bin, the highest point at that radius or beyond,
 * measured from the actual vertices. A point lower than this at that radius is inside or under it.
 *
 * Args:
 *   geo (THREE.BufferGeometry): the rock, centred on the y axis.
 *   bins (number): radial bins from the middle out.
 *
 * Returns:
 *   Envelope: the footprint radius and the envelope.
 */
export function rockEnvelope(geo: THREE.BufferGeometry, bins: number): Envelope {
  const pos = geo.getAttribute("position");
  let rMax = 0;
  for (let i = 0; i < pos.count; i++) rMax = Math.max(rMax, Math.hypot(pos.getX(i), pos.getZ(i)));
  const env = new Float32Array(bins).fill(-Infinity);
  for (let i = 0; i < pos.count; i++) {
    const d = Math.hypot(pos.getX(i), pos.getZ(i));
    const b = Math.min(bins - 1, Math.floor((d / rMax) * bins));
    env[b] = Math.max(at(env, b), pos.getY(i));
  }
  for (let b = bins - 2; b >= 0; b--) env[b] = Math.max(at(env, b), at(env, b + 1));
  return { rMax, env };
}

/**
 * The top of an obstacle at (x, z).
 *
 * Args:
 *   rock (Obstacle): the obstacle.
 *   x (number): world x.
 *   z (number): world z.
 *
 * Returns:
 *   number: its height there, or -Infinity outside its footprint.
 */
export function rockTopAt(rock: Obstacle, x: number, z: number): number {
  const d = Math.hypot(x - rock.x, z - rock.z);
  if (d >= rock.r) return -Infinity;
  const b = Math.min(rock.env.length - 1, Math.floor((d / rock.r) * rock.env.length));
  return rock.y + at(rock.env, b);
}

/**
 * Whether the straight stretch from p along the unit direction d for len stands gap or more above
 * an obstacle's top (rockTopAt) wherever it is over it, exactly. The top is level across each of
 * the envelope's rings and the stretch's height is linear along it, so over each ring the stretch is
 * lowest at an end of what it spends there: at one of its own two ends, or where it crosses a ring's
 * edge, the radii (i / n) r. Each of those points is judged against the ring it lies over, a point on
 * a ring's edge against the ring just inside it, the higher of the two that meet there (the envelope
 * is never higher further out), and the footprint's own edge against the outermost ring: so a
 * stretch that only touches a ring's edge, or stands upright on one, is judged as over that ring.
 * The crossings are the roots of |q + f h|^2 = R^2 in f, q the base's and h the direction's
 * horizontal part, and where there is none (the stretch misses the circle, or stands upright with no
 * horizontal part, so a = 0) the root is NaN and no comparison takes it.
 *
 * Args:
 *   rock (Obstacle): the obstacle.
 *   p (THREE.Vector3): the stretch's base.
 *   d (THREE.Vector3): its unit direction.
 *   len (number): its length, 0 or more.
 *   gap (number): how far above the top it must stand.
 *
 * Returns:
 *   boolean: false where some point of it is less than gap above the top, true otherwise.
 */
export function rockClears(rock: Obstacle, p: THREE.Vector3, d: THREE.Vector3, len: number, gap: number): boolean {
  const qx = p.x - rock.x, qz = p.z - rock.z, n = rock.env.length;
  const a = d.x * d.x + d.z * d.z, b = 2 * (qx * d.x + qz * d.z), c = qx * qx + qz * qz;
  // nearest the stretch comes to the centre across the ground, squared: past the footprint, it is
  // over none of the rock
  const f0 = a === 0 ? 0 : Math.min(len, Math.max(0, -b / (2 * a)));
  if (a * f0 * f0 + b * f0 + c > rock.r * rock.r) return true;
  if (p.y < overAt(rock, p.x, p.z) + gap || p.y + d.y * len < overAt(rock, p.x + d.x * len, p.z + d.z * len) + gap) return false;
  let i = 0;
  for (const ring of rock.env) {
    i++;
    const R = (i / n) * rock.r, root = Math.sqrt(b * b - 4 * a * (c - R * R)), top = rock.y + ring + gap;
    const near = (-b - root) / (2 * a), far = (-b + root) / (2 * a);
    if (near >= 0 && near <= len && p.y + d.y * near < top) return false;
    if (far >= 0 && far <= len && p.y + d.y * far < top) return false;
  }
  return true;
}

/** The rock's top over (x, z), each ring closed at its outer edge: ring ceil(s) - 1 for s rings out. */
function overAt(rock: Obstacle, x: number, z: number): number {
  const n = rock.env.length, s = (Math.hypot(x - rock.x, z - rock.z) / rock.r) * n;
  return s > n ? -Infinity : rock.y + at(rock.env, Math.max(0, Math.ceil(s) - 1));
}
