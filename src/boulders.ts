/**
 * Large climbable boulders of varying sizes (board task fa24658b): closed, welded, star-shaped
 * procedural rock scans built directly into ScanModel (tree-shape.ts) so they share the exact 3D
 * climbing, contact, steering, camera, prop-exclusion, and streaming pipeline as tree bark.
 */
import * as THREE from "three";
import { boulderShader } from "./boulder-shader.js";
import { canvasTexture, paint } from "./canvas.js";
import { ROUTES } from "./routes.js";
import { BODY_BACK, BODY_FRONT, startGap, type StartPose } from "./start.js";
import { WALL_CLEARANCE } from "./steering.js";
import { WORLD_SIZE, terrainHeight, wrapCoord } from "./terrain.js";
import { LOAD_MARGIN } from "./tree-field.js";
import {
  START_CELL, TREE_CELL, blocksStart, type PlacedTree,
} from "./tree-layout.js";
import type { TrunkMesh } from "./tree-scan.js";
import { buildScan, nearestWall, newWallHit, standTree, type ScanModel } from "./tree-shape.js";
import { held, makeNoise3 } from "./util.js";
import { fnv1a32 } from "./world/hash.js";
import { seededRandom } from "./world/random.js";

/** Scan-ID prefix distinguishing climbable boulders from scanned tree trunks. */
export const BOULDER_PREFIX = "boulder_";
/** Whether a scan ID belongs to a climbable boulder rather than a tree trunk. */
export const isBoulderId = (id: string): boolean => id.startsWith(BOULDER_PREFIX);

/** Base cell index for placed boulders so boulder (i, j) keys never collide with tree cells. */
export const BOULDER_ID_BASE = 1000;
/** Scale multiplier range for placed boulders: keeps WOOD_REACH * k >= 7.0 > feeler reach and gridMargin >= 29 > START_CLEAR. */
export const BOULDER_SCALE = { lo: 0.44, hi: 0.56 } as const;
/** Depth below y = 0 (scan metres) that every boulder base extends, guaranteeing buried rock under any soil slope. */
export const BOULDER_BURIAL = 0.035;
/** Minimum horizontal clearance between a boulder footprint and any tree's bark or another boulder (units). */
const TREE_GAP = 8;
const BOULDER_GAP = 10;
/** Extra margin past LOAD_MARGIN keeping the open-floor clearing free of streamed boulders. */
const OPEN_CLEAR_MARGIN = LOAD_MARGIN + 25;

/** Design specification for one climbable boulder archetype in scan metres. */
export interface BoulderSpec {
  readonly id: string;
  readonly seed: number;
  readonly radius: number;
  readonly height: number;
  readonly strata: number;
  readonly flatTop: number;
  readonly hue: number;
  readonly sat: number;
  readonly light: number;
  readonly moss: number;
}

/** Four varied climbable boulder archetypes ranging from medium granite blocks (~5u tall) to giant mossy outcrops (~16u tall). */
export const BOULDER_SPECS: readonly BoulderSpec[] = [
  { id: "boulder_01", seed: 4101, radius: 0.085, height: 0.075, strata: 0.025, flatTop: 0.18, hue: 0.08, sat: 0.08, light: 0.34, moss: 0.24 },
  { id: "boulder_02", seed: 4202, radius: 0.135, height: 0.095, strata: 0.045, flatTop: 0.42, hue: 0.09, sat: 0.11, light: 0.37, moss: 0.32 },
  { id: "boulder_03", seed: 4303, radius: 0.165, height: 0.165, strata: 0.035, flatTop: 0.18, hue: 0.06, sat: 0.06, light: 0.28, moss: 0.36 },
  { id: "boulder_04", seed: 4404, radius: 0.215, height: 0.225, strata: 0.040, flatTop: 0.28, hue: 0.10, sat: 0.09, light: 0.31, moss: 0.48 },
];

/**
 * Build a closed, welded, star-shaped boulder TrunkMesh in scan metres from a subdivided icosahedron.
 * Because every vertex moves radially with strictly positive radius, the shell is guaranteed manifold
 * with zero open edges and zero self-crossings.
 */
export function boulderMesh(spec: BoulderSpec): TrunkMesh {
  const ico = new THREE.IcosahedronGeometry(1, 5);
  const rawPos = ico.getAttribute("position");
  const noise = makeNoise3(spec.seed);
  const keyToIndex = new Map<string, number>();
  const unitVerts: number[] = [];
  const indicesList: number[] = [];
  for (let i = 0; i < rawPos.count; i++) {
    const ux = rawPos.getX(i), uy = rawPos.getY(i), uz = rawPos.getZ(i);
    const key = `${Math.round(ux * 1e5)},${Math.round(uy * 1e5)},${Math.round(uz * 1e5)}`;
    let idx = keyToIndex.get(key);
    if (idx === undefined) {
      idx = unitVerts.length / 3;
      keyToIndex.set(key, idx);
      unitVerts.push(ux, uy, uz);
    }
    indicesList.push(idx);
  }
  ico.dispose();

  const vertCount = unitVerts.length / 3;
  const positions = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  let maxAbove = 0;
  const rawY = new Float32Array(vertCount);
  for (let v = 0; v < vertCount; v++) {
    const ux = held(unitVerts[v * 3], v * 3, unitVerts.length);
    const uy = held(unitVerts[v * 3 + 1], v * 3 + 1, unitVerts.length);
    const uz = held(unitVerts[v * 3 + 2], v * 3 + 2, unitVerts.length);
    const n1 = noise(ux * 1.4 + 3, uy * 1.4, uz * 1.4);
    const n2 = noise(ux * 3.2, uy * 3.2 + 7, uz * 3.2);
    const n3 = noise(ux * 6.5 + 5, uy * 6.5, uz * 6.5 + 2);
    const strata = Math.sin(uy * 14 + n1 * 3) * 0.45 * spec.strata;
    // Rooted outcrop profile: widest near the soil line (uy = 0) with a gentle base flare so the
    // exposed rock meets the dirt at an obtuse/vertical angle with zero acute undercut traps.
    const flare = 1 + 0.08 * Math.exp(-Math.abs(uy) * 5);
    const rad = Math.max(0.6, (1 + 0.14 * n1 + 0.05 * n2 + 0.02 * n3 + strata) * flare);
    positions[v * 3] = ux * rad * spec.radius;
    positions[v * 3 + 2] = uz * rad * spec.radius;
    if (uy >= 0) {
      const y = Math.tanh(uy * (1 + spec.flatTop * 2.2)) * rad;
      rawY[v] = y;
      if (y > maxAbove) maxAbove = y;
    } else {
      rawY[v] = uy;
    }
  }

  for (let v = 0; v < vertCount; v++) {
    const ry = held(rawY[v], v, rawY.length);
    const y = ry >= 0 ? (ry / maxAbove) * spec.height : ry * BOULDER_BURIAL;
    positions[v * 3 + 1] = y;
  }

  const indices = Uint32Array.from(indicesList);
  const normals = new Float32Array(vertCount * 3);
  for (let t = 0; t < indices.length; t += 3) {
    const ia = held(indices[t], t, indices.length);
    const ib = held(indices[t + 1], t + 1, indices.length);
    const ic = held(indices[t + 2], t + 2, indices.length);
    const ax = held(positions[ia * 3], ia * 3, positions.length);
    const ay = held(positions[ia * 3 + 1], ia * 3 + 1, positions.length);
    const az = held(positions[ia * 3 + 2], ia * 3 + 2, positions.length);
    const ux = held(positions[ib * 3], ib * 3, positions.length) - ax;
    const uy = held(positions[ib * 3 + 1], ib * 3 + 1, positions.length) - ay;
    const uz = held(positions[ib * 3 + 2], ib * 3 + 2, positions.length) - az;
    const wx = held(positions[ic * 3], ic * 3, positions.length) - ax;
    const wy = held(positions[ic * 3 + 1], ic * 3 + 1, positions.length) - ay;
    const wz = held(positions[ic * 3 + 2], ic * 3 + 2, positions.length) - az;
    const nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
    for (const iv of [ia, ib, ic]) {
      normals[iv * 3] = held(normals[iv * 3], iv * 3, normals.length) + nx;
      normals[iv * 3 + 1] = held(normals[iv * 3 + 1], iv * 3 + 1, normals.length) + ny;
      normals[iv * 3 + 2] = held(normals[iv * 3 + 2], iv * 3 + 2, normals.length) + nz;
    }
  }
  for (let v = 0; v < vertCount; v++) {
    const nx = held(normals[v * 3], v * 3, normals.length);
    const ny = held(normals[v * 3 + 1], v * 3 + 1, normals.length);
    const nz = held(normals[v * 3 + 2], v * 3 + 2, normals.length);
    const len = Math.hypot(nx, ny, nz);
    const unx = nx / len, uny = ny / len, unz = nz / len;
    normals[v * 3] = unx;
    normals[v * 3 + 1] = uny;
    normals[v * 3 + 2] = unz;
    const px = held(positions[v * 3], v * 3, positions.length);
    const py = held(positions[v * 3 + 1], v * 3 + 1, positions.length);
    const pz = held(positions[v * 3 + 2], v * 3 + 2, positions.length);
    const ax = Math.abs(unx), ay = Math.abs(uny), az = Math.abs(unz);
    if (ax >= ay && ax >= az) {
      uvs[v * 2] = pz * 7;
      uvs[v * 2 + 1] = py * 7;
    } else if (ay >= az) {
      uvs[v * 2] = px * 7;
      uvs[v * 2 + 1] = pz * 7;
    } else {
      uvs[v * 2] = px * 7;
      uvs[v * 2 + 1] = py * 7;
    }
  }
  return { positions, normals, uvs, indices };
}

let cachedBoulderScans: readonly ScanModel[] | null = null;

/** Authoritative ScanModels for all four climbable boulder archetypes, built lazily on first use. */
export function boulderScans(): readonly ScanModel[] {
  if (cachedBoulderScans === null) {
    cachedBoulderScans = BOULDER_SPECS.map(spec => buildScan(spec.id, boulderMesh(spec)));
  }
  return cachedBoulderScans;
}

/** Whether a candidate boulder at (x, z) with footprint r keeps clear of every fixed route and open clearing. */
function clearsRoutes(x: number, z: number, r: number): boolean {
  for (const [name, pose] of ROUTES.entries()) {
    if (name === "open" && Math.hypot(wrapCoord(x - pose.x), wrapCoord(z - pose.z)) - r < OPEN_CLEAR_MARGIN) return false;
    const fx = Math.sin(pose.heading), fz = Math.cos(pose.heading);
    for (let s = -BODY_FRONT; s <= BODY_BACK + 4; s += 2) {
      const rx = pose.x - fx * s, rz = pose.z - fz * s;
      if (Math.hypot(wrapCoord(x - rx), wrapCoord(z - rz)) < r + WALL_CLEARANCE + 4) return false;
    }
  }
  return true;
}

/** Planned start-grove showcase boulders framing the origin clearing on Frame 1 across all four sizes. */
const START_BOULDERS: readonly { readonly specIndex: number; readonly scale: number; readonly angle: number; readonly dist: number; readonly turn: number }[] = [
  { specIndex: 0, scale: 0.46, angle: -0.95, dist: 38, turn: 0.7 },
  { specIndex: 2, scale: 0.48, angle: 0.96, dist: 46, turn: 2.1 },
  { specIndex: 3, scale: 0.52, angle: -1.25, dist: 74, turn: 4.3 },
  { specIndex: 1, scale: 0.50, angle: 1.48, dist: 76, turn: 1.2 },
];

/**
 * Place climbable boulders of varying sizes across all groves, with four varied showcase boulders
 * flanking the start clearing on Frame 1 while keeping clear of the start body, all fixed routes,
 * the open-floor clearing, every tree trunk, and each other.
 *
 * Args:
 *   seed (number): world seed.
 *   start (StartPose): the game's starting pose.
 *   trees (readonly PlacedTree[]): the already-placed trees.
 *
 * Returns:
 *   PlacedTree[]: placed climbable boulders ready to join TreeLayout.
 */
export function placeBoulders(seed: number, start: StartPose, trees: readonly PlacedTree[]): PlacedTree[] {
  const scans = boulderScans();
  const gap = startGap(start);
  const hit = newWallHit();
  const placed: PlacedTree[] = [];
  const perSide = WORLD_SIZE / TREE_CELL;

  const clearsTrees = (x: number, z: number, minDist: number): boolean => {
    hit.dist = Infinity;
    for (const t of trees) {
      const lx = wrapCoord(x - t.x), lz = wrapCoord(z - t.z);
      if (Math.hypot(lx, lz) > t.shape.ground + minDist) continue;
      nearestWall(t.shape, lx, lz, false, hit);
      if (hit.dist < minDist) return false;
    }
    return true;
  };

  const fits = (x: number, z: number, r: number): boolean => {
    if (blocksStart(gap(x, z), r)) return false;
    if (!clearsRoutes(x, z, r)) return false;
    if (!clearsTrees(x, z, r + TREE_GAP)) return false;
    for (const b of placed) {
      if (Math.hypot(wrapCoord(x - b.x), wrapCoord(z - b.z)) < r + b.shape.footprint + BOULDER_GAP) return false;
    }
    return true;
  };

  let idSeq = 0;
  // Showcase boulders framing the start clearing (visible immediately from ORIGIN_START)
  for (const spot of START_BOULDERS) {
    const scan = held(scans[spot.specIndex], spot.specIndex, scans.length);
    const shape = standTree(scan, spot.scale, spot.turn);
    const x = wrapCoord(start.x + Math.sin(start.heading + spot.angle) * spot.dist);
    const z = wrapCoord(start.z + Math.cos(start.heading + spot.angle) * spot.dist);
    if (fits(x, z, shape.footprint)) {
      placed.push({ i: BOULDER_ID_BASE + idSeq++, j: 0, x, y: terrainHeight(x, z), z, shape });
    }
  }

  // Two varied climbable boulders near each non-start grove's primary tree
  for (const primary of trees) {
    if (primary.i >= perSide || (primary.i === START_CELL && primary.j === START_CELL)) continue;
    const rng = seededRandom(fnv1a32(`boulder:${primary.i}:${primary.j}`) ^ seed);
    for (let slot = 0; slot < 2; slot++) {
      const which = (primary.i * 3 + primary.j * 5 + slot * 2) % scans.length;
      const scan = held(scans[which], which, scans.length);
      const scale = BOULDER_SCALE.lo + rng() * (BOULDER_SCALE.hi - BOULDER_SCALE.lo);
      const shape = standTree(scan, scale, rng() * Math.PI * 2);
      const baseAngle = rng() * Math.PI * 2;
      const dist = 48 + rng() * 54;
      for (let attempt = 0; attempt < 8; attempt++) {
        const angle = baseAngle + attempt * (Math.PI / 4);
        const x = wrapCoord(primary.x + Math.sin(angle) * dist);
        const z = wrapCoord(primary.z + Math.cos(angle) * dist);
        if (fits(x, z, shape.footprint)) {
          placed.push({ i: BOULDER_ID_BASE + idSeq++, j: 0, x, y: terrainHeight(x, z), z, shape });
          break;
        }
      }
    }
  }

  return placed;
}

const paintedRockCanvases = new Map<string, HTMLCanvasElement>();

/** Seamless procedural granite/moss diffuse texture painted once per boulder archetype. */
function rockCanvas(spec: BoulderSpec): HTMLCanvasElement {
  const existing = paintedRockCanvases.get(spec.id);
  if (existing !== undefined) return existing;
  const size = 256, { canvas, g } = paint(size, size);
  const rng = seededRandom(spec.seed * 31 + 17);
  const base = new THREE.Color().setHSL(spec.hue, spec.sat, spec.light, THREE.SRGBColorSpace);
  g.fillStyle = `#${base.getHexString()}`;
  g.fillRect(0, 0, size, size);
  const wrapped = (draw: (dx: number, dy: number) => void): void => {
    for (const dx of [-size, 0, size]) for (const dy of [-size, 0, size]) draw(dx, dy);
  };
  const blotch = (x: number, y: number, r: number, color: string): void => {
    const grad = g.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, color);
    grad.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = grad;
    wrapped((dx, dy) => {
      if (x + dx + r < 0 || x + dx - r > size || y + dy + r < 0 || y + dy - r > size) return;
      g.save(); g.translate(dx, dy); g.fillRect(x - r, y - r, r * 2, r * 2); g.restore();
    });
  };
  // mineral mottling and darker fracture pockets
  for (let i = 0; i < 90; i++) {
    const dark = rng() < 0.55;
    blotch(rng() * size, rng() * size, 12 + rng() * 38,
      dark ? `rgba(26,24,22,${0.18 + rng() * 0.22})` : `rgba(170,164,152,${0.12 + rng() * 0.16})`);
  }
  // moss and lichen patches scaled by spec.moss
  const mossCount = Math.round(28 * spec.moss);
  for (let i = 0; i < mossCount; i++) {
    blotch(rng() * size, rng() * size, 10 + rng() * 28, `rgba(92,108,58,${0.22 + rng() * 0.28})`);
  }
  // fine stone speckle
  for (let i = 0; i < 2400; i++) {
    const v = rng();
    g.fillStyle = v < 0.5 ? `rgba(20,18,16,${0.28 + rng() * 0.25})` : `rgba(195,190,180,${0.22 + rng() * 0.22})`;
    const r = 0.8 + rng() * 1.6;
    g.fillRect(rng() * size, rng() * size, r, r);
  }
  paintedRockCanvases.set(spec.id, canvas);
  return canvas;
}

/** Side length (power of 2) of the procedural seamless boulder relief normal map. */
export const ROCK_NORMAL_SIZE = 256;
/** Slope scale converting periodic granite height differences into tangent-space normals. */
const ROCK_NORMAL_STRENGTH = 4.2;
let cachedRockNormalBytes: Uint8Array<ArrayBuffer> | null = null;

const LITTLE_ENDIAN = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1;

/** Precompute one period x period periodic hash lattice for periodicNoise2 (bit-identical to fnv1a32 per cell). */
function noiseLattice(period: number, seed: number): Float64Array {
  const table = new Float64Array(period * period);
  for (let iy = 0; iy < period; iy++) {
    const row = iy * period;
    for (let ix = 0; ix < period; ix++) {
      table[row + ix] = (fnv1a32(`${seed}:${ix}:${iy}`) >>> 0) / 0x100000000;
    }
  }
  return table;
}

/**
 * Bake a seamless RGBA tangent-space normal map for granite pitting and micro-fractures once.
 *
 * Returns:
 *   Uint8Array: ROCK_NORMAL_SIZE x ROCK_NORMAL_SIZE x 4 linear normal bytes packed as (n + 1) / 2.
 */
export function rockNormalData(): Uint8Array<ArrayBuffer> {
  if (cachedRockNormalBytes !== null) return cachedRockNormalBytes;
  const n = ROCK_NORMAL_SIZE, mask = n - 1;
  const heights = new Float32Array(n * n);
  const octaves: readonly (readonly [number, number, number])[] = [
    [8, 0.50, 9101], [16, 0.28, 9202], [32, 0.14, 9303], [64, 0.08, 9404],
  ];
  const lattices = octaves.map(([period, weight, seed]) => {
    const table = noiseLattice(period, seed);
    return { period, weight, view: new DataView(table.buffer) };
  });
  for (let y = 0; y < n; y++) {
    const yRow = y * n;
    for (let x = 0; x < n; x++) {
      let h = 0;
      for (let o = 0; o < lattices.length; o++) {
        const lat = held(lattices[o], o, lattices.length);
        const period = lat.period, view = lat.view;
        const px = (x / n) * period, py = (y / n) * period;
        const gx = Math.floor(px), gy = Math.floor(py);
        const fx = px - gx, fy = py - gy;
        const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
        const x0 = gx % period, x1 = (x0 + 1) % period;
        const y0 = (gy % period) * period, y1 = ((gy + 1) % period) * period;
        const a = view.getFloat64((y0 + x0) << 3, LITTLE_ENDIAN);
        const b = view.getFloat64((y0 + x1) << 3, LITTLE_ENDIAN);
        const c = view.getFloat64((y1 + x0) << 3, LITTLE_ENDIAN);
        const d = view.getFloat64((y1 + x1) << 3, LITTLE_ENDIAN);
        h += ((a + (b - a) * sx) + ((c + (d - c) * sx) - (a + (b - a) * sx)) * sy) * lat.weight;
      }
      heights[yRow + x] = h;
    }
  }
  const hView = new DataView(heights.buffer);
  const data = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) {
    const yPrev = ((y - 1) & mask) * n, yRow = y * n, yNext = ((y + 1) & mask) * n;
    for (let x = 0; x < n; x++) {
      const hL = hView.getFloat32((yRow + ((x - 1) & mask)) << 2, LITTLE_ENDIAN);
      const hR = hView.getFloat32((yRow + ((x + 1) & mask)) << 2, LITTLE_ENDIAN);
      const hD = hView.getFloat32((yPrev + x) << 2, LITTLE_ENDIAN);
      const hU = hView.getFloat32((yNext + x) << 2, LITTLE_ENDIAN);
      const dx = (hR - hL) * 0.5 * ROCK_NORMAL_STRENGTH;
      const dy = (hU - hD) * 0.5 * ROCK_NORMAL_STRENGTH;
      const len = Math.hypot(dx, dy, 1);
      const out = (yRow + x) * 4;
      data[out] = Math.round(((-dx / len) * 0.5 + 0.5) * 255);
      data[out + 1] = Math.round(((-dy / len) * 0.5 + 0.5) * 255);
      data[out + 2] = Math.round(((1 / len) * 0.5 + 0.5) * 255);
      data[out + 3] = 255;
    }
  }
  cachedRockNormalBytes = data;
  return data;
}

/**
 * Create triplanar granite PBR materials for every climbable boulder archetype (board task 8d4f518b).
 *
 * Args:
 *   anisotropy (number): max texture anisotropy supported by the renderer.
 *
 * Returns:
 *   ReadonlyMap<string, THREE.MeshStandardMaterial>: one triplanar material per boulder scan ID.
 */
export function boulderMaterials(
  anisotropy: number,
): ReadonlyMap<string, THREE.MeshStandardMaterial> {
  const normalTex = new THREE.DataTexture(rockNormalData(), ROCK_NORMAL_SIZE, ROCK_NORMAL_SIZE, THREE.RGBAFormat);
  normalTex.wrapS = normalTex.wrapT = THREE.RepeatWrapping;
  normalTex.generateMipmaps = true;
  normalTex.minFilter = THREE.LinearMipmapLinearFilter;
  normalTex.magFilter = THREE.LinearFilter;
  normalTex.anisotropy = anisotropy;
  normalTex.needsUpdate = true;

  const map = new Map<string, THREE.MeshStandardMaterial>();
  for (const spec of BOULDER_SPECS) {
    const tex = canvasTexture(rockCanvas(spec), true, anisotropy);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    const mat = new THREE.MeshStandardMaterial({
      roughness: 0.92, metalness: 0.03, side: THREE.FrontSide,
    });
    mat.onBeforeCompile = (shader): void => { boulderShader(shader, { color: tex, normal: normalTex }); };
    mat.customProgramCacheKey = (): string => "boulder-triplanar";
    map.set(spec.id, mat);
  }
  return map;
}
