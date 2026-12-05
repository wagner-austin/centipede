/**
 * The feet's query (Surface.cast, board task 389b1076, decision ba8de017 (B)): where a ray first
 * enters the soil, a stone or the wood, against entries worked by hand. Straight down onto the soil
 * and a stone's top, level into a stone's upright side, down across Codex's stone-edge points (post
 * 528b70d5), through the open gap under a walkable plank to the soil, onto the plank from over it, up
 * into a cap's underside, level into a post's side and up alongside it to the cap; rays skimming the
 * soil, entered where they first come within its tolerance; the rays refused: from inside, past half
 * the world, and skimming a crest so flat along them the trace runs out of steps; and a ray entering
 * nothing, answered null.
 */
import * as THREE from "three";
import { beforeEach, describe, expect, test } from "vitest";
import { Ground } from "../src/ground.js";
import { stoneShape } from "../src/stones.js";
import { CAST_STEPS, Surface, SurfaceKind, newCastHit, type CastHit } from "../src/surface.js";
import { WORLD_HALF, terrainHeight } from "../src/terrain.js";
import { TreeLayout } from "../src/tree-layout.js";
import { newBarkHit } from "../src/bark-nearest.js";
import { buildScan, standTree } from "../src/tree-shape.js";
import { seededRandom } from "../src/world/random.js";
import { R, near, plateau, ray } from "./cast-fixtures.js";
import { slope } from "./terrain-hand.js";
import { MESH, SCALE, boxMesh, mushroom, plank, tree } from "./tree-fixtures.js";

/**
 * The highest of the soil along z 0 from x 0 to 20: found on a 0.01 walk, then by golden sections
 * within the walk's step either side of it.
 */
const crest = ((): number => {
  let a = 0, b = 20;
  for (let x = 0; x < 20; x += 0.01) if (terrainHeight(x, 0) > terrainHeight((a + b) / 2, 0)) { a = x - 0.01; b = x + 0.01; }
  for (let k = 0; k < 200; k++) {
    const m1 = b - (b - a) * 0.618, m2 = a + (b - a) * 0.618;
    if (terrainHeight(m1, 0) < terrainHeight(m2, 0)) a = m1; else b = m2;
  }
  return (a + b) / 2;
})();
/** A ground with the plateau set on the soil at the origin, and its surface. */
const stony = (): { ground: Ground; surface: Surface; base: number } => {
  const ground = new Ground(new TreeLayout([])), base = terrainHeight(0, 0);
  ground.stones.add(stoneShape(plateau, R), 0, base, 0);
  return { ground, surface: new Surface(ground), base };
};

/** The entry of a ray every case here expects to enter the ground: a miss fails the case by name. */
function entered(surface: Surface, r: THREE.Ray, far: number, out: CastHit): CastHit {
  const hit = surface.cast(r, far, out);
  if (hit === null) throw new Error(`CAST_MISSED: the ray from (${String(r.origin.x)}, ${String(r.origin.y)}, ${String(r.origin.z)}) entered nothing within ${String(far)}`);
  return hit;
}

/** A ray's height over the soil t along it, worked from terrainHeight alone. */
const gapAt = (r: THREE.Ray, t: number): number =>
  r.origin.y + r.direction.y * t - terrainHeight(r.origin.x + r.direction.x * t, r.origin.z + r.direction.z * t);

/**
 * The first t within far at which a ray comes within level over the soil: a walk of 1e-4 steps along
 * it, then 80 bisections of the step it is first found in; Infinity where it never does. The rays
 * checked against it come within level over a stretch wider than the walk's step: dipping no less
 * than 1e-6 under it, or level at a crest 1e-10 over the soil, within 1e-9 of it over some 3e-4.
 */
function firstWithin(r: THREE.Ray, far: number, level: number): number {
  let a = 0;
  if (gapAt(r, 0) <= level) return 0;
  for (let n = 1; a < far; n++) {
    const b = Math.min(n * 1e-4, far);
    if (gapAt(r, b) <= level) {
      let lo = a, hi = b;
      for (let k = 0; k < 80; k++) { const m = (lo + hi) / 2; if (gapAt(r, m) <= level) hi = m; else lo = m; }
      return hi;
    }
    a = b;
  }
  return Infinity;
}

describe("onto the soil and the stones", () => {
  test("straight down onto open soil, its way out the soil's normal differentiated by hand", () => {
    const surface = new Surface(new Ground(new TreeLayout([]))), y = terrainHeight(3, 0) + 1;
    const hit = entered(surface, ray(3, y, 0, 0, -1, 0), 10, newCastHit());
    const [sx, sz] = slope(3, 0), len = Math.hypot(sx, 1, sz);
    expect(hit.kind).toBe(SurfaceKind.Soil);
    expect(hit.stone).toBeNull();
    expect(near([hit.t, hit.x, hit.y, hit.z], [1, 3, terrainHeight(3, 0), 0], 1e-9)).toBe(true);
    // central differences across 0.01 err by the slope's third derivative times 1e-4 / 6, under 1e-6
    expect(near([hit.nx, hit.ny, hit.nz], [-sx / len, 1 / len, -sz / len], 1e-5)).toBe(true);
  });

  test("down onto open soil from anywhere, at any slant and heading: entered first, from above, nowhere passed through", () => {
    // 300 rays from 0.01 to 3 over the soil, falling at 0.05 to 1 for each unit of plan travel up to 3,
    // headed every way: each lands on the soil within CAST_TOLERANCE over it, never under it, and the
    // ray marched by hand in 4000 steps up to there stays over it
    const open = new Surface(new Ground(new TreeLayout([]))), rnd = seededRandom(389), hit = newCastHit();
    let examined = 0;
    for (let n = 0; n < 300; n++) {
      const x = (rnd() - 0.5) * 400, z = (rnd() - 0.5) * 400, y = terrainHeight(x, z) + 0.01 + rnd() * 2.99;
      const heading = rnd() * 2 * Math.PI, plan = rnd() * 3, dy = -(0.05 + rnd() * 0.95);
      const r = ray(x, y, z, plan * Math.cos(heading), dy, plan * Math.sin(heading)), at = new THREE.Vector3();
      // 300 along, at most 900 in plan: within half the world (woodEntry's reach)
      entered(open, r, 300, hit);
      expect(hit.kind).toBe(SurfaceKind.Soil);
      const over = hit.y - terrainHeight(hit.x, hit.z);
      expect(over).toBeGreaterThanOrEqual(0);
      expect(over).toBeLessThanOrEqual(1e-9);
      for (let k = 0; k < 4000; k++) {
        r.at((hit.t * k) / 4000, at);
        expect(at.y).toBeGreaterThan(terrainHeight(at.x, at.z));
      }
      examined++;
    }
    expect(examined).toBe(300);
  });

  test("straight down onto a stone's top, 0.15 (as float32) over its base, the way out straight up", () => {
    const { ground, surface, base } = stony(), hit = entered(surface, ray(0.05, base + 1, 0.03, 0, -1, 0), 10, newCastHit());
    expect(hit.kind).toBe(SurfaceKind.Stone);
    expect(hit.stone).toBe(ground.stones.stones[0]);
    // the field holds the top, 0.31 over the soil's zero, as a float32: within half of 2^-25, the float32
    // step in [0.25, 0.5), which is 1.49e-8
    expect(near([hit.t, hit.y], [1 - Math.fround(0.15), base + Math.fround(0.15)], 1.5e-8)).toBe(true);
    expect(near([hit.nx, hit.ny, hit.nz], [0, 1, 0], 1e-12)).toBe(true);
  });

  test("level into a stone's upright side, where its top begins as sample reads it, the way out back along -x", () => {
    // the side is where stoneTop first stands at the ray's height, found by halving, apart from the cast
    const { ground, surface, base } = stony(), y = base + 0.1;
    let lo = -1, hi = 0;
    for (let k = 0; k < 60; k++) { const mid = (lo + hi) / 2; if (ground.stones.stoneTop(mid, 0) >= y) hi = mid; else lo = mid; }
    for (let x = -1; x < hi; x += 0.01) expect(terrainHeight(x, 0)).toBeLessThan(y);
    const hit = entered(surface, ray(-1, y, 0, 1, 0, 0), 10, newCastHit());
    expect(hit.kind).toBe(SurfaceKind.Stone);
    expect(near([hit.x, hit.y, hit.nx, hit.ny, hit.nz], [hi, y, -1, 0, 0], 1e-9)).toBe(true);
  });

  test("level along x through two stones in different buckets, the nearer of them, from either side", () => {
    // stones at x 0 and 9 on z 0, each 0.15 over its soil there, their tops at least 0.256 up; the soil
    // stands under 0.189 from x -3 to 12, so a ray at 0.2225 meets nothing but their sides
    const ground = new Ground(new TreeLayout([])), shape = stoneShape(plateau, R), y = 0.2225;
    ground.stones.add(shape, 0, terrainHeight(0, 0), 0);
    ground.stones.add(shape, 9, terrainHeight(9, 0), 0);
    for (let x = -3; x <= 12; x += 0.01) expect(terrainHeight(x, 0)).toBeLessThan(y - 0.03);
    expect(Math.min(ground.stones.stoneTop(0, 0), ground.stones.stoneTop(9, 0))).toBeGreaterThan(y + 0.03);
    const surface = new Surface(ground), [first, second] = ground.stones.stones;
    const east = entered(surface, ray(-3, y, 0, 1, 0, 0), 20, newCastHit()), west = entered(surface, ray(12, y, 0, -1, 0, 0), 20, newCastHit());
    // each enters within its stone's 0.2 side, give or take the two top cells (TOP_RES 0.02) its edge
    // is rasterised and blended across
    expect(east.stone).toBe(first);
    expect(Math.abs(east.x + 0.2)).toBeLessThan(0.05);
    expect(west.stone).toBe(second);
    expect(Math.abs(west.x - 9.2)).toBeLessThan(0.05);
    // and from beside each, toward the other, the one ahead: in a bucket (CELL 4) the ray reaches only
    // past its first unit of travel, from beside the stone behind it
    expect(entered(surface, ray(8.4, y, 0, -1, 0, 0), 10, newCastHit()).stone).toBe(first);
    expect(entered(surface, ray(0.6, y, 0, 1, 0, 0), 10, newCastHit()).stone).toBe(second);
  });

  test("one hit written over: a stone's or a tree's, then the soil's, names no stone, tree or triangle", () => {
    const { surface, base } = stony(), hit = newCastHit();
    expect(entered(surface, ray(0, base + 1, 0, 0, -1, 0), 10, hit).stone).not.toBeNull();
    entered(surface, ray(3, terrainHeight(3, 0) + 1, 0, 0, -1, 0), 10, hit);
    expect([hit.kind, hit.stone, hit.tree, hit.tri]).toStrictEqual([SurfaceKind.Soil, null, null, -1]);
    const capped = new Surface(new Ground(new TreeLayout([tree(standTree(mushroom(), SCALE, 0))])));
    expect(entered(capped, ray(42, 80, 5, 0, 1, 0), 10, hit).tree).not.toBeNull();
    entered(capped, ray(100, terrainHeight(100, 0) + 1, 0, 0, -1, 0), 10, hit);
    expect([hit.kind, hit.stone, hit.tree, hit.tri]).toStrictEqual([SurfaceKind.Soil, null, null, -1]);
  });

  test("straight down across Codex's stone-edge points, the foot lands on what a foot stands on there, stone or soil", () => {
    // board task 389b1076, post 528b70d5: x 0.18 to 0.3 across the plateau's edge at 0.2, from 0.005 to
    // 0.2 over the ground there, where the old projection did not settle
    const { ground, surface } = stony();
    let stones = 0, soils = 0;
    for (const x of [0.18, 0.19, 0.195, 0.199, 0.2, 0.201, 0.205, 0.21, 0.22, 0.3]) for (const lift of [0.005, 0.02, 0.1, 0.2]) {
      const top = ground.stones.surface(x, 0), hit = entered(surface, ray(x, top + lift, 0, 0, -1, 0), 10, newCastHit());
      expect(Math.abs(hit.y - top)).toBeLessThanOrEqual(1e-9);
      expect(hit.kind).toBe(ground.stones.stoneTop(x, 0) >= terrainHeight(x, 0) ? SurfaceKind.Stone : SurfaceKind.Soil);
      if (hit.kind === SurfaceKind.Stone) stones++; else soils++;
    }
    expect(stones).toBeGreaterThan(4);
    expect(soils).toBeGreaterThan(4);
  });
});

describe("a walkable plank with open space under it", () => {
  // plank() at SCALE: its top rises from x 11.2 to 67.2 units, 0.2 for each 1 along x, so 5.6 up at x
  // 39.2; it is 0.3 cm, 1.68 units, thick, so its underside is 3.92 up there, the soil under it open
  let ground: Ground, surface: Surface;
  beforeEach(() => { ground = new Ground(new TreeLayout([tree(standTree(plank(), SCALE, 0))])); surface = new Surface(ground); });

  test("is walkable bark, carried by the trees' stage-one height there, though open under it", () => {
    expect(ground.trees.rise(39.2, 0) + terrainHeight(39.2, 0)).toBeCloseTo(5.6, 4);
    expect(ground.trees.woodGap(39.2, 2, 0)).toBeGreaterThan(1.5);
  });

  test("a ray down from the open space under it reaches the soil there, not the plank's height", () => {
    const hit = entered(surface, ray(39.2, 2, 0, 0, -1, 0), 10, newCastHit());
    expect(hit.kind).toBe(SurfaceKind.Soil);
    expect(near([hit.t, hit.y], [2 - terrainHeight(39.2, 0), terrainHeight(39.2, 0)], 1e-8)).toBe(true);
  });

  test("and a point in that space is not in the ground, for the legs' clearance reads the same solids", () => {
    expect(ground.inside(new THREE.Vector3(39.2, 2, 0), 0)).toBe(false);
    expect(ground.inside(new THREE.Vector3(39.2, 4.5, 0), 0)).toBe(true);
  });

  test("a ray down from over it reaches its top, the way out the plank's normal", () => {
    const n = Math.sqrt(1.04), hit = entered(surface, ray(39.2, 8, 0, 0, -1, 0), 10, newCastHit());
    expect(hit.kind).toBe(SurfaceKind.Bark);
    expect(near([hit.t, hit.y, hit.nx, hit.ny, hit.nz], [2.4, 5.6, -0.2 / n, 1 / n, 0], MESH)).toBe(true);
  });
});

describe("onto a tree's bark", () => {
  let ground: Ground, surface: Surface;
  beforeEach(() => { ground = new Ground(new TreeLayout([tree(standTree(mushroom(), SCALE, 0))])); surface = new Surface(ground); });

  test("up into the cap's underside, the way out down, on that tree and the underside's triangle", () => {
    // mushroom() merges the post's box and then the cap's, each quad face two triangles in boxMesh's face
    // order, the floor first: the cap's underside is triangles 12 and 13
    const hit = entered(surface, ray(42, 80, 5, 0, 1, 0), 10, newCastHit());
    expect(hit.kind).toBe(SurfaceKind.Bark);
    expect(hit.tree).toBe(ground.trees.trees[0]);
    expect([12, 13]).toContain(hit.tri);
    expect(near([hit.t, hit.x, hit.y, hit.z, hit.nx, hit.ny, hit.nz], [4, 42, 84, 5, 0, -1, 0], MESH)).toBe(true);
  });

  test("from within CAST_TOLERANCE of the post's side, up along it: entered where it starts", () => {
    // 5e-10 off the side, under the 1e-9 tolerance, is on the bark already: the ray enters at t 0
    const side = ground.trees.woodNearest(28.3, 30, 0, 5, null, newBarkHit()).x;
    const hit = entered(surface, ray(side + 5e-10, 30, 0, 0, 1, 0), 10, newCastHit());
    expect(hit.kind).toBe(SurfaceKind.Bark);
    expect(hit.t).toBe(0);
    expect(near([hit.nx, hit.ny, hit.nz], [1, 0, 0], MESH)).toBe(true);
  });

  test("grazing the bark: up along the post's side 5e-9 off it, nothing within 10, the cap's underside within 60", () => {
    // claim fc9c62da, upheld: a ray alongside a face, past CAST_TOLERANCE off it, enters no wood
    // beside it. Up from y 30 it next meets the cap's underside, 0.15 scan metres up (84 at SCALE),
    // which the post's side at x 28 lies under: 54 along, the way out down, triangle 12 or 13
    const side = ground.trees.woodNearest(28.3, 30, 0, 5, null, newBarkHit()).x;
    expect(surface.cast(ray(side + 5e-9, 30, 0, 0, 1, 0), 10, newCastHit())).toBeNull();
    const hit = entered(surface, ray(side + 5e-9, 30, 0, 0, 1, 0), 60, newCastHit());
    expect(hit.kind).toBe(SurfaceKind.Bark);
    expect(hit.tree).toBe(ground.trees.trees[0]);
    expect([12, 13]).toContain(hit.tri);
    expect(near([hit.t, hit.x, hit.y, hit.z, hit.nx, hit.ny, hit.nz], [54, 28, 84, 0, 0, -1, 0], MESH)).toBe(true);
  });

  test("level into the post's side, from 12 off, along a direction twice unit length", () => {
    const hit = entered(surface, ray(40, 30, 0, -2, 0, 0), 10, newCastHit());
    expect(hit.kind).toBe(SurfaceKind.Bark);
    expect(near([hit.t, hit.x, hit.y, hit.z, hit.nx, hit.ny, hit.nz], [6, 28, 30, 0, 1, 0, 0], MESH)).toBe(true);
  });

  test("level into the side of the post turned a twelfth of a turn, the way out the side's normal turned with it", () => {
    // standTree turns scan (u, v) to (cos u - sin v, sin u + cos v): the post's +u face, 28 out, faces
    // (cos, 0, sin) of the turn, so a ray in from 40 along it meets the face 12 in
    const turn = Math.PI / 6, c = Math.cos(turn), s = Math.sin(turn);
    const turned = new Surface(new Ground(new TreeLayout([tree(standTree(mushroom(), SCALE, turn))])));
    const hit = entered(turned, ray(40 * c, 30, 40 * s, -c, 0, -s), 20, newCastHit());
    expect(hit.kind).toBe(SurfaceKind.Bark);
    expect(near([hit.t, hit.x, hit.y, hit.z, hit.nx, hit.ny, hit.nz], [12, 28 * c, 30, 28 * s, c, 0, s], MESH)).toBe(true);
  });

  test("of bark and soil both ahead, the nearer: a shallow slant reaches the post's side, a steep one the soil before it", () => {
    // from (40, 3, 0), 0.5 down for each 4 toward the post: at its side, 12 across, the ray is 1.5 up,
    // over the soil (within 0.255 of 0 everywhere); from (40, 1, 0), 1 down for each 4, it is down at
    // 0 by x 36 and so meets the soil, which stands within 0.255 of 0, between x 35 and 37
    const shallow = entered(surface, ray(40, 3, 0, -4, -0.5, 0), 10, newCastHit());
    expect(shallow.kind).toBe(SurfaceKind.Bark);
    expect(near([shallow.t, shallow.x, shallow.y, shallow.z, shallow.nx, shallow.ny, shallow.nz], [3, 28, 1.5, 0, 1, 0, 0], MESH)).toBe(true);
    const steep = entered(surface, ray(40, 1, 0, -4, -1, 0), 10, newCastHit());
    expect(steep.kind).toBe(SurfaceKind.Soil);
    expect(steep.x).toBeGreaterThan(35);
    expect(steep.x).toBeLessThan(37);
    expect(Math.abs(steep.y - terrainHeight(steep.x, steep.z))).toBeLessThan(1e-8);
  });
});

describe("rays refused", () => {
  let ground: Ground, surface: Surface;
  beforeEach(() => { ground = new Ground(new TreeLayout([tree(standTree(mushroom(), SCALE, 0))])); surface = new Surface(ground); });

  test("from under the soil, in a stone or in the wood", () => {
    expect(() => surface.cast(ray(100, terrainHeight(100, 0) - 0.01, 0, 0, -1, 0), 10, newCastHit())).toThrow(/^SURFACE_CAST_INSIDE: the ray from \(100, /);
    const { surface: s, base } = stony();
    expect(() => s.cast(ray(0, base + 0.1, 0, 0, -1, 0), 10, newCastHit())).toThrow(/^SURFACE_CAST_INSIDE: /);
    expect(() => surface.cast(ray(27.9, 30, 0, 1, 0, 0), 10, newCastHit())).toThrow(/^SURFACE_CAST_INSIDE: /);
  });

  test("from deep in the post, past where its bark is searched for, along +x toward its side: inside", () => {
    // Codex's case (board task 389b1076, 21:02): (0, 40, 0) is > 84 from every face of the wide post,
    // past the 56 a search reaches (HASH_CELL at SCALE), and is read deep in the wood by its column's crossings
    const wide = new Ground(new TreeLayout([tree(standTree(buildScan("wide", boxMesh(-0.2, 0.2, -0.2, 0.4, -0.2, 0.2)), SCALE, 0))]));
    const wideSurface = new Surface(wide);
    expect(wide.trees.woodGap(0, 40, 0)).toBe(-Infinity);
    expect(() => wideSurface.cast(ray(0, 40, 0, 1, 0, 0), 40, newCastHit())).toThrow("SURFACE_CAST_INSIDE: the ray from (0, 40, 0) starts inside the ground");
  });

  test("from deep in the post straight down, meeting the soil under it and never its bark: still inside", () => {
    // Codex's case (board task 389b1076, 21:13): down from (0, 40, 0) the ray stays deep inside the
    // wide post until it meets the soil inside it, so no trace along it ever comes near the bark
    const wide = new Ground(new TreeLayout([tree(standTree(buildScan("wide", boxMesh(-0.2, 0.2, -0.2, 0.4, -0.2, 0.2)), SCALE, 0))]));
    expect(() => new Surface(wide).cast(ray(0, 40, 0, 0, -1, 0), 60, newCastHit())).toThrow("SURFACE_CAST_INSIDE: the ray from (0, 40, 0) starts inside the ground");
  });

  test("reaching past half the world in plan, though a stone or the bark it starts on is entered first", () => {
    // Codex's review of 02:05: the domain is the ray's reach, not where it happens to stop. Down an
    // eighth of a unit across for each unit down onto a stone's top half a unit under it, reaching
    // 8008 along: 1001 in plan; 8000, exactly 1000, is answered
    const { surface: s, ground: g } = stony(), top = g.stones.stoneTop(0, 0);
    expect(() => s.cast(ray(0, top + 0.5, 0, 0.125, -1, 0), 8008, newCastHit()))
      .toThrow("WOOD_ENTRY_PAST_HALF_WORLD: a ray reaching 8008 along (0.125, -1, 0) runs 1001 in plan, past half the world's 1000");
    expect(entered(s, ray(0, top + 0.5, 0, 0.125, -1, 0), 8000, newCastHit()).kind).toBe(SurfaceKind.Stone);
    // from within CAST_TOLERANCE of the post's side, up and out along a direction of length 2 in plan
    const side = ground.trees.woodNearest(28.3, 30, 0, 5, null, newBarkHit()).x;
    expect(() => surface.cast(ray(side + 5e-10, 30, 0, 2, 1, 0), 500.5, newCastHit()))
      .toThrow("WOOD_ENTRY_PAST_HALF_WORLD: a ray reaching 500.5 along (2, 1, 0) runs 1001 in plan, past half the world's 1000");
  });

  test("entering nothing within its reach: up into the sky, or down short of the soil", () => {
    // a miss is an answer, not a refusal (claim ec5f45e6, upheld): null, nothing left in out read as a hit
    expect(surface.cast(ray(100, 5, 0, 0, 1, 0), 10, newCastHit())).toBeNull();
    expect(surface.cast(ray(100, terrainHeight(100, 0) + 2, 0, 0, -1, 0), 1.5, newCastHit())).toBeNull();
  });

  test("grazing the soil: level along x at a crest's height, entered where it first comes within the tolerance", () => {
    // claim eac29896, upheld: a ray level at the crest plus 1e-10 comes within CAST_TOLERANCE of the
    // soil just short of the crest, so it has an entry, there and no later than the crest itself
    const y = terrainHeight(crest, 0) + 1e-10, open = new Surface(new Ground(new TreeLayout([])));
    const r = ray(crest - 1, y, 0, 1, 0, 0), hit = entered(open, r, 2, newCastHit());
    expect(hit.kind).toBe(SurfaceKind.Soil);
    // the walk's first point within the tolerance, to within the rounding of a gap read at 1e-9 where
    // the gap changes by some 1e-5 a unit (the soil's bend at the crest times the distance from it)
    expect(hit.t).toBeGreaterThanOrEqual(firstWithin(r, 2, 1e-9) - 1e-9);
    expect(hit.t).toBeLessThanOrEqual(1);
    expect(gapAt(r, hit.t)).toBeLessThanOrEqual(1e-9 + 1e-15);
  });

  test("skimming a crest all but flat along it, within a hair of the tolerance, the trace runs out of steps and is refused", () => {
    // claim eac29896, upheld: a ray tangent to the soil where it hardly bends along the ray closes on
    // it slowest of all, the bend's step and the slope's both short, for more than CAST_STEPS of them.
    // Found by search; the walk finds it nowhere more than 1e-10 over the tolerance nor 1e-14 under it,
    // so whether it enters is rounding's to say, and the refusal claims only the steps run out
    const r = ray(-147.64348781885408, 0.1160375163053225, 979.9796676222544, 0.14425589935504687, 0.0332404380427787, 0.9889819557403414);
    let least = Infinity;
    for (let n = 0; n <= 20000; n++) least = Math.min(least, gapAt(r, n * 1e-4));
    expect(least).toBeGreaterThan(1e-9 - 1e-14);
    expect(least).toBeLessThan(1e-9 + 1e-10);
    const open = new Surface(new Ground(new TreeLayout([])));
    expect(() => open.cast(r, 2, newCastHit())).toThrow(`SURFACE_CAST_UNCONVERGED: the ray from (${String(r.origin.x)}, ${String(r.origin.y)}, ${String(r.origin.z)}) along (${String(r.direction.x)}, ${String(r.direction.y)}, ${String(r.direction.z)}) still short of the soil after ${String(CAST_STEPS)} steps`);
  });
});

describe("skimming the soil", () => {
  test("a foot's drop beside a trunk, all but level with the soil: entered where it first comes within the tolerance", () => {
    // board task 389b1076: thrown SURFACE_CAST_UNCONVERGED, more than CAST_STEPS steps of TERRAIN_SLOPE
    // alone, in the real game's climbing walk straight ahead from the start (scratch on the climb tree,
    // 2026-11-29); the soil is all that ray meets within its reach
    const r = ray(-42.82105015322903, 0.14326939246860854, 16.578047707287265, -0.06414518999869884, -0.04177196433633601, 0.9970659444567918);
    const hit = entered(new Surface(new Ground(new TreeLayout([]))), r, 1, newCastHit());
    expect(hit.kind).toBe(SurfaceKind.Soil);
    const from = firstWithin(r, 1, 1e-9), to = firstWithin(r, 1, 0);
    expect(to).toBeLessThan(1);
    expect(hit.t).toBeGreaterThanOrEqual(from - 1e-12);
    expect(hit.t).toBeLessThanOrEqual(to + 1e-12);
    expect(hit.y).toBe(terrainHeight(hit.x, hit.z));
  });

  test("over generated rays all but tangent to the soil, a millionth to a thousandth over or under it: the entry the walk finds, or none", () => {
    // each ray touches the soil at a point along a heading its slope there is read at by hand, lifted
    // or sunk there by 1e-6 to 1e-3, from a unit back to a unit on; one starting inside is not drawn
    const surface = new Surface(new Ground(new TreeLayout([]))), rnd = seededRandom(1129), hit = newCastHit();
    let entries = 0, misses = 0;
    for (let n = 0; n < 400; n++) {
      const x = (rnd() - 0.5) * 1800, z = (rnd() - 0.5) * 1800, heading = rnd() * 2 * Math.PI;
      const c = Math.cos(heading), s = Math.sin(heading), [sx, sz] = slope(x, z), dy = sx * c + sz * s;
      const lift = (n % 2 === 0 ? 1 : -1) * 1e-6 * 10 ** (3 * rnd()), r = ray(x - c, terrainHeight(x, z) + lift - dy, z - s, c, dy, s);
      if (gapAt(r, 0) <= 1e-3) continue;
      const to = firstWithin(r, 2, 0), within = firstWithin(r, 2, 1e-9), got = surface.cast(r, 2, hit);
      if (to === Infinity) {
        // never under the soil: no entry, unless it comes within the tolerance over it
        if (got !== null) expect([got.t >= within - 1e-12, gapAt(r, got.t) <= 1e-9 + 1e-15]).toStrictEqual([true, true]);
        misses++;
      } else {
        if (got === null) throw new Error(`CAST_MISSED: ray ${String(n)} enters the soil at ${String(to)}`);
        expect(got.t).toBeGreaterThanOrEqual(within - 1e-12);
        expect(got.t).toBeLessThanOrEqual(to + 1e-12);
        entries++;
      }
    }
    expect(entries).toBeGreaterThan(50);
    expect(misses).toBeGreaterThan(50);
  });
});

describe("the first entry, however far the ray reaches", () => {
  test("a post's face before a soil graze: Codex's case, the same entry as far as 0.75 and 2", () => {
    // board task 389b1076, 21:02: the post's -x face 0.5 along the crest-grazing ray, whose soil entry
    // just short of the crest (the grazing test above) lies past it
    const at = { i: 0, j: 0, x: crest - 0.5 + 28, y: 0, z: 0, shape: standTree(mushroom(), SCALE, 0) };
    const surface = new Surface(new Ground(new TreeLayout([at]))), y = terrainHeight(crest, 0) + 1e-10;
    for (const far of [0.75, 2]) {
      const hit = entered(surface, ray(crest - 1, y, 0, 1, 0, 0), far, newCastHit());
      expect(hit.kind).toBe(SurfaceKind.Bark);
      expect(near([hit.t, hit.nx, hit.ny, hit.nz], [0.5, -1, 0, 0], MESH)).toBe(true);
    }
  });

  test("a stone's side before a soil graze: the stone's entry, the graze past it never traced", () => {
    // the crest-grazing ray with the plateau set on the soil 0.5 short of the crest: its top, 0.15 over
    // soil within a few hundredths of the crest's, stands over the ray, and its side 0.7 short of the
    // crest is met some 0.3 along
    const ground = new Ground(new TreeLayout([])), y = terrainHeight(crest, 0) + 1e-10;
    ground.stones.add(stoneShape(plateau, R), crest - 0.5, terrainHeight(crest - 0.5, 0), 0);
    expect(ground.stones.stoneTop(crest - 0.5, 0)).toBeGreaterThan(y + 0.1);
    const hit = entered(new Surface(ground), ray(crest - 1, y, 0, 1, 0, 0), 2, newCastHit());
    expect(hit.kind).toBe(SurfaceKind.Stone);
    expect(Math.abs(hit.t - 0.3)).toBeLessThan(0.05);
  });

  test("the soil before a graze along a buried box's side: the soil's entry, the graze under it never traced", () => {
    // a box buried wholly under the soil (scan y -5 to -1 cm, so 28 to 5.6 units down at SCALE), its +x
    // face 28 out; a ray down 5e-9 off that face from 1 over the soil meets the soil some 1 along, and
    // would graze the face only from 5.6 down
    const buried = buildScan("buried", boxMesh(-0.05, 0.05, -0.05, -0.01, -0.05, 0.05));
    const ground = new Ground(new TreeLayout([tree(standTree(buried, SCALE, 0))]));
    const face = ground.trees.woodNearest(28.3, -10, 0, 5, null, newBarkHit()).x, top = terrainHeight(face, 0) + 1;
    const hit = entered(new Surface(ground), ray(face + 5e-9, top, 0, 0, -1, 0), 20, newCastHit());
    expect(hit.kind).toBe(SurfaceKind.Soil);
    expect(Math.abs(hit.t - 1)).toBeLessThan(1e-9);
  });

  test("over generated rays round a mushroom and a stone: past its entry a ray finds the same, short of it nothing", () => {
    // rays down from over the cap onto its top or the soil, rays down onto the stone from up to 3 over
    // its middle 0.3, and rays up from under the cap onto its underside or the post's side, each going
    // no more than 4 across before the underside
    const ground = new Ground(new TreeLayout([tree(standTree(mushroom(), SCALE, 0))]));
    ground.stones.add(stoneShape(plateau, R), 70, terrainHeight(70, 0), 0);
    const surface = new Surface(ground), rnd = seededRandom(1128), hit = newCastHit(), again = newCastHit();
    const kinds = new Set<SurfaceKind>();
    for (let n = 0; n < 300; n++) {
      const heading = rnd() * 2 * Math.PI, c = Math.cos(heading), s = Math.sin(heading);
      let r: THREE.Ray;
      if (n % 3 === 0) {
        // from up to 130 over the soil, landing within half the world in plan (woodEntry's reach)
        const x = (rnd() - 0.5) * 160, z = (rnd() - 0.5) * 160, dy = -(0.2 + rnd() * 0.8), plan = rnd() * Math.min(2, -7 * dy);
        r = ray(x, 115 + rnd() * 15, z, plan * c, dy, plan * s);
      } else if (n % 3 === 1) {
        const lift = 0.2 + rnd() * 2.8;
        r = ray(70 + (rnd() - 0.5) * 0.3, ground.stones.stoneTop(70, 0) + lift, (rnd() - 0.5) * 0.3, 0.1 * c, -1, 0.1 * s);
      } else {
        // the post is square, 28 either side: under the cap and off it, from 30 to 50 out along x or z
        const out = (rnd() < 0.5 ? -1 : 1) * (30 + rnd() * 20), across = (rnd() * 2 - 1) * Math.abs(out);
        const [x, z] = rnd() < 0.5 ? [out, across] : [across, out], y = 5 + rnd() * 75, dy = 0.3 + rnd() * 0.7;
        const plan = rnd() * Math.min(1, (4 * dy) / (84 - y));
        r = ray(x, y, z, plan * c, dy, plan * s);
      }
      // as far as 1000 along, within half the world in plan, a unit short of it for the rounding
      const reach = Math.min(1000, (WORLD_HALF - 1) / Math.hypot(r.direction.x, r.direction.z));
      entered(surface, r, reach, hit);
      kinds.add(hit.kind);
      for (const far of [hit.t * 1.0001 + 1e-6, hit.t + 1, reach]) {
        entered(surface, r, far, again);
        expect([again.t, again.kind, again.x, again.y, again.z, again.nx, again.ny, again.nz]).toStrictEqual([hit.t, hit.kind, hit.x, hit.y, hit.z, hit.nx, hit.ny, hit.nz]);
      }
      // short of its entry the ray enters nothing (claim 31aede9d, upheld)
      expect(surface.cast(r, hit.t * 0.999, again)).toBeNull();
    }
    expect([...kinds].sort()).toStrictEqual([SurfaceKind.Bark, SurfaceKind.Soil, SurfaceKind.Stone].sort());
  });
});
