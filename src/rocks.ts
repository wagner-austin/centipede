/**
 * Rock meshes: noise-displaced icosahedra with strata, fracture faces, mineral grain and lichen. The
 * same generator makes the big boulders the centipede walks around and the low stones it climbs
 * over; a stone is flatter and rounder, like a water-worn pebble.
 */
import * as THREE from "three";
import { clamp } from "./overlay/CursorState.js";
import { held, smoothstep, type Noise3, type Uniform } from "./util.js";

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
  const posArr = pos.array;
  const sx = 0.8 + rng() * 0.5, sz = 0.8 + rng() * 0.5, sy = 0.42 + rng() * 0.3;
  const o = rng() * 100;
  const rough = worn ? 0.55 : 1;
  for (let i = 0; i < pos.count; i++) {
    const k = i * 3;
    const rx = held(posArr[k], k, posArr.length), ry = held(posArr[k + 1], k + 1, posArr.length), rz = held(posArr[k + 2], k + 2, posArr.length);
    const inv = 1 / Math.hypot(rx, ry, rz);
    const nx = rx * inv, ny = ry * inv, nz = rz * inv;
    let d = 1 + 0.24 * noise(nx * 1.2 + o, ny * 1.2, nz * 1.2)
      + rough * (0.1 * noise(nx * 3.1 + o, ny * 3.1 + 7, nz * 3.1)
      + 0.045 * noise(nx * 7 + o, ny * 7, nz * 7 + 3)
      + 0.018 * noise(nx * 17 + o, ny * 17 + 5, nz * 17));
    if (!worn) {
      // sharp-edged strata: quantise a little of the radius into ledges
      d += 0.03 * (Math.round(ny * 6 + noise(nx * 2, nz * 2, o) * 2) / 6 - ny);
      // a couple of flat fracture faces
      d = Math.min(d, 1.05 - 0.25 * Math.max(0, nx * 0.7 + ny * 0.7));
    }
    const x = nx * d * sx, z = nz * d * sz;
    let y = ny * d * sy;
    if (y < -0.1) y = -0.1 + (y + 0.1) * 0.25;           // flattened base
    posArr[k] = x * radius; posArr[k + 1] = y * radius; posArr[k + 2] = z * radius;
  }
  pos.needsUpdate = true;
  if (shape.height !== undefined) {
    let top = -Infinity, bottom = Infinity;
    for (let i = 0; i < pos.count; i++) {
      const y = held(posArr[i * 3 + 1], i * 3 + 1, posArr.length);
      if (y > top) top = y;
      if (y < bottom) bottom = y;
    }
    const k = shape.height / (top - bottom);
    for (let i = 0; i < pos.count; i++) posArr[i * 3 + 1] = (held(posArr[i * 3 + 1], i * 3 + 1, posArr.length) - bottom) * k;
  }
  g.rotateY(rng() * Math.PI * 2);
  if (worn) weld(g);          // shared vertices, so the normals are smooth: a water-worn surface
  g.computeVertexNormals();
  // vertex colours: mineral grain, darker crevices, lichen on the upper faces
  const p = g.getAttribute("position"), nrm = g.getAttribute("normal");
  const pArr = p.array, nArr = nrm.array;
  const col = new Float32Array(p.count * 3);
  // colours worked in sRGB (setHSL's default is the linear working space, which washes rock out to white)
  const hue = 0.06 + rng() * 0.06, sat = 0.05 + rng() * 0.1, light = (worn ? 0.26 : 0.22) + rng() * 0.12;
  const lichenCol = new THREE.Color(0x5d6236);
  const c = new THREE.Color();
  const invR = 1 / radius, lichenScale = worn ? 0.25 : 0.45;
  for (let i = 0; i < p.count; i++) {
    const k = i * 3;
    const x = held(pArr[k], k, pArr.length) * invR, y = held(pArr[k + 1], k + 1, pArr.length) * invR, z = held(pArr[k + 2], k + 2, pArr.length) * invR;
    const grain = noise(x * 9 + o, y * 9, z * 9) * 0.5 + noise(x * 23, y * 23 + o, z * 23) * 0.25;
    const crev = noise(x * 2.5, y * 2.5, z * 2.5 + o);
    c.setHSL(hue, sat, clamp(light + grain * 0.12 - Math.max(0, -crev) * 0.14, 0.06, 0.55), THREE.SRGBColorSpace);
    const lichen = smoothstep(0.6, 0.9, held(nArr[k + 1], k + 1, nArr.length)) * smoothstep(0.25, 0.5, noise(x * 5 + 9, y * 5, z * 5 + o));
    c.lerp(lichenCol, lichen * lichenScale);
    if (y < -0.05) c.multiplyScalar(0.7);               // damp soil-stained base
    col[k] = c.r; col[k + 1] = c.g; col[k + 2] = c.b;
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
  const vert = (k: number): number => held(verts[k], k, verts.length);
  for (let k = 0; k < verts.length; k += 3) {
    const x = vert(k), y = vert(k + 1), z = vert(k + 2);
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
  const env = new Float32Array(bins).fill(-Infinity), top = (b: number): number => held(env[b], b, bins);
  for (let i = 0; i < pos.count; i++) {
    const d = Math.hypot(pos.getX(i), pos.getZ(i));
    const b = Math.min(bins - 1, Math.floor((d / rMax) * bins));
    env[b] = Math.max(top(b), pos.getY(i));
  }
  for (let b = bins - 2; b >= 0; b--) env[b] = Math.max(top(b), top(b + 1));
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
  // a point is never nearer the middle than it is along x alone, so one off the footprint along x is
  // off it, answered without its distance (most of what is asked: every rock about, for every point)
  if (Math.abs(x - rock.x) >= rock.r) return -Infinity;
  const d = Math.hypot(x - rock.x, z - rock.z);
  if (d >= rock.r) return -Infinity;
  const b = Math.min(rock.env.length - 1, Math.floor((d / rock.r) * rock.env.length));
  return rock.y + held(rock.env[b], b, rock.env.length);
}

/**
 * Whether the straight stretch from p along unit d for len clears the obstacle enlarged vertically
 * by gap and horizontally by radialGap. These margins describe a conservative cylindrical
 * enlargement, not exact Euclidean distance at a ledge's corner. With radialGap zero this judges
 * height alone; a tube supplies its radius plus clearance on both axes. Ring k of the envelope's n is the
 * annulus out to the radius R = ((k + 1) / n) r, closed at that outer edge, and the envelope is never
 * higher further out, so the stretch clears the rock exactly where, for every k, the part of it over
 * the closed disc of radius R + radialGap stands gap above ring k's top: a point over a ring further in is over
 * this disc too, and is held to its own ring's top, which is no lower. A point on a ring's edge is
 * so judged against the ring just inside it, and one on the footprint's edge against the outermost
 * ring, so a stretch that only touches a ring's edge, or stands upright on one, is judged as over
 * that ring. The part over a disc is one interval [lo, hi] of the stretch, and its height is linear
 * along it, so it is lowest at lo or at hi. The interval runs between the roots of |q + f h|^2 = (R + radialGap)^2
 * in f, q the base's and h the direction's horizontal part, clamped to the stretch, and is empty
 * where there is no root (the stretch misses the circle: the root is NaN and no comparison takes it);
 * an upright stretch, with no horizontal part (a = 0), is over the disc along all of its length or
 * none of it. The rings are judged from the outermost in and the judging ends at the first disc the
 * stretch has no part over, the answer every ring would give: a stretch passing no rock, as most
 * asked about do, costs one ring and not the envelope's twenty-four (board task 106f2db8).
 *
 * Args:
 *   rock (Obstacle): the obstacle.
 *   p (THREE.Vector3): the stretch's base.
 *   d (THREE.Vector3): its unit direction.
 *   len (number): its length, 0 or more.
 *   gap (number): how far above the top it must stand.
 *   radialGap (number): how far outside a ring's side it must stand when below its enlarged top, 0 or more.
 *
 * Returns:
 *   boolean: false where some point enters the enlarged obstacle, true otherwise.
 */
export function rockClears(rock: Obstacle, p: THREE.Vector3, d: THREE.Vector3, len: number, gap: number, radialGap: number): boolean {
  const qx = p.x - rock.x, qz = p.z - rock.z, ex = qx + d.x * len, ez = qz + d.z * len;
  const rOut = rock.r + radialGap;
  if ((qx > rOut && ex > rOut) || (qx < -rOut && ex < -rOut) || (qz > rOut && ez > rOut) || (qz < -rOut && ez < -rOut)) return true;
  const n = rock.env.length;
  if (Math.min(p.y, p.y + d.y * len) >= rock.y + held(rock.env[0], 0, n) + gap) return true;
  const a = d.x * d.x + d.z * d.z, b = 2 * (qx * d.x + qz * d.z), c = qx * qx + qz * qz;
  // from the outermost ring in: the discs lie one inside the next, so the part of the stretch over
  // each lies within the part over the one before (a smaller R gives a root no greater, so a lo no
  // less and a hi no greater, or no root at all), and a stretch with no part over one disc has none
  // over any further in. Most stretches asked about pass no rock, and end at the outermost ring.
  for (let k = n - 1; k >= 0; k--) {
    const R = ((k + 1) / n) * rock.r + radialGap, top = rock.y + held(rock.env[k], k, n) + gap;
    const root = Math.sqrt(b * b - 4 * a * (c - R * R));
    const lo = a === 0 ? (c <= R * R ? 0 : Infinity) : Math.max(0, (-b - root) / (2 * a));
    const hi = a === 0 ? len : Math.min(len, (-b + root) / (2 * a));
    if (!(lo <= hi)) return true;
    if (Math.min(p.y + d.y * lo, p.y + d.y * hi) < top) return false;
  }
  return true;
}
