/**
 * The surface the body rides, as climbing moves it (board task 389b1076, docs/plans/trees.md Stage
 * two): the exposed surface nearest a point near it, whichever way it faces, as the point on it, the
 * unit way out of it there and the signed distance (negative inside), and what it is.
 *
 * The solid is the union of the ground under the body's height field (the soil, and the stones'
 * smoothed field the body drapes over them, stones.ts) and the trees' wood. That field is the ground's
 * alone: a walkable root's top, which the trees' stage-one contact folds into Ground.body as a height,
 * is bark, read from the trees' own meshes (Ground.trees.woodNearest) like the rest, so the gap under a
 * low root is open and its underside is bark. The exposed surface is the field where no wood covers it
 * and the bark where no ground covers it: a candidate buried in the other solid is no contact. Where
 * both are buried the nearest exposed surface is their seam, the ring where the bark goes into the
 * ground. Whether a point is inside the union is decided apart from where its contact is: inside either.
 *
 * The query is for points near the surface, as the body's path is, set back onto it after moving a
 * little along it. The field's nearest point is found by a search that shows it is the nearest
 * (field-nearest.ts), over the field or under it, on a crease where two stones' fields cross too; from
 * a point a whole curve or patch of the field stands as near, it is refused by name. The feet do not ask
 * this: the stones' tops they stand on end in upright edges, where a height field has no nearest point
 * (board task 389b1076, post 528b70d5).
 *
 * A foot is set down by the other query, cast: where a ray first enters the union of the soil, the
 * stones (their real tops, as the feet's grids hold them, and the upright sides where those end) and
 * the wood (decision ba8de017 (B)). Entering a union from outside it, the first entry is the least of
 * the solids' first entries, so nothing is buried. A walkable root's top is the wood's, so a ray
 * under a low root passes through the gap to the soil.
 */
import * as THREE from "three";
import type { FieldSlope } from "./grid.js";
import type { Ground } from "./ground.js";
import { BODY_FIELD_SLOPE, newStoneHit, type Stone } from "./stones.js";
import { FieldNearest, PROJECTION_STEPS } from "./field-nearest.js";
import { TERRAIN_BEND, TERRAIN_SLOPE, terrainHeight, terrainRise } from "./terrain.js";
import type { PlacedTree } from "./tree-layout.js";
import { newBarkHit } from "./bark-nearest.js";
import { FieldAtFoot } from "./bark-seam.js";
import { newWoodEntry, withinHalfWorld, woodEntry } from "./bark-cast.js";
import { newLeafCastHit, newLeafHit, type TreeLeaf } from "./tree-leaves.js";
import { ROOT_SLOPE_MAX } from "./tree-shape.js";

/**
 * The least upward share of a way out the floor has: bark rising more steeply than ROOT_SLOPE_MAX is
 * wall in the contact grid, too steep to stand on, so a head on it climbs and a leg on it stands by
 * the bark rather than by the vertical (stanceUp).
 */
export const FLOOR_UP = 1 / Math.hypot(1, ROOT_SLOPE_MAX);

/** What a surface point is on. */
export enum SurfaceKind {
  /** The soil: for the body, its height field, the stones' smoothed field included. */
  Soil = "soil",
  /** A stone's top or side, as a cast meets it. */
  Stone = "stone",
  /** A tree's bark, from its mesh, or the seam where it meets the ground. */
  Bark = "bark",
  /** A climbable boulder's rock face, from its mesh, or its ground seam. */
  Boulder = "boulder",
  /** A dynamic canopy leaf growing from a tree branch, carried in leaf-local (u, v). */
  Leaf = "leaf",
}

/** Whether a surface kind is a 3D climbable surface (tree bark, large boulder, or canopy leaf). */
export const isClimbSurface = (kind: SurfaceKind): boolean =>
  kind === SurfaceKind.Bark || kind === SurfaceKind.Boulder || kind === SurfaceKind.Leaf;

/** SurfaceKind owned by a placed 3D solid (boulder scan vs tree bark scan). */
export const climbKind = (tree: PlacedTree | null): SurfaceKind =>
  (tree !== null && tree.shape.scan.id.startsWith("boulder_") ? SurfaceKind.Boulder : SurfaceKind.Bark);

/** A point on the ground's surface: where it is, the unit way out of the solid there, and what it is on. */
export interface SurfacePoint {
  x: number; y: number; z: number;
  nx: number; ny: number; nz: number;
  kind: SurfaceKind;
}

/**
 * The nearest exposed surface to a point (Surface.nearest); at the seam, the way out runs from the
 * point toward it, turned out.
 */
export interface SurfaceHit extends SurfacePoint {
  /** The distance from the point to (x, y, z), negative where the point is inside the solid. */
  gap: number;
  /** The canopy leaf and leaf-local coordinates, for kind Leaf; null and 0/0/1 otherwise. */
  leaf: TreeLeaf | null;
  leafU: number;
  leafV: number;
  leafSide: number;
}

/** A SurfaceHit with nothing found yet. */
export const newSurfaceHit = (): SurfaceHit => ({
  gap: Infinity, x: NaN, y: NaN, z: NaN, nx: NaN, ny: NaN, nz: NaN, kind: SurfaceKind.Soil,
  leaf: null, leafU: 0, leafV: 0, leafSide: 1,
});

/**
 * What a foot stands on, or comes down on: the unit way out of the solid there, what it is, and which
 * stone, or which tree and triangle of its mesh (board task 389b1076, Codex's review of 01:17). It is
 * the part of a cast's entry a foot keeps once set down, so a planted foot is never set down again
 * to learn it.
 */
export interface Contact {
  nx: number; ny: number; nz: number;
  kind: SurfaceKind;
  /** The stone, for a contact of kind Stone; null otherwise. */
  stone: Stone | null;
  /** The tree and the triangle of its mesh, for a contact of kind Bark or Boulder; null and -1 otherwise. */
  tree: PlacedTree | null;
  tri: number;
  /** The canopy leaf and leaf-local coordinates, for a contact of kind Leaf; null and 0/0/1 otherwise. */
  leaf: TreeLeaf | null;
  leafU: number;
  leafV: number;
  leafSide: number;
}

/** A contact on level soil, as a foot is before it is first set down. */
export const newContact = (): Contact => ({
  nx: 0, ny: 1, nz: 0, kind: SurfaceKind.Soil, stone: null, tree: null, tri: -1,
  leaf: null, leafU: 0, leafV: 0, leafSide: 1,
});

/** Copy a contact (or a cast's entry, which is one) into out, and return out. */
export function holdContact(from: Contact, out: Contact): Contact {
  out.nx = from.nx; out.ny = from.ny; out.nz = from.nz;
  out.kind = from.kind; out.stone = from.stone; out.tree = from.tree; out.tri = from.tri;
  out.leaf = from.leaf; out.leafU = from.leafU; out.leafV = from.leafV; out.leafSide = from.leafSide;
  return out;
}

/** Where a ray first enters the ground (Surface.cast): a point on the surface, and the contact there. */
export interface CastHit extends SurfacePoint, Contact {
  /** How far along the ray, in units of its direction's length. */
  t: number;
  /**
   * The cast's work, written whether or not it entered: the soil trace's steps, and the wood's hash
   * cubes looked up and triangles tested (WoodEntry).
   */
  soilSteps: number;
  woodCubes: number;
  woodTested: number;
}

/** A CastHit with nothing found yet. */
export const newCastHit = (): CastHit => ({
  t: Infinity, x: NaN, y: NaN, z: NaN, nx: NaN, ny: NaN, nz: NaN, kind: SurfaceKind.Soil, stone: null, tree: null, tri: -1,
  leaf: null, leafU: 0, leafV: 0, leafSide: 1,
  soilSteps: 0, woodCubes: 0, woodTested: 0,
});

/** How near the soil a trace, or a ray's start the bark, must come to have entered it, in units. */
export const CAST_TOLERANCE = 1e-9;
/** The most steps the soil's trace takes before it is refused. */
export const CAST_STEPS = 1024;

/**
 * How much farther than its distance from the body's field a point may stand over or under it: the
 * field rises no faster than BODY_FIELD_SLOPE, so it stays out of a cone of that slope round the
 * point straight over or under it, and any field point within d lies within d times this of the
 * point's height over the field.
 */
const FIELD_CONE = Math.hypot(1, BODY_FIELD_SLOPE);

/** SURFACE_NONE, for a point whose nearest exposed surface is farther than the reach. */
const none = (reach: number, x: number, y: number, z: number): Error =>
  new Error(`SURFACE_NONE: no exposed surface within ${String(reach)} of (${String(x)}, ${String(y)}, ${String(z)})`);

/** A vector as (x, y, z), for a refusal's message. */
const triple = (v: THREE.Vector3): string => `(${String(v.x)}, ${String(v.y)}, ${String(v.z)})`;

/** SURFACE_CAST_INSIDE, for a ray starting inside the ground. */
const inside = (ray: THREE.Ray): Error => new Error(`SURFACE_CAST_INSIDE: the ray from ${triple(ray.origin)} starts inside the ground`);

/** The unit normal of a height field rising at f's slope, into out. */
function normalFrom(f: FieldSlope, out: { nx: number; ny: number; nz: number }): void {
  const len = Math.hypot(f.sx, 1, f.sz);
  out.nx = -f.sx / len; out.ny = 1 / len; out.nz = -f.sz / len;
}

export class Surface {
  private readonly ground: Ground;
  private readonly bark = newBarkHit();
  private readonly soil = newSurfaceHit();
  /** The body's field, read from each tree's foot, whose buried bark is no contact. */
  private readonly under: FieldAtFoot<Stone>;
  /** The soil's reading where a cast meets it. */
  private readonly fieldSlope: FieldSlope = { y: 0, sx: 0, sz: 0 };
  /** The search for the body field's nearest point, over the stones' field and the soil. */
  private readonly search: FieldNearest<Stone>;
  private readonly stoneHit = newStoneHit();
  private readonly wood = newWoodEntry();
  private readonly leafHit = newLeafHit();
  private readonly leafCast = newLeafCastHit();
  private readonly at = new THREE.Vector3();

  /**
   * Args:
   *   ground (Ground): the soil, stones and trees.
   */
  constructor(ground: Ground) {
    this.ground = ground;
    this.search = new FieldNearest(ground.stones, PROJECTION_STEPS);
    this.under = new FieldAtFoot(ground.stones);
  }

  /** The body's height field at (x, z): the soil, and the stones' smoothed field, no bark. */
  private readonly field = (x: number, z: number): number => this.ground.stones.body(x, z);

  /**
   * The body field's point nearest (x, y, z), over the field or under it (FieldNearest: the field is
   * the highest of the soil and the soil with each stone's field over it, StoneField.partAt), into out.
   *
   * Raises:
   *   Error: SURFACE_NEAREST_UNRESOLVED from a point a whole curve or patch of the field stands as near.
   */
  private fieldNearest(x: number, y: number, z: number, out: SurfaceHit): SurfaceHit {
    this.search.find(x, y, z, out);
    out.kind = SurfaceKind.Soil;
    return out;
  }

  /**
   * The exposed surface nearest (x, y, z) within reach, of two candidates: the field's nearest point,
   * when the field may come within reach (the point's height over it within FIELD_CONE times the
   * reach) and no wood covers that field point, and the nearest of the bark that stands over the
   * field, the seam where the field meets it included (TreeLayout.woodNearest under the field,
   * bark-seam.ts). The nearer answers, the field's on a tie. Its gap is the distance to it, negative
   * when the point is under the field or in the wood, and its way out the way from it to the point,
   * turned out of the solid (the face's own where the point is on it).
   *
   * From a point outside the solid the nearest of all the field and of all the bark is exposed: the
   * way to a buried one passes through the other solid first. From a point inside, the way to the
   * nearest exposed point leaves the solid through bark that stands over the field, or through field
   * no wood covers. Bark the field buries is never the answer, nor its side the point's: whether the
   * point is in the wood is read from all the bark (TreeLayout.woodGap). Where the field's own nearest
   * point is covered, the field's nearest exposed point is taken to be on the seam, which the bark's
   * candidate holds; an exposed field point nearer than the seam and off it would be a second point
   * of the field square to the way to it, which this does not look for.
   *
   * Args:
   *   x, y, z (number): the point, near the surface.
   *   reach (number): the farthest the answer may be. Only what the query looks for: what a body or
   *     leg may touch is judged by its own lengths.
   *   out (SurfaceHit): written and returned.
   *
   * Returns:
   *   SurfaceHit: out.
   *
   * Raises:
   *   Error: SURFACE_NONE when the nearest exposed surface is farther than the reach;
   *     SURFACE_NEAREST_UNRESOLVED from a point a whole curve or patch of the field stands as near.
   */
  nearest(x: number, y: number, z: number, reach: number, out: SurfaceHit): SurfaceHit {
    // query bark first so points high up a tree bound the soil cone by the bark distance instead of reach (often Infinity)
    const up = y - this.field(x, z);
    const b = this.ground.trees.woodNearest(x, y, z, reach, this.under, this.bark), bark = Math.abs(b.gap);
    const near = Math.abs(up) <= Math.min(reach, bark) * FIELD_CONE;
    const s = near ? this.fieldNearest(x, y, z, this.soil) : this.soil;
    const soil = near && this.ground.trees.woodGap(s.x, s.y, s.z) >= 0 ? Math.abs(s.gap) : Infinity;
    const inside = up < 0 || this.ground.trees.woodGap(x, y, z) < 0;
    const solid = Math.min(soil, bark);
    const leafReach = Math.min(reach, solid);
    const lf = !inside && this.ground.leaves.mayHoldLeaf(x, y, z, leafReach)
      ? this.ground.leaves.nearest(x, y, z, leafReach, this.leafHit)
      : null;
    out.leaf = null; out.leafU = 0; out.leafV = 0; out.leafSide = 1;
    if (lf !== null && lf.leaf !== null && lf.gap < solid) {
      out.x = lf.x; out.y = lf.y; out.z = lf.z; out.nx = lf.nx; out.ny = lf.ny; out.nz = lf.nz;
      out.kind = SurfaceKind.Leaf;
      out.leaf = lf.leaf; out.leafU = lf.leafU; out.leafV = lf.leafV; out.leafSide = lf.leafSide;
    } else if (soil <= bark && soil !== Infinity) {
      out.x = s.x; out.y = s.y; out.z = s.z; out.nx = s.nx; out.ny = s.ny; out.nz = s.nz; out.kind = SurfaceKind.Soil;
    } else if (bark !== Infinity) {
      out.x = b.x; out.y = b.y; out.z = b.z; out.kind = climbKind(b.tree);
      // out of the solid: from the bark toward the point outside it, from the point toward the bark
      // inside, over the distance in the world's units (b.gap is worked in the scan's)
      const turn = inside ? -1 : 1, d = Math.hypot(x - b.x, y - b.y, z - b.z);
      if (d > 0) { out.nx = (turn * (x - b.x)) / d; out.ny = (turn * (y - b.y)) / d; out.nz = (turn * (z - b.z)) / d; }
      else { out.nx = b.fx; out.ny = b.fy; out.nz = b.fz; }
    } else {
      throw none(reach, x, y, z);
    }
    out.gap = (inside ? -1 : 1) * Math.hypot(x - out.x, y - out.y, z - out.z);
    // the field's point, looked for past the reach, and the bark or seam beyond it when the field is
    // covered, are answers only within it
    if (Math.abs(out.gap) > reach) throw none(reach, x, y, z);
    return out;
  }

  /**
   * The next step along the ray over the soil from t, never past it: the farther of two distances the
   * gap cannot close in. One is the gap over closing, the fastest the soil can rise toward the ray for
   * each unit of t (TERRAIN_SLOPE). The other holds the gap's own rate of change here, read from the
   * soil's exact slope (terrainRise), and bend, the most that rate can fall for each unit of t
   * (TERRAIN_BEND): the gap is at least gap + rate s - bend s^2 / 2, whose first zero it is, taken by
   * whichever form of the root loses nothing to cancellation. A ray skimming the soil closes on it
   * slowest where the first takes the shortest steps, in a number of them past any bound as the ray
   * comes near level with a crest (board task 389b1076: a foot's drop beside a trunk, 1419 steps of
   * the first alone, 15 with the second). 0 where the ray is within CAST_TOLERANCE over it.
   */
  private soilStep(ray: THREE.Ray, t: number, closing: number, bend: number): number {
    ray.at(t, this.at);
    const d = ray.direction, gap = this.at.y - terrainHeight(this.at.x, this.at.z);
    if (gap <= CAST_TOLERANCE) return 0;
    const rate = d.y - terrainRise(this.at.x, this.at.z, d.x, d.z), root = Math.sqrt(rate * rate + 2 * bend * gap);
    // closing on the soil (rate < 0) the root is 2 gap / (root - rate), else (rate + root) / bend; a
    // ray with no reach in plan has no bend, and closes on the soil whenever it is traced at all
    return Math.max(gap / closing, rate < 0 ? (2 * gap) / (root - rate) : (rate + root) / bend);
  }

  /** SURFACE_CAST_UNCONVERGED, for a ray whose soil trace did not settle. */
  private unconverged(ray: THREE.Ray): Error {
    return new Error(`SURFACE_CAST_UNCONVERGED: the ray from ${triple(ray.origin)} along ${triple(ray.direction)} still short of the soil after ${String(CAST_STEPS)} steps`);
  }

  /**
   * Where a ray first enters the ground: the least of its first entries into the soil, the stones
   * and the wood, the soil's on a tie, then a stone's. The way out there is the soil's normal, the
   * stone's (up through its top, or out of its side) or the bark's face. The stones' entry and the
   * wood's (bark-cast.ts: from the trees' own triangles, at any angle to the bark) are found exactly,
   * and the soil is traced no farther than the nearer of them, so what lies past an entry never
   * spoils it (board task 389b1076, Codex's counterexample of 21:02). A ray starting within
   * CAST_TOLERANCE of bark is on it, entered where it starts, as a soil trace within it is. A ray
   * entering nothing within far is an answer, not a failure: a foot's candidate spot past a branch's
   * edge has no surface under it (Codex's review of 01:17). out's work fields are written either way.
   *
   * Args:
   *   ray (THREE.Ray): the ray, from a point outside the ground; t counts its direction's length.
   *   far (number): how far along it to look, in t.
   *   out (CastHit): written and returned when the ray enters the ground; its work fields always.
   *
   * Returns:
   *   CastHit | null: out, or null when the ray enters nothing within far.
   *
   * Raises:
   *   Error: SURFACE_CAST_INSIDE when the ray starts in the ground (Ground.inside);
   *     SURFACE_CAST_UNCONVERGED from a ray grazing the soil short of every entry;
   *     WOOD_ENTRY_PAST_HALF_WORLD from a ray whose reach runs farther than half the world in plan,
   *     wherever its entry lies (withinHalfWorld).
   */
  cast(ray: THREE.Ray, far: number, out: CastHit): CastHit | null {
    const o = ray.origin, d = ray.direction, trees = this.ground.trees;
    if (this.ground.inside(o, 0)) throw inside(ray);
    withinHalfWorld(d, far);
    const stone = this.ground.stones.castTop(ray, far, this.stoneHit), wood = this.wood;
    const woodFar = Math.min(stone.t, far), woodLow = trees.woodSignedLower(o.x, o.y, o.z);
    const touchGap = trees.mayHoldWood(o.x, o.y, o.z, CAST_TOLERANCE) && !(woodLow > CAST_TOLERANCE)
      ? trees.woodNearest(o.x, o.y, o.z, CAST_TOLERANCE, null, this.bark).gap : Infinity;
    if (touchGap <= CAST_TOLERANCE) {
      wood.t = 0; wood.tree = this.bark.tree; wood.tri = this.bark.tri; wood.fx = this.bark.fx; wood.fy = this.bark.fy; wood.fz = this.bark.fz;
      wood.cubes = 0; wood.tested = 0;
    } else if (woodLow > woodFar * d.length()) {
      wood.t = Infinity; wood.tree = null; wood.tri = -1; wood.cubes = 0; wood.tested = 0;
    } else woodEntry(trees, ray, woodFar, wood);
    // the fastest the ray can close on the soil, for each unit of t: rising or level clear of it, never
    const plan = Math.hypot(d.x, d.z), closing = TERRAIN_SLOPE * plan - d.y, bend = TERRAIN_BEND * plan * plan;
    const solidBound = Math.min(stone.t, wood.t, far);
    const lf = this.ground.leaves.mayHoldLeaf(o.x, o.y, o.z, d.length() * solidBound)
      ? this.ground.leaves.cast(ray, solidBound, this.leafCast)
      : null;
    const leafT = lf !== null ? lf.t : Infinity;
    const bound = Math.min(solidBound, leafT);
    let soil = closing > 0 ? 0 : Infinity, soilAt = Infinity, steps = 0;
    while (soil <= bound) {
      if (steps++ === CAST_STEPS) throw this.unconverged(ray);
      const step = this.soilStep(ray, soil, closing, bend);
      if (step === 0) { soilAt = soil; break; }
      soil += step;
    }
    out.soilSteps = steps; out.woodCubes = wood.cubes; out.woodTested = wood.tested;
    out.t = Math.min(soilAt, stone.t, wood.t, leafT);
    if (!Number.isFinite(out.t)) return null;
    ray.at(out.t, this.at);
    out.x = this.at.x; out.y = this.at.y; out.z = this.at.z;
    out.stone = null; out.tree = null; out.tri = -1;
    out.leaf = null; out.leafU = 0; out.leafV = 0; out.leafSide = 1;
    if (out.t === soilAt) {
      // on the soil itself: the trace stopped within CAST_TOLERANCE over it, and its height is the soil's own
      out.y = terrainHeight(out.x, out.z);
      normalFrom(this.ground.stones.partAt(null, out.x, out.z, this.fieldSlope), out);
      out.kind = SurfaceKind.Soil;
    } else if (out.t === stone.t) {
      out.nx = stone.nx; out.ny = stone.ny; out.nz = stone.nz;
      out.kind = SurfaceKind.Stone;
      out.stone = stone.stone;
    } else if (out.t === wood.t) {
      // the face's own normal: on the bark or boulder the way out has nothing else to be read from
      out.nx = wood.fx; out.ny = wood.fy; out.nz = wood.fz;
      out.kind = climbKind(wood.tree);
      out.tree = wood.tree; out.tri = wood.tri;
    } else {
      out.nx = this.leafCast.nx; out.ny = this.leafCast.ny; out.nz = this.leafCast.nz;
      out.kind = SurfaceKind.Leaf;
      out.leaf = this.leafCast.leaf; out.leafU = this.leafCast.leafU;
      out.leafV = this.leafCast.leafV; out.leafSide = this.leafCast.leafSide;
    }
    return out;
  }
}
