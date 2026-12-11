/**
 * Where the world's trees stand, and every contact query about them in world coordinates.
 *
 * Trees are wider than chunks, so they are placed at world level: one in every cell of a TREE_CELL
 * grid, jittered from the cell's middle, the two scanned trunks alternating by cell (the operator's
 * "mized"), each at a scale and turn drawn from the world's seed and its cell. The world wraps
 * (terrain.ts), and so does every query here: a point is reduced into each tree's frame by the
 * shortest way round the world, so the answer at x and at x + WORLD_SIZE is the same and a tree across
 * the wrap edge is the one tree, never two, whatever chunks or meshes happen to exist. The drawn
 * meshes (tree-field.ts) are cut from the same shapes.
 */
import islandTree01 from "./assets/trees/island_tree_01.trunk.bin?inline";
import islandTree02 from "./assets/trees/island_tree_02.trunk.bin?inline";
import islandTree03 from "./assets/trees/island_tree_03.trunk.bin?inline";
import quiverTree01 from "./assets/trees/quiver_tree_01.trunk.bin?inline";
import { BODY_BACK, BODY_FRONT, startGap, type StartPose } from "./start.js";
import { closeCut, dataUrlBytes, decodeTrunk, standInSoil } from "./tree-scan.js";
import { barkColumnReach, barkNearest, barkSegmentClear, deepInWood, newBarkHit, type BarkHit } from "./bark-nearest.js";
import { SEAM_GAP, type FieldAtFoot } from "./bark-seam.js";
import {
  HASH_CELL, START_CLEAR, WOOD_REACH, barkTop, buildScan, mayHoldWood, nearestWall, newWallHit, planFromScan, standOff, standTree, type ScanModel, type TreeShape, type WallHit,
} from "./tree-shape.js";
import { WORLD_SIZE, terrainHeight, wrapCoord } from "./terrain.js";
import { held } from "./util.js";
import { fnv1a32 } from "./world/hash.js";
import { seededRandom } from "./world/random.js";

/** The side of a cell of the trees' grove grid: sixteen 3-tree groves (48 trees) across the world, leaving wide open clearings between groves. */
export const TREE_CELL = 500;
const PER_SIDE = WORLD_SIZE / TREE_CELL;
/** How many trees stand in each grove cell (one primary plus two companion species flanking it). */
export const GROVE_TREES = 3;
/** Distance range (units) from a grove's primary trunk to each companion tree in the grove. */
export const GROVE_RADIUS = { lo: 82, hi: 112 } as const;
/** How far a grove's primary tree may stand from its cell's middle, along each axis. */
export const TREE_JITTER = 55;
/**
 * The scale over each scan's own size, drawn per tree: smaller varied young trees and saplings
 * (board task 795f4884) while keeping WOOD_REACH * k > 5.0 (past feeler reach) and GRID_MARGIN * k > START_CLEAR.
 * The scans are real trees in their own metres, so 1 is each scan's own size.
 */
export const SCALE = { lo: 0.38, hi: 0.48 } as const;
/** The cell round the start, whose middle is the origin. */
export const START_CELL = PER_SIDE / 2;
/**
 * Each cell's place along an axis counted from the start's: its middle is that many TREE_CELLs from
 * the origin, and its index (a tree's identity and its draws' seed) is START_CELL more.
 */
const FROM_START = Array.from({ length: PER_SIDE }, (_, c) => c - START_CELL);
/**
 * Side of a cell of the two coarse grids that say which trees may answer at a point, the world's wrap
 * included. For the ground (its rise and walls) a tree is listed in every cell the bounding square of
 * its contact grid's reach overlaps, and in no other. For the wood (its bark, read from the triangle
 * hash) it is listed in every cell overlapping the square WOOD_SPAN round any of its columns of hash
 * cubes, and in no other: a bark query reads the cubes within HASH_CELL of its point along each axis,
 * so it reaches a column only from within 1.5 HASH_CELL of the column's middle along both, which,
 * turned and scaled to the tree, lies within WOOD_SPAN HASH_CELLs of it along either world axis.
 */
export const REACH_CELL = 50;
/** A column's reach for the wood's grid, in scaled scan metres: WOOD_REACH + 0.5 HASH_CELL along both scan axes, turned. */
export const WOOD_SPAN = (WOOD_REACH + 0.5 * HASH_CELL) * Math.SQRT2;
const REACH_N = WORLD_SIZE / REACH_CELL;
/**
 * How much farther than the bark point found last a search reaches (units). That point went from the
 * world into a tree's scan and back, and the distance to it is worked again in the world, so it can
 * come out a rounding short of the distance the scan measures to that very triangle. Each of those
 * dozen steps rounds by under 2.3e-13 at the 2000 units of the world's coordinates, so 1e-9 holds them
 * all, and is 7.5e-12 m at the centipede's scale.
 */
export const LAST_BARK_SLACK = 1e-9;
const NO_TREES: readonly PlacedTree[] = [];

/**
 * Each scan's soil line, metres above its cut: where the ground baked into its foot gives way to bark.
 */
export const SOIL_LINE = {
  island_tree_01: 0.05,
  island_tree_02: 0.06,
  island_tree_03: 0.03,
  quiver_tree_01: 0.05,
} as const;
/**
 * How far under its soil line a scan's bark is kept, in metres: >= 0.68 units at the smaller sapling
 * scale so every trunk's cut floor lies below the lowest drawn terrain everywhere in the world.
 */
export const BURIED = 0.02;

/**
 * Each scan's contact data, stood in the soil to its soil line with its cut closed BURIED under its
 * lowest bark (closeCut), built once when the module loads. Ordered so the start grove pairs three
 * distinct species (island_tree_01, quiver_tree_01, island_tree_03) and neighboring groves mix all four.
 */
export const SCANS: readonly ScanModel[] = [
  buildScan("island_tree_01", closeCut(standInSoil(decodeTrunk(dataUrlBytes(islandTree01)), SOIL_LINE.island_tree_01, BURIED), BURIED)),
  buildScan("quiver_tree_01", closeCut(standInSoil(decodeTrunk(dataUrlBytes(quiverTree01)), SOIL_LINE.quiver_tree_01, BURIED), BURIED)),
  buildScan("island_tree_03", closeCut(standInSoil(decodeTrunk(dataUrlBytes(islandTree03)), SOIL_LINE.island_tree_03, BURIED), BURIED)),
  buildScan("island_tree_02", closeCut(standInSoil(decodeTrunk(dataUrlBytes(islandTree02)), SOIL_LINE.island_tree_02, BURIED), BURIED)),
];

/** A tree in the world: its cell (its identity), where its foot stands, the soil's height there, and its shape. */
export interface PlacedTree {
  readonly i: number;
  readonly j: number;
  /** Its foot, in the world's own coordinates, [-WORLD_HALF, WORLD_HALF). */
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly shape: TreeShape;
}

/** A point reduced into a tree's frame. */
interface Local { x: number; z: number }
/** One cached 1-Lipschitz all-bark signed distance ball (exact=false means lower bound only: woodGap >= gap). */
interface SignedBall { x: number; y: number; z: number; gap: number; exact: boolean }
const SIGNED_BALLS = 32;
/** Minimum |gap| to retain in the rotating ring (slot 0 always keeps the most recent hit). */
const SIGNED_RING_MIN = 0.015;

/**
 * The world's trees for a seed and a start. Each cell holds one, its scan alternating by cell and its
 * scale, turn and place drawn from the seed and the cell. The tree of the start's cell stands straight
 * ahead of the start, as near as keeps every cell of its bark START_CLEAR from the starting body
 * (standOff), so its trunk is in view from the first frame; every other tree keeps its whole footprint
 * that clear.
 *
 * Args:
 *   seed (number): the world.
 *   start (StartPose): where the centipede starts.
 *
 * Returns:
 *   PlacedTree[]: the trees, ordered by cell.
 *
 * Raises:
 *   Error: TREE_START_BLOCKED when some other tree's footprint comes within START_CLEAR of the start.
 */
export function placeTrees(seed: number, start: StartPose): PlacedTree[] {
  const trees: PlacedTree[] = [], gap = startGap(start);
  for (const dj of FROM_START) for (const di of FROM_START) {
    const ci = di + START_CELL, cj = dj + START_CELL;
    let cx = 0, cz = 0;
    for (let slot = 0; slot < GROVE_TREES; slot++) {
      const i = ci + slot * PER_SIDE, j = cj;
      const rng = seededRandom(fnv1a32(`tree:${i}:${j}`) ^ seed), which = (ci + cj + slot) % SCANS.length;
      const shape = standTree(held(SCANS[which], which, SCANS.length), SCALE.lo + rng() * (SCALE.hi - SCALE.lo), rng() * 2 * Math.PI);
      const startGrove = di === 0 && dj === 0, own = startGrove && slot === 0;
      let x: number, z: number;
      if (slot === 0) {
        const ahead = own ? BODY_FRONT + standOff(shape, start.heading, START_CLEAR) : NaN;
        cx = wrapCoord(own ? start.x + Math.sin(start.heading) * ahead : di * TREE_CELL + (rng() * 2 - 1) * TREE_JITTER);
        cz = wrapCoord(own ? start.z + Math.cos(start.heading) * ahead : dj * TREE_CELL + (rng() * 2 - 1) * TREE_JITTER);
        x = cx; z = cz;
      } else {
        const r = GROVE_RADIUS.lo + rng() * (GROVE_RADIUS.hi - GROVE_RADIUS.lo);
        const angle = startGrove
          ? start.heading + (slot === 1 ? 0.95 : -0.95) + (rng() - 0.5) * 0.2
          : ((ci * 7 + cj * 13) % 12) * (Math.PI / 6) + slot * 2.094 + (rng() - 0.5) * 0.4;
        x = wrapCoord(cx + Math.sin(angle) * r);
        z = wrapCoord(cz + Math.cos(angle) * r);
      }
      if (!own && blocksStart(gap(x, z), shape.footprint)) {
        throw new Error(`TREE_START_BLOCKED: tree ${i},${j} stands ${gap(x, z).toFixed(1)} from the start, its footprint ${shape.footprint.toFixed(1)}`);
      }
      trees.push({ i, j, x, y: terrainHeight(x, z), z, shape });
    }
  }
  return trees;
}

/**
 * Whether a tree whose foot stands `foot` from the starting body, its bark reaching `footprint` from
 * its foot, may come within START_CLEAR of the body: when its foot is nearer than the two together.
 */
export function blocksStart(foot: number, footprint: number): boolean {
  return foot < START_CLEAR + footprint;
}

export class TreeLayout {
  readonly trees: readonly PlacedTree[];
  /** For each coarse cell of the world, the trees whose ground, and whose wood, may answer in it. */
  private readonly ground: PlacedTree[][];
  private readonly wood: PlacedTree[][];
  /** Nearby body points share a coarse cell; only its pure wrapped index is reused. */
  private readonly lastCell = { i: NaN, j: NaN, index: NaN };
  /** toLocal's answer, written by each call. */
  private readonly local: Local = { x: NaN, z: NaN };
  /** One tree's nearest bark, and the nearest of all for woodGap. */
  private readonly one = newBarkHit();
  private readonly bark = newBarkHit();
  /**
   * The bark point woodNearest found last, in its query's coordinates (Infinity before any is found),
   * of all the bark and of what stands over a field: any bark point bounds the next search of all the
   * bark, and any exposed one the next search of what is exposed. A body's points are asked in turn,
   * each beside the last.
   */
  private readonly lastBark = { x: Infinity, y: Infinity, z: Infinity };
  private readonly lastExposed = { x: Infinity, y: Infinity, z: Infinity };
  /**
   * Recent finite all-bark signed distances (slot 0 always the latest hit; slots 1..31 a rotating
   * ring of balls wider than SIGNED_RING_MIN): distance to a solid is 1-Lipschitz, so nearby queries
   * across legs, feelers and substeps stay certified without another search.
   */
  private readonly signedBalls: SignedBall[] = [];
  private signedNext = 1;
  /**
   * The farthest woodNearest answers for, in units: each tree's triangle hash is searched no farther
   * than WOOD_REACH of its scan from the point (TreeShape's barkNearest), so a search that finds no
   * bark within this has found that none is so near. Infinity where there are no trees.
   */
  readonly woodReach: number;

  /**
   * Args:
   *   trees (readonly PlacedTree[]): the trees standing in the world (placeTrees for the game's).
   */
  constructor(trees: readonly PlacedTree[]) {
    this.trees = trees;
    this.woodReach = Math.min(Infinity, ...trees.map(t => WOOD_REACH * t.shape.k));
    this.ground = Array.from({ length: REACH_N * REACH_N }, () => []);
    this.wood = Array.from({ length: REACH_N * REACH_N }, () => []);
    const plan = { x: NaN, z: NaN };
    for (const t of this.trees) {
      this.list(this.ground, t, t.x, t.z, t.shape.ground);
      const c = t.shape.scan.columns, r = WOOD_SPAN * t.shape.k;
      for (let q = 0; q < c.length; q += 2) {
        const v = q + 1;
        planFromScan(t.shape, held(c[q], q, c.length), held(c[v], v, c.length), plan);
        this.list(this.wood, t, t.x + plan.x, t.z + plan.z, r);
      }
    }
  }

  /** List tree t in every cell of grid that the square of half-side r round (x, z) overlaps. */
  private list(grid: PlacedTree[][], t: PlacedTree, x: number, z: number, r: number): void {
    for (let cj = Math.floor((z - r) / REACH_CELL); cj <= Math.floor((z + r) / REACH_CELL); cj++) {
      for (let ci = Math.floor((x - r) / REACH_CELL); ci <= Math.floor((x + r) / REACH_CELL); ci++) {
        const r = this.reachIndex(ci, cj), cell = held(grid[r], r, grid.length);
        if (!cell.includes(t)) cell.push(t);
      }
    }
  }

  private reachIndex(ci: number, cj: number): number {
    if (ci === this.lastCell.i && cj === this.lastCell.j) return this.lastCell.index;
    const w = (c: number): number => ((c % REACH_N) + REACH_N) % REACH_N;
    this.lastCell.i = ci;
    this.lastCell.j = cj;
    this.lastCell.index = w(cj) * REACH_N + w(ci);
    return this.lastCell.index;
  }

  /**
   * The trees whose contact grid may reach (x, z), any way round the world: all whose rise or walls
   * can be there. A point that is not a number is near no tree: it is nowhere, and the walk's own
   * checks count it as not finite.
   */
  nearGround(x: number, z: number): readonly PlacedTree[] {
    return this.near(this.ground, x, z);
  }

  /** The trees whose bark a query at (x, z) may find, any way round the world; none for a point that is not a number. */
  nearWood(x: number, z: number): readonly PlacedTree[] {
    return this.near(this.wood, x, z);
  }

  private near(grid: readonly PlacedTree[][], x: number, z: number): readonly PlacedTree[] {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return NO_TREES;
    const r = this.reachIndex(Math.floor(x / REACH_CELL), Math.floor(z / REACH_CELL));
    return held(grid[r], r, grid.length);
  }

  /** (x, z) in tree t's frame, the shortest way round the world. */
  toLocal(t: PlacedTree, x: number, z: number): Local {
    this.local.x = wrapCoord(x - t.x);
    this.local.z = wrapCoord(z - t.z);
    return this.local;
  }

  /**
   * The bark's rise above the soil at (x, z): what a foot stands on, and what the body rides on (its
   * belly, 0.17 units, is under one cell of the bark's grid, so it rides the same top).
   */
  rise(x: number, z: number): number {
    let rise = 0;
    for (const t of this.nearGround(x, z)) {
      const p = this.toLocal(t, x, z);
      rise = Math.max(rise, t.y + barkTop(t.shape, p.x, p.z) - terrainHeight(x, z));
    }
    return rise;
  }

  /**
   * A 1-Lipschitz lower bound on woodGap(x, y, z) from recent all-bark searches, or NaN before any
   * bark is found. Stop once a ball certifies `enough`, when only a clearance threshold is needed.
   */
  woodSignedLower(x: number, y: number, z: number, enough = Infinity): number {
    if (this.signedBalls.length === 0) return NaN;
    let best = -Infinity;
    for (const b of this.signedBalls) {
      const cap = b.gap - LAST_BARK_SLACK;
      if (cap <= best) continue;
      const dx = x - b.x, dy = y - b.y, dz = z - b.z;
      const low = cap - Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (low > best) best = low;
      if (best >= enough) return best;
    }
    return best;
  }

  /**
   * Whether the entire closed capsule of radius `gap` around segment [a, b] lies strictly outside
   * every tree's wood: checks every tree's triangles overlapping the segment's AABB in one pass, then
   * confirms the midpoint is outside wood.
   */
  woodSegmentClear(ax: number, ay: number, az: number, bx: number, by: number, bz: number, gap: number): boolean {
    const mx = 0.5 * (ax + bx), my = 0.5 * (ay + by), mz = 0.5 * (az + bz);
    const dx = bx - ax, dy = by - ay, dz = bz - az, half = 0.5 * Math.sqrt(dx * dx + dy * dy + dz * dz);
    const reach = gap + half;
    if ((reach <= this.woodReach && !this.mayHoldWood(mx, my, mz, reach)) || this.woodSignedLower(mx, my, mz, reach) >= reach) return true;
    const plan = Math.hypot(dx, dz), steps = Math.max(1, Math.ceil(plan / this.woodReach));
    for (let s = 0; s < steps; s++) {
      const t0 = s / steps, t1 = (s + 1) / steps;
      const x0 = ax + dx * t0, y0 = ay + dy * t0, z0 = az + dz * t0;
      const x1 = ax + dx * t1, y1 = ay + dy * t1, z1 = az + dz * t1;
      const cx = 0.5 * (x0 + x1), cz = 0.5 * (z0 + z1);
      for (const t of this.nearWood(cx, cz)) {
        const p = this.toLocal(t, cx, cz), fx = cx - p.x, fz = cz - p.z;
        if (!barkSegmentClear(t.shape, x0 - fx, y0 - t.y, z0 - fz, x1 - fx, y1 - t.y, z1 - fz, gap)) return false;
      }
    }
    return !this.insideWood(mx, my, mz, 0);
  }

  /**
   * Whether any near tree's wood could lie within |whisker| units of (x, y, z) (TreeShape's
   * mayHoldWood): false certifies the entire ball of radius |whisker| outside wood without a search.
   */
  mayHoldWood(x: number, y: number, z: number, whisker: number): boolean {
    for (const t of this.nearWood(x, z)) {
      const p = this.toLocal(t, x, z);
      if (mayHoldWood(t.shape, p.x, y - t.y, p.z, whisker)) return true;
    }
    return false;
  }

  /**
   * Whether (x, y, z) is inside a trunk's wood (woodGap: by its nearest bark within HASH_CELL, 6 to 7.3
   * units at the trees' scale, and deeper in by its column's crossings, deepInWood). Within whisker
   * outside the bark counts as inside too, and a negative whisker asks for that much wood round the
   * point. A point no near tree's wood comes within |whisker| of (mayHoldWood: most of a body's
   * points, on the soil beside a trunk) is answered with no search.
   */
  insideWood(x: number, y: number, z: number, whisker: number): boolean {
    if (!this.mayHoldWood(x, y, z, whisker)) return false;
    for (const b of this.signedBalls) {
      const dx = x - b.x, dy = y - b.y, dz = z - b.z, d2 = dx * dx + dy * dy + dz * dz;
      const outM = b.gap - whisker - LAST_BARK_SLACK;
      if (outM >= 0 && d2 <= outM * outM) return false;
      if (b.exact) {
        const inM = whisker - b.gap - LAST_BARK_SLACK;
        if (inM > 0 && d2 < inM * inM) return true;
      }
    }
    return this.woodGapWithin(x, y, z, Math.abs(whisker)) < whisker;
  }

  /**
   * Refuse a starting pose whose body line (BODY_FRONT ahead of the head to BODY_BACK behind it)
   * enters or comes within `minClear` of any placed tree's bark.
   *
   * Args:
   *   start (StartPose): the proposed starting pose.
   *   minClear (number): minimum horizontal clearance outside every tree's bark (units).
   *
   * Returns:
   *   number: the nearest bark clearance among trees within broad-phase range, or Infinity if all trees are farther.
   *
   * Raises:
   *   Error: START_IN_TREE naming the start and the tree when any point along the body line is closer than minClear.
   */
  assertStartClear(start: StartPose, minClear: number): number {
    const fx = Math.sin(start.heading), fz = Math.cos(start.heading);
    const gap = startGap(start);
    const hit = newWallHit();
    let best = Infinity;
    for (const t of this.trees) {
      if (gap(t.x, t.z) >= t.shape.footprint + minClear) continue;
      let closest = Infinity;
      for (let s = -BODY_FRONT; s <= BODY_BACK; s += 0.5) {
        const p = this.toLocal(t, start.x - fx * s, start.z - fz * s);
        hit.dist = Infinity;
        nearestWall(t.shape, p.x, p.z, false, hit);
        if (hit.dist < closest) closest = hit.dist;
      }
      if (closest < minClear) {
        throw new Error(
          `START_IN_TREE: start (${start.x.toFixed(1)}, ${start.z.toFixed(1)}, heading ${start.heading.toFixed(3)}) comes within ${closest.toFixed(2)} of tree ${t.i},${t.j} (need ${minClear.toFixed(2)})`,
        );
      }
      best = Math.min(best, closest);
    }
    return best;
  }

  /**
   * The nearest wall to (x, z) in world coordinates: bark too tall or steep to stand on (steep) or
   * any bark at all (not steep).
   *
   * Args:
   *   x (number): world x.
   *   z (number): world z.
   *   steep (boolean): walls only, or every tree's whole footprint.
   *   hit (WallHit): written; dist stays Infinity when no tree's contact reaches the point.
   *
   * Returns:
   *   WallHit: hit.
   */
  wall(x: number, z: number, steep: boolean, hit: WallHit): WallHit {
    hit.dist = Infinity;
    for (const t of this.nearGround(x, z)) {
      const p = this.toLocal(t, x, z), before = hit.dist;
      nearestWall(t.shape, p.x, p.z, steep, hit);
      // the wall point back in the query's own coordinates (the same twin of the tree as the point)
      if (hit.dist < before) { hit.x += x - p.x; hit.z += z - p.z; }
    }
    return hit;
  }

  /** Record a 1-Lipschitz signed-distance ball (slot 0 always the latest; slots 1..31 wide balls). */
  private recordSigned(x: number, y: number, z: number, gap: number, exact: boolean): void {
    const balls = this.signedBalls;
    if (balls.length === 0) {
      balls.push({ x, y, z, gap, exact });
    } else {
      const latest = held(balls[0], 0, balls.length);
      latest.x = x; latest.y = y; latest.z = z; latest.gap = gap; latest.exact = exact;
    }
    if (Math.abs(gap) > SIGNED_RING_MIN) {
      if (balls.length < SIGNED_BALLS) {
        balls.push({ x, y, z, gap, exact });
      } else {
        const slot = held(balls[this.signedNext], this.signedNext, balls.length);
        slot.x = x; slot.y = y; slot.z = z; slot.gap = gap; slot.exact = exact;
        this.signedNext = this.signedNext + 1 < SIGNED_BALLS ? this.signedNext + 1 : 1;
      }
    }
  }

  /**
   * How far (x, y, z) is outside the bark within `reach` (expanded per near tree to barkColumnReach
   * so deepInWood stays exact), negative inside the wood; -Infinity deep in a tree's wood and Infinity
   * outside them all.
   */
  woodGapWithin(x: number, y: number, z: number, reach: number): number {
    let need = reach;
    const near = this.nearWood(x, z);
    for (const t of near) {
      const p = this.toLocal(t, x, z);
      const col = barkColumnReach(t.shape, p.x, p.z);
      if (col > need) need = col;
    }
    const gap = this.woodNearest(x, y, z, need, null, this.bark).gap;
    if (gap !== Infinity) return gap;
    for (const t of near) {
      const p = this.toLocal(t, x, z);
      if (deepInWood(t.shape, p.x, y - t.y, p.z)) return -Infinity;
    }
    // Outside all wood with no bark within min(need, woodReach): valid 1-Lipschitz lower bound.
    const cert = Math.min(need, this.woodReach);
    if (cert > SIGNED_RING_MIN && Number.isFinite(cert)) this.recordSigned(x, y, z, cert, false);
    return Infinity;
  }

  /**
   * How far (x, y, z) is outside the bark, negative inside the wood. Where no near tree's bark is within
   * WOOD_REACH of it (woodNearest at its full reach), -Infinity deep in a tree's wood (deepInWood) and
   * Infinity outside them all.
   */
  woodGap(x: number, y: number, z: number): number {
    return this.woodGapWithin(x, y, z, Infinity);
  }

  /**
   * The nearest bark to (x, y, z) in world coordinates, of whichever tree's is nearest (of trees
   * exactly as near, the first in the layout's order), at the point's own twin of that tree
   * (TreeShape's barkNearest, within reach). The nearest bark is no farther than the bark point found
   * last, so no tree's search reaches past that (and LAST_BARK_SLACK): the answer is the same, and a point beside the last
   * one asked reads a few hash cubes, not 27. A point across the world's wrap from it, or a search
   * before any bark is found, is bounded only by its reach. hit.cubes, hit.read and hit.measured sum the trees' work.
   * Under a field, the bark it buries is none (barkNearest), and the bound is the exposed point found last.
   *
   * Args:
   *   x, y, z (number): the world point.
   *   reach (number): how near the bark must be (units).
   *   field (FieldAtFoot<P> | null): the world's field whose buried bark is no answer, read from each
   *     tree's foot in turn; null for all the bark.
   *   hit (BarkHit): written; its gap stays Infinity where no tree's bark is within reach.
   *
   * Returns:
   *   BarkHit: hit.
   */
  woodNearest<P>(x: number, y: number, z: number, reach: number, field: FieldAtFoot<P> | null, hit: BarkHit): BarkHit {
    hit.gap = Infinity;
    hit.tri = -1;
    hit.tree = null;
    hit.cubes = 0;
    hit.read = 0;
    hit.measured = 0;
    const last = field === null ? this.lastBark : this.lastExposed;
    const slack = field === null ? LAST_BARK_SLACK : SEAM_GAP * 2;
    const within = Math.min(reach, Math.hypot(x - last.x, y - last.y, z - last.z) + slack);
    for (const t of this.nearWood(x, z)) {
      const p = this.toLocal(t, x, z), under = field === null ? null : field.foot(x - p.x, t.y, z - p.z);
      const one = barkNearest(t.shape, p.x, y - t.y, p.z, within, under, this.one);
      hit.cubes += one.cubes;
      hit.read += one.read;
      hit.measured += one.measured;
      if (Math.abs(one.gap) >= Math.abs(hit.gap)) continue;
      hit.gap = one.gap;
      hit.x = x - p.x + one.x; hit.y = t.y + one.y; hit.z = z - p.z + one.z;
      hit.nx = one.nx; hit.ny = one.ny; hit.nz = one.nz;
      hit.tri = one.tri; hit.fx = one.fx; hit.fy = one.fy; hit.fz = one.fz; hit.tree = t;
      last.x = hit.x; last.y = hit.y; last.z = hit.z;
    }
    if (field === null && hit.gap !== Infinity) this.recordSigned(x, y, z, hit.gap, true);
    return hit;
  }
}
