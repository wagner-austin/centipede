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
import { BODY_FRONT, startGap, type StartPose } from "./start.js";
import { closeCut, dataUrlBytes, decodeTrunk, standInSoil } from "./tree-scan.js";
import { barkNearest, deepInWood, newBarkHit, type BarkHit } from "./bark-nearest.js";
import type { FieldAtFoot } from "./bark-seam.js";
import {
  HASH_CELL, START_CLEAR, barkTop, buildScan, mayHoldWood, nearestWall, planFromScan, standOff, standTree, type ScanModel, type TreeShape, type WallHit,
} from "./tree-shape.js";
import { WORLD_SIZE, terrainHeight, wrapCoord } from "./terrain.js";
import { held } from "./util.js";
import { fnv1a32 } from "./world/hash.js";
import { seededRandom } from "./world/random.js";

/** The side of a cell of the trees' grid: sixteen trees in the world, each sapling footprint far inside its cell. */
export const TREE_CELL = 500;
const PER_SIDE = WORLD_SIZE / TREE_CELL;
/** How far a tree may stand from its cell's middle, along each axis. */
export const TREE_JITTER = 70;
/**
 * The scale over each scan's own size, drawn per tree: a young tree / sapling, its trunk 25 to 40
 * units (19 to 30 cm) across, as the operator chose on 2026-12-05 (docs/plans/trees.md, revision 5).
 * The scans are real trees in their own metres, so 1 is each scan's own size.
 */
export const SCALE = { lo: 0.45, hi: 0.55 } as const;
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
/** A column's reach for the wood's grid, in scaled HASH_CELLs: 1.5 along both scan axes, turned. */
export const WOOD_SPAN = 1.5 * Math.SQRT2;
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
 * Each scan's soil line, metres above its cut: where the ground the photographs baked into its foot
 * gives way to bark. Read off the scans' own diffuse maps (docs/plans/trees.md, revision 4): the mean
 * luminance of the vertices' texels, by 1 cm band, stays 115 to 120 through the bottom 3 cm of
 * island_tree_01 and 100 to 106 through the bottom 5 cm of island_tree_02, each falling to within 6
 * of its trunk's mean (83 and 80) by 5 and 6 cm.
 */
export const SOIL_LINE = { island_tree_01: 0.05, island_tree_02: 0.06 } as const;
/**
 * How far under its soil line a scan's bark is kept, in metres: 0.60 to 0.73 units at the trees'
 * sapling scale (and the closed cut floor twice that), against the soil's rise and fall of at most
 * 0.42 units under any of the world's sixteen trunks, so no gap opens between bark and soil.
 */
export const BURIED = 0.01;

/**
 * Each scan's contact data, stood in the soil to its soil line with its cut closed BURIED under its
 * lowest bark (closeCut), built once when the module loads.
 */
export const SCANS: readonly ScanModel[] = [
  buildScan("island_tree_01", closeCut(standInSoil(decodeTrunk(dataUrlBytes(islandTree01)), SOIL_LINE.island_tree_01, BURIED), BURIED)),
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
    const i = di + START_CELL, j = dj + START_CELL, rng = seededRandom(fnv1a32(`tree:${i}:${j}`) ^ seed), which = (i + j) % 2;
    const shape = standTree(held(SCANS[which], which, SCANS.length), SCALE.lo + rng() * (SCALE.hi - SCALE.lo), rng() * 2 * Math.PI);
    // the start tree stands off from the body's front, which the line behind it covers; no other is
    // placed by it
    const own = di === 0 && dj === 0, ahead = own ? BODY_FRONT + standOff(shape, start.heading, START_CLEAR) : NaN;
    const x = wrapCoord(own ? start.x + Math.sin(start.heading) * ahead : di * TREE_CELL + (rng() * 2 - 1) * TREE_JITTER);
    const z = wrapCoord(own ? start.z + Math.cos(start.heading) * ahead : dj * TREE_CELL + (rng() * 2 - 1) * TREE_JITTER);
    if (!own && blocksStart(gap(x, z), shape.footprint)) {
      throw new Error(`TREE_START_BLOCKED: tree ${i},${j} stands ${gap(x, z).toFixed(1)} from the start, its footprint ${shape.footprint.toFixed(1)}`);
    }
    trees.push({ i, j, x, y: terrainHeight(x, z), z, shape });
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
   * The last finite all-bark signed distance and where it was read: distance to a solid is
   * 1-Lipschitz, so nearby queries within |gap| stay on its side without another triangle search.
   */
  private readonly lastSigned = { x: 0, y: 0, z: 0, gap: NaN };
  /**
   * The farthest woodNearest answers for, in units: each tree's triangle hash is searched no farther
   * than HASH_CELL of its scan from the point (TreeShape's barkNearest), so a search that finds no
   * bark within this has found that none is so near. Infinity where there are no trees.
   */
  readonly woodReach: number;

  /**
   * Args:
   *   trees (readonly PlacedTree[]): the trees standing in the world (placeTrees for the game's).
   */
  constructor(trees: readonly PlacedTree[]) {
    this.trees = trees;
    this.woodReach = Math.min(Infinity, ...trees.map(t => HASH_CELL * t.shape.k));
    this.ground = Array.from({ length: REACH_N * REACH_N }, () => []);
    this.wood = Array.from({ length: REACH_N * REACH_N }, () => []);
    const plan = { x: NaN, z: NaN };
    for (const t of this.trees) {
      this.list(this.ground, t, t.x, t.z, t.shape.ground);
      const c = t.shape.scan.columns, r = WOOD_SPAN * HASH_CELL * t.shape.k;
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
   * A 1-Lipschitz lower bound on woodGap(x, y, z) from the last all-bark search, or NaN before any
   * bark is found.
   */
  woodSignedLower(x: number, y: number, z: number): number {
    const ls = this.lastSigned;
    return ls.gap - Math.hypot(x - ls.x, y - ls.y, z - ls.z) - LAST_BARK_SLACK;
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
    return this.mayHoldWood(x, y, z, whisker) && this.woodGap(x, y, z) < whisker;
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

  /**
   * How far (x, y, z) is outside the bark, negative inside the wood. Where no near tree's bark is within
   * HASH_CELL of it (woodNearest at its full reach), -Infinity deep in a tree's wood (deepInWood) and
   * Infinity outside them all.
   */
  woodGap(x: number, y: number, z: number): number {
    const gap = this.woodNearest(x, y, z, Infinity, null, this.bark).gap;
    if (gap !== Infinity) return gap;
    for (const t of this.nearWood(x, z)) {
      const p = this.toLocal(t, x, z);
      if (deepInWood(t.shape, p.x, y - t.y, p.z)) return -Infinity;
    }
    return Infinity;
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
    const last = field === null ? this.lastBark : this.lastExposed, within = Math.min(reach, Math.hypot(x - last.x, y - last.y, z - last.z) + LAST_BARK_SLACK);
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
    if (field === null && hit.gap !== Infinity) {
      this.lastSigned.x = x; this.lastSigned.y = y; this.lastSigned.z = z; this.lastSigned.gap = hit.gap;
    }
    return hit;
  }
}
