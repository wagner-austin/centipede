/**
 * Canopy leaves that grow on tree branches and bend smoothly under the centipede's load
 * (docs/plans/trees.md Stage three, board task 2fa1ca90).
 *
 * Single source of truth: every leaf owns a stem anchor, orthonormal rest basis (fwd, right, up),
 * blade length/width, and live cantilever bend angle (angle, vel). Both the drawn InstancedMesh
 * instance matrix and the Surface.nearest / Surface.cast / planted-foot carry queries evaluate the
 * exact same live rotated basis and blade width profile every frame.
 */
import * as THREE from "three";
import { canvasTexture, paint } from "./canvas.js";
import { clamp } from "./overlay/CursorState.js";
import { WORLD_SIZE, wrapCoord } from "./terrain.js";
import { REACH_CELL, type PlacedTree } from "./tree-layout.js";
import { fromScan, type ScanModel } from "./tree-shape.js";
import { held } from "./util.js";
import { fnv1a32 } from "./world/hash.js";
import { seededRandom } from "./world/random.js";

/** Maximum downward stem-pivot deflection under load (radians, ~19.5 degrees). */
export const LEAF_MAX_BEND = 0.34;
/** Target bend per unit normalized load (radians). */
export const LEAF_BEND_PER_LOAD = 0.32;
/** Natural frequency of the critically damped leaf spring-damper (rad/s; zeta = 1.0). */
export const LEAF_OMEGA = 10;
/** Rest snap threshold below which an unloaded leaf becomes inactive (radians / rad/s). */
export const LEAF_REST_EPS = 1e-5;
/** Leaf blade length and half-width ranges (units, scaled proportionally to the 0.38..0.48 tree crowns). */
export const LEAF_LENGTH = { lo: 8, hi: 11 } as const;
export const LEAF_HALF_WIDTH = { lo: 2.2, hi: 3.0 } as const;
/** Number of leaves anchored per tree crown. */
export const LEAVES_PER_TREE = 40;
/** Margin along a leaf's blade width profile near the stem so every stem point stays within PATH_REACH of bark. */
export const STEM_MIN_WIDTH = 0.12;

const REACH_N = WORLD_SIZE / REACH_CELL;
const NO_LEAVES: readonly TreeLeaf[] = [];
const crownCache = new WeakMap<ScanModel, readonly number[]>();

/**
 * Cached indices of evenly spaced upper sunlit branch vertices for a scan (shared across all trees
 * of that species). Greedy farthest-point sampling spreads leaves across every branch of the crown
 * instead of clustering them on dense mesh strips.
 */
function crownCandidates(scan: ScanModel): readonly number[] {
  const cached = crownCache.get(scan);
  if (cached !== undefined) return cached;
  const pos = scan.mesh.positions;
  const nrm = scan.mesh.normals;
  const nVerts = pos.length / 3;
  const minScanY = scan.hi[1] * 0.80;
  const raw: number[] = [];
  for (let v = 0; v < nVerts; v++) {
    const sy = held(pos[v * 3 + 1], v * 3 + 1, pos.length);
    const ny = held(nrm[v * 3 + 1], v * 3 + 1, nrm.length);
    if (sy >= minScanY && ny >= 0.45) raw.push(v);
  }
  const count = Math.min(LEAVES_PER_TREE, raw.length);
  const picked: number[] = [];
  const minD2 = new Float64Array(raw.length);
  minD2.fill(Infinity);
  let bestIdx = 0;
  for (let k = 0; k < count; k++) {
    const v = held(raw[bestIdx], bestIdx, raw.length);
    picked.push(v);
    const bx = held(pos[v * 3], v * 3, pos.length);
    const by = held(pos[v * 3 + 1], v * 3 + 1, pos.length);
    const bz = held(pos[v * 3 + 2], v * 3 + 2, pos.length);
    let farD2 = -1;
    let nextIdx = 0;
    for (let i = 0; i < raw.length; i++) {
      const rv = held(raw[i], i, raw.length);
      const dx = held(pos[rv * 3], rv * 3, pos.length) - bx;
      const dy = held(pos[rv * 3 + 1], rv * 3 + 1, pos.length) - by;
      const dz = held(pos[rv * 3 + 2], rv * 3 + 2, pos.length) - bz;
      const d2 = dx * dx + dy * dy + dz * dz;
      const prev = held(minD2[i], i, minD2.length);
      const cur = d2 < prev ? d2 : prev;
      minD2[i] = cur;
      if (cur > farD2) { farD2 = cur; nextIdx = i; }
    }
    bestIdx = nextIdx;
  }
  crownCache.set(scan, picked);
  return picked;
}

/**
 * Normalized half-width in [0, 1] at fractional distance t in [0, 1] from stem to tip.
 * Shared verbatim by the rendered blade geometry and the contact/cast queries so drawn triangles
 * and walkable leaf edges agree identically.
 */
export function leafWidthProfile(t: number): number {
  const s = clamp(t, 0, 1);
  if (s >= 1) return 0;
  const bell = Math.sin(Math.PI * Math.pow(s, 0.72));
  return s < 0.2 ? Math.max(STEM_MIN_WIDTH, bell) : bell;
}

/** One physical and visual canopy leaf anchored onto a tree branch. */
export interface TreeLeaf {
  readonly id: number;
  readonly tree: PlacedTree;
  /** Instance index within its tree's InstancedMesh. */
  readonly slot: number;
  /** Stem anchor in world coordinates, canonical [-WORLD_HALF, WORLD_HALF). */
  readonly stemX: number;
  readonly stemY: number;
  readonly stemZ: number;
  /** Unit rest forward direction along the blade (stem -> tip). */
  readonly fx: number;
  readonly fy: number;
  readonly fz: number;
  /** Unit right axis across the blade (pivot axis for downward gravity bend). */
  readonly rx: number;
  readonly ry: number;
  readonly rz: number;
  /** Unit rest surface normal (right x fwd, always uy > 0). */
  readonly ux: number;
  readonly uy: number;
  readonly uz: number;
  readonly length: number;
  readonly halfWidth: number;
  /** Live downward cantilever bend angle around right (radians, >= 0). */
  angle: number;
  /** Live angular velocity (rad/s). */
  vel: number;
  /** Accumulated normalized load for the current step (cleared after step()). */
  load: number;
  /** Whether this leaf's bend changed in the latest physics sub-step (consumed by carryLeaves). */
  moved: boolean;
  /** Whether the drawn InstancedMesh matrix needs refreshing for this leaf (consumed by TreeField.syncLeaves). */
  meshDirty: boolean;
}

/** Live rotated orthonormal frame of a leaf at its current bend angle. */
export interface LeafFrame {
  fx: number; fy: number; fz: number;
  ux: number; uy: number; uz: number;
}

/** Reusable hit structure for LeafField.nearest. */
export interface LeafHit {
  gap: number;
  x: number; y: number; z: number;
  nx: number; ny: number; nz: number;
  leaf: TreeLeaf | null;
  leafU: number;
  leafV: number;
}

export const newLeafHit = (): LeafHit => ({
  gap: Infinity, x: NaN, y: NaN, z: NaN, nx: NaN, ny: NaN, nz: NaN,
  leaf: null, leafU: 0, leafV: 0,
});

/** Reusable hit structure for LeafField.cast. */
export interface LeafCastHit {
  t: number;
  x: number; y: number; z: number;
  nx: number; ny: number; nz: number;
  leaf: TreeLeaf | null;
  leafU: number;
  leafV: number;
}

export const newLeafCastHit = (): LeafCastHit => ({
  t: Infinity, x: NaN, y: NaN, z: NaN, nx: NaN, ny: NaN, nz: NaN,
  leaf: null, leafU: 0, leafV: 0,
});

const _frame: LeafFrame = { fx: 0, fy: 0, fz: 1, ux: 0, uy: 1, uz: 0 };

/** Compute a leaf's live rotated forward and up basis vectors from leaf.angle. */
export function leafFrame(leaf: TreeLeaf, out: LeafFrame): LeafFrame {
  const c = Math.cos(leaf.angle), s = Math.sin(leaf.angle);
  out.fx = leaf.fx * c - leaf.ux * s;
  out.fy = leaf.fy * c - leaf.uy * s;
  out.fz = leaf.fz * c - leaf.uz * s;
  out.ux = leaf.ux * c + leaf.fx * s;
  out.uy = leaf.uy * c + leaf.fy * s;
  out.uz = leaf.uz * c + leaf.fz * s;
  return out;
}

/** Exact half-width of leaf at longitudinal coordinate u in [0, leaf.length]. */
export function leafHalfWidthAt(leaf: TreeLeaf, u: number): number {
  return leaf.halfWidth * leafWidthProfile(u / leaf.length);
}

/**
 * Evaluate world coordinates of a leaf-local point (u, v) near a reference world coordinate
 * (refX, refZ) so wrap-around twins stay continuous.
 */
export function leafPointNear(leaf: TreeLeaf, u: number, v: number, refX: number, refZ: number, out: THREE.Vector3): THREE.Vector3 {
  const f = leafFrame(leaf, _frame);
  const sx = refX - wrapCoord(refX - leaf.stemX);
  const sz = refZ - wrapCoord(refZ - leaf.stemZ);
  return out.set(
    sx + f.fx * u + leaf.rx * v,
    leaf.stemY + f.fy * u + leaf.ry * v,
    sz + f.fz * u + leaf.rz * v,
  );
}

/** Evaluate live outward unit normal of a leaf's walkable top surface. */
export function leafNormal(leaf: TreeLeaf, out: { nx: number; ny: number; nz: number }): void {
  const f = leafFrame(leaf, _frame);
  out.nx = f.ux;
  out.ny = f.uy;
  out.nz = f.uz;
}

/** Write the 4x4 local-to-tree-group matrix for a leaf's InstancedMesh slot. */
export function writeLeafMatrix(leaf: TreeLeaf, out: THREE.Matrix4): THREE.Matrix4 {
  const f = leafFrame(leaf, _frame);
  const L = leaf.length, W = leaf.halfWidth;
  return out.set(
    f.fx * L, f.ux, leaf.rx * W, wrapCoord(leaf.stemX - leaf.tree.x),
    f.fy * L, f.uy, leaf.ry * W, leaf.stemY - leaf.tree.y,
    f.fz * L, f.uz, leaf.rz * W, wrapCoord(leaf.stemZ - leaf.tree.z),
    0, 0, 0, 1,
  );
}

/**
 * Build one tree's deterministic canopy leaves anchored on its upper sunlit branch vertices.
 * Boulders carry no leaves.
 */
export function buildTreeLeaves(tree: PlacedTree, startId: number): TreeLeaf[] {
  if (tree.shape.scan.id.startsWith("boulder_")) return [];
  const scan = tree.shape.scan;
  const pos = scan.mesh.positions;
  const nrm = scan.mesh.normals;
  const candidates = crownCandidates(scan);
  if (candidates.length === 0) return [];
  const rng = seededRandom(fnv1a32(`leaves:${tree.i}:${tree.j}`));
  const leaves: TreeLeaf[] = [];
  const tmp = { x: 0, y: 0, z: 0 };

  for (let slot = 0; slot < LEAVES_PER_TREE; slot++) {
    const pick = slot % candidates.length;
    const v = held(candidates[pick], pick, candidates.length);
    const su = held(pos[v * 3], v * 3, pos.length);
    const sy = held(pos[v * 3 + 1], v * 3 + 1, pos.length);
    const sv = held(pos[v * 3 + 2], v * 3 + 2, pos.length);
    fromScan(tree.shape, su, sy, sv, tmp);

    // Radiate outward from the tree's central axis into sunlit air, level to gently drooping
    const ny = held(nrm[v * 3 + 1], v * 3 + 1, nrm.length);
    const radial = Math.hypot(tmp.x, tmp.z);
    const yaw = radial > 0.5 ? Math.atan2(tmp.x, tmp.z) + (rng() - 0.5) * 0.85 : rng() * Math.PI * 2;
    const pitch = clamp(ny * 0.12 - 0.10 + (rng() - 0.5) * 0.14, -0.14, 0.06);
    const cp = Math.cos(pitch), sp = Math.sin(pitch);
    const fx = Math.sin(yaw) * cp, fy = sp, fz = Math.cos(yaw) * cp;
    // Right = normalize(worldUp x fwd) = (cos(yaw), 0, -sin(yaw))
    const rx = Math.cos(yaw), ry = 0, rz = -Math.sin(yaw);
    // Up = fwd x right (always uy = +cp > 0, so positive bend angle rotates tip downward)
    const ux = fy * rz - fz * ry;
    const uy = fz * rx - fx * rz;
    const uz = fx * ry - fy * rx;

    const length = LEAF_LENGTH.lo + rng() * (LEAF_LENGTH.hi - LEAF_LENGTH.lo);
    const halfWidth = LEAF_HALF_WIDTH.lo + rng() * (LEAF_HALF_WIDTH.hi - LEAF_HALF_WIDTH.lo);
    leaves.push({
      id: startId + slot,
      tree,
      slot,
      stemX: wrapCoord(tree.x + tmp.x),
      stemY: tree.y + tmp.y,
      stemZ: wrapCoord(tree.z + tmp.z),
      fx, fy, fz, rx, ry, rz, ux, uy, uz,
      length,
      halfWidth,
      angle: 0,
      vel: 0,
      load: 0,
      moved: false,
      meshDirty: false,
    });
  }
  return leaves;
}

/** Collection of all canopy leaves in the world with coarse spatial lookup and active-leaf spring integration. */
export class LeafField {
  readonly leaves: readonly TreeLeaf[];
  readonly byTree: ReadonlyMap<PlacedTree, readonly TreeLeaf[]>;
  private readonly grid: Map<number, TreeLeaf[]>;
  private readonly cellMinY: Float64Array;
  private readonly active = new Set<TreeLeaf>();
  private readonly movedList: TreeLeaf[] = [];

  constructor(trees: readonly PlacedTree[]) {
    const all: TreeLeaf[] = [];
    const perTree = new Map<PlacedTree, readonly TreeLeaf[]>();
    for (const t of trees) {
      const list = buildTreeLeaves(t, all.length);
      if (list.length > 0) {
        perTree.set(t, list);
        for (const leaf of list) all.push(leaf);
      }
    }
    this.leaves = all;
    this.byTree = perTree;
    this.grid = new Map<number, TreeLeaf[]>();
    this.cellMinY = new Float64Array(REACH_N * REACH_N).fill(Infinity);
    const maxDrop = Math.sin(LEAF_MAX_BEND);
    for (const leaf of all) {
      const r = leaf.length + leaf.halfWidth + 6;
      const lowY = leaf.stemY - leaf.length * maxDrop - 1;
      for (let cj = Math.floor((leaf.stemZ - r) / REACH_CELL); cj <= Math.floor((leaf.stemZ + r) / REACH_CELL); cj++) {
        for (let ci = Math.floor((leaf.stemX - r) / REACH_CELL); ci <= Math.floor((leaf.stemX + r) / REACH_CELL); ci++) {
          const wi = ((ci % REACH_N) + REACH_N) % REACH_N;
          const wj = ((cj % REACH_N) + REACH_N) % REACH_N;
          const idx = wj * REACH_N + wi;
          let cell = this.grid.get(idx);
          if (cell === undefined) {
            cell = [];
            this.grid.set(idx, cell);
          }
          cell.push(leaf);
          if (lowY < held(this.cellMinY[idx], idx, this.cellMinY.length)) this.cellMinY[idx] = lowY;
        }
      }
    }
  }

  /** Fast O(1) per-cell height guard certifying whether any leaf can lie within reach of (x, y, z). */
  mayHoldLeaf(x: number, y: number, z: number, reach: number): boolean {
    if (this.leaves.length === 0 || !Number.isFinite(x) || !Number.isFinite(z)) return false;
    const ci = ((Math.floor(x / REACH_CELL) % REACH_N) + REACH_N) % REACH_N;
    const cj = ((Math.floor(z / REACH_CELL) % REACH_N) + REACH_N) % REACH_N;
    return y + reach >= held(this.cellMinY[cj * REACH_N + ci], cj * REACH_N + ci, this.cellMinY.length);
  }

  /** Leaves whose stems lie within reach of (x, z), wrap-aware. */
  near(x: number, z: number): readonly TreeLeaf[] {
    if (this.leaves.length === 0 || !Number.isFinite(x) || !Number.isFinite(z)) return NO_LEAVES;
    const ci = ((Math.floor(x / REACH_CELL) % REACH_N) + REACH_N) % REACH_N;
    const cj = ((Math.floor(z / REACH_CELL) % REACH_N) + REACH_N) % REACH_N;
    return this.grid.get(cj * REACH_N + ci) ?? NO_LEAVES;
  }

  /** Accumulate normalized lever-arm load on a leaf for the current physics step. */
  addLoad(leaf: TreeLeaf, weight: number, u: number): void {
    const lever = clamp(u / leaf.length, 0, 1);
    const contrib = weight * lever;
    if (contrib <= 0) return;
    leaf.load += contrib;
    this.active.add(leaf);
  }

  /** Number of leaves currently deflected or carrying load. */
  get activeCount(): number { return this.active.size; }

  /**
   * Advance all active leaves by dt seconds using the exact analytical critically damped
   * spring-damper solution so settled deflection and recovery are frame-rate independent.
   * Returns true if any leaf changed deflection angle during this step.
   */
  step(dt: number): boolean {
    if (this.active.size === 0 || dt <= 0) return false;
    const w = LEAF_OMEGA;
    const e = Math.exp(-w * dt);
    this.movedList.length = 0;
    for (const leaf of [...this.active]) {
      const target = Math.min(LEAF_MAX_BEND, LEAF_BEND_PER_LOAD * leaf.load);
      leaf.load = 0;
      const x0 = leaf.angle - target;
      const v0 = leaf.vel;
      const nextAngle = target + (x0 + (v0 + w * x0) * dt) * e;
      const nextVel = (v0 - w * (v0 + w * x0) * dt) * e;
      if (target === 0 && Math.abs(nextAngle) < LEAF_REST_EPS && Math.abs(nextVel) < LEAF_REST_EPS) {
        leaf.angle = 0;
        leaf.vel = 0;
        leaf.moved = true;
        leaf.meshDirty = true;
        this.movedList.push(leaf);
        this.active.delete(leaf);
      } else {
        leaf.angle = nextAngle;
        leaf.vel = nextVel;
        leaf.moved = true;
        leaf.meshDirty = true;
        this.movedList.push(leaf);
      }
    }
    return true;
  }

  /** Clear per-step moved flags after trail and gait have carried contacts on moved leaves. */
  clearMoved(): void {
    for (const leaf of this.movedList) leaf.moved = false;
    this.movedList.length = 0;
  }

  /** Reset every active leaf back to rest (used on game spawn reset). */
  reset(): void {
    for (const leaf of this.active) {
      leaf.angle = 0;
      leaf.vel = 0;
      leaf.load = 0;
      leaf.moved = false;
      leaf.meshDirty = true;
    }
    this.active.clear();
    this.movedList.length = 0;
  }

  /**
   * Nearest point on any live deformed leaf within reach of (x, y, z).
   * When allowEdgeClamp is false (a supporting solid is already within reach), only points directly
   * over a leaf's blade are considered so the centipede steps off any leaf edge cleanly onto bark.
   */
  nearest(x: number, y: number, z: number, reach: number, out: LeafHit, allowEdgeClamp = true): LeafHit {
    out.gap = Infinity;
    out.leaf = null;
    const list = this.near(x, z);
    if (list.length === 0) return out;
    let best = reach;
    for (const leaf of list) {
      const dy0 = y - leaf.stemY;
      const bound = leaf.length + leaf.halfWidth;
      if (Math.abs(dy0) > bound + best) continue;
      const dx0 = wrapCoord(x - leaf.stemX);
      const dz0 = wrapCoord(z - leaf.stemZ);
      if (dx0 * dx0 + dy0 * dy0 + dz0 * dz0 > (bound + best) * (bound + best)) continue;
      const f = leafFrame(leaf, _frame);
      const h = dx0 * f.ux + dy0 * f.uy + dz0 * f.uz;
      if (h < 0) continue;
      const u = dx0 * f.fx + dy0 * f.fy + dz0 * f.fz;
      const v = dx0 * leaf.rx + dy0 * leaf.ry + dz0 * leaf.rz;
      const uc = clamp(u, 0, leaf.length);
      const maxW = leafHalfWidthAt(leaf, uc);
      if (!allowEdgeClamp && (u < 0 || u > leaf.length || Math.abs(v) > maxW)) continue;
      const vc = clamp(v, -maxW, maxW);
      const qx = f.fx * uc + leaf.rx * vc;
      const qy = f.fy * uc + leaf.ry * vc;
      const qz = f.fz * uc + leaf.rz * vc;
      const d = Math.hypot(dx0 - qx, dy0 - qy, dz0 - qz);
      if (d > best) continue;
      best = d;
      out.gap = d;
      out.x = x - dx0 + qx;
      out.y = leaf.stemY + qy;
      out.z = z - dz0 + qz;
      out.nx = f.ux;
      out.ny = f.uy;
      out.nz = f.uz;
      out.leaf = leaf;
      out.leafU = uc;
      out.leafV = vc;
    }
    return out;
  }

  /** First top-surface intersection of ray with any live deformed leaf within [0, far]. */
  cast(ray: THREE.Ray, far: number, out: LeafCastHit): LeafCastHit {
    out.t = Infinity;
    out.leaf = null;
    const o = ray.origin, d = ray.direction;
    const list = this.near(o.x, o.z);
    if (list.length === 0) return out;
    const rayLen = d.length() * far;
    let bestT = far;
    for (const leaf of list) {
      const dx0 = wrapCoord(o.x - leaf.stemX);
      const dy0 = o.y - leaf.stemY;
      const dz0 = wrapCoord(o.z - leaf.stemZ);
      const maxDist = leaf.length + leaf.halfWidth + rayLen;
      if (dx0 * dx0 + dy0 * dy0 + dz0 * dz0 > maxDist * maxDist) continue;
      const f = leafFrame(leaf, _frame);
      const denom = d.x * f.ux + d.y * f.uy + d.z * f.uz;
      if (denom >= -1e-9) continue;
      const h0 = dx0 * f.ux + dy0 * f.uy + dz0 * f.uz;
      const t = -h0 / denom;
      if (t < 0 || t > bestT) continue;
      const rx = dx0 + d.x * t, ry = dy0 + d.y * t, rz = dz0 + d.z * t;
      const u = rx * f.fx + ry * f.fy + rz * f.fz;
      if (u < 0 || u > leaf.length) continue;
      const v = rx * leaf.rx + ry * leaf.ry + rz * leaf.rz;
      if (Math.abs(v) > leafHalfWidthAt(leaf, u)) continue;
      bestT = t;
      out.t = t;
      out.x = o.x + d.x * t;
      out.y = o.y + d.y * t;
      out.z = o.z + d.z * t;
      out.nx = f.ux;
      out.ny = f.uy;
      out.nz = f.uz;
      out.leaf = leaf;
      out.leafU = u;
      out.leafV = v;
    }
    return out;
  }
}

/**
 * Unit leaf blade geometry matching leafWidthProfile exactly (x in [0, 1], y = 0, z in [-w(x), +w(x)]).
 * Ten triangles per leaf blade, double-sided for canopy rendering.
 */
export function leafBladeGeometry(): THREE.BufferGeometry {
  const segs = 5;
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const w = leafWidthProfile(t);
    positions.push(t, 0, -w, t, 0, w);
    normals.push(0, 1, 0, 0, 1, 0);
    uvs.push(t, 0, t, 1);
  }
  for (let i = 0; i < segs; i++) {
    const a = i * 2, b = a + 1, c = a + 2, d = a + 3;
    indices.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(indices);
  g.computeBoundingSphere();
  return g;
}

let paintedLeafCanvas: HTMLCanvasElement | null = null;

/** Procedural leafy canopy blade texture with central midrib, lateral veins, and natural green shading. */
function leafCanvas(): HTMLCanvasElement {
  if (paintedLeafCanvas !== null) return paintedLeafCanvas;
  const size = 256, { canvas, g } = paint(size, size);
  const grad = g.createLinearGradient(0, 0, size, 0);
  grad.addColorStop(0, "#2f5722");
  grad.addColorStop(0.5, "#3f702c");
  grad.addColorStop(1, "#558734");
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  // central midrib
  g.strokeStyle = "rgba(130, 175, 82, 0.72)";
  g.lineWidth = 4;
  g.beginPath();
  g.moveTo(0, size / 2);
  g.lineTo(size, size / 2);
  g.stroke();
  // lateral veins
  g.lineWidth = 2;
  g.strokeStyle = "rgba(116, 162, 74, 0.45)";
  for (let i = 1; i <= 7; i++) {
    const x0 = (i / 8) * size;
    g.beginPath(); g.moveTo(x0, size / 2); g.lineTo(x0 + 36, 16); g.stroke();
    g.beginPath(); g.moveTo(x0, size / 2); g.lineTo(x0 + 36, size - 16); g.stroke();
  }
  paintedLeafCanvas = canvas;
  return canvas;
}

/** Shared double-sided PBR leaf material for tree crowns. */
export function leafMaterial(anisotropy: number): THREE.MeshStandardMaterial {
  const tex = canvasTexture(leafCanvas(), true, anisotropy);
  return new THREE.MeshStandardMaterial({
    map: tex,
    roughness: 0.78,
    metalness: 0.02,
    side: THREE.DoubleSide,
  });
}

/**
 * Build one InstancedMesh holding every canopy leaf of a single tree instance, with per-leaf
 * natural green color variation and live instance matrices written from writeLeafMatrix.
 */
export function buildTreeLeafMesh(tree: PlacedTree, leaves: readonly TreeLeaf[], geo: THREE.BufferGeometry, mat: THREE.MeshStandardMaterial): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(geo, mat, leaves.length);
  mesh.name = `tree:${tree.i},${tree.j}:leaves`;
  mesh.userData["component"] = "leaves";
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  const m = new THREE.Matrix4();
  const c = new THREE.Color();
  const rng = seededRandom(fnv1a32(`leafcol:${tree.i}:${tree.j}`));
  for (const leaf of leaves) {
    writeLeafMatrix(leaf, m);
    mesh.setMatrixAt(leaf.slot, m);
    c.setHSL(0.24 + (rng() - 0.5) * 0.05, 0.35 + rng() * 0.16, 0.36 + rng() * 0.18, THREE.SRGBColorSpace);
    mesh.setColorAt(leaf.slot, c);
  }
  mesh.instanceMatrix.needsUpdate = true;
  mesh.computeBoundingSphere();
  return mesh;
}
