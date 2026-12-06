/**
 * The layout's two coarse grids (src/tree-layout.ts), which say which trees may answer a query at a
 * point: the ground's, by the square round each tree's contact grid, and the wood's, by the square
 * round each column of its triangle hash. Each is held exact against a reference worked from those
 * squares, and the queries that read them are held to the answers of every tree in the world asked
 * one by one, so a grid may skip a tree only where that tree has nothing to say.
 */
import { beforeEach, describe, expect, test } from "vitest";
import { ROUTES } from "../src/routes.js";
import { ORIGIN_START } from "../src/start.js";
import { WORLD_SIZE, terrainHeight, wrapCoord } from "../src/terrain.js";
import { REACH_CELL, TreeLayout, WOOD_SPAN, placeTrees, type PlacedTree } from "../src/tree-layout.js";
import { barkNearest, newBarkHit, type BarkHit } from "../src/bark-nearest.js";
import { HASH_CELL, WOOD_REACH, barkTop, newWallHit, nearestWall, standTree, type ScanModel, type WallHit } from "../src/tree-shape.js";
import { held } from "../src/util.js";
import { seededRandom } from "../src/world/random.js";
import { box } from "./tree-fixtures.js";

// the world's trees, the layout and the box's scan, made afresh for each case (tests/tree-fixtures.ts says why)
let WORLD: readonly PlacedTree[], LAYOUT: TreeLayout, BOX: ScanModel;
beforeEach(() => { WORLD = placeTrees(0, ORIGIN_START); LAYOUT = new TreeLayout(WORLD); BOX = box(); });

/** (x, z) from tree t's foot, the shortest way round the world. */
const local = (t: PlacedTree, x: number, z: number): [number, number] => [wrapCoord(x - t.x), wrapCoord(z - t.z)];

/**
 * The nearest bark of every tree asked in turn, each from cold (reaching as far as its hash answers),
 * the first of trees exactly as near kept; measured is the work of all their searches.
 */
function everyBark(x: number, y: number, z: number): BarkHit {
  const hit = newBarkHit();
  for (const t of WORLD) {
    const [lx, lz] = local(t, x, z), one = barkNearest(t.shape, lx, y - t.y, lz, Infinity, null, newBarkHit());
    hit.cubes += one.cubes;
    hit.read += one.read;
    hit.measured += one.measured;
    if (Math.abs(one.gap) >= Math.abs(hit.gap)) continue;
    Object.assign(hit, { gap: one.gap, x: x - lx + one.x, y: t.y + one.y, z: z - lz + one.z, nx: one.nx, ny: one.ny, nz: one.nz });
  }
  return hit;
}

/** A hit's answer: how far, where and the way out, without the work it took. */
const answer = (h: BarkHit): number[] => [h.gap, h.x, h.y, h.z, h.nx, h.ny, h.nz];

/** The nearest wall of every tree asked in turn, in the point's own coordinates. */
function everyWall(x: number, z: number, steep: boolean): WallHit {
  const hit = newWallHit();
  for (const t of WORLD) {
    const [lx, lz] = local(t, x, z), before = hit.dist;
    nearestWall(t.shape, lx, lz, steep, hit);
    if (hit.dist < before) { hit.x += x - lx; hit.z += z - lz; }
  }
  return hit;
}

/** Points the queries are asked at: among the limbs, round the trunks' feet and anywhere in the world. */
function points(): [number, number, number][] {
  const rng = seededRandom(61), out: [number, number, number][] = [];
  for (const t of WORLD) {
    const p = t.shape.scan.mesh.positions, s = t.shape, reach = 1.2 * HASH_CELL * s.k;
    for (let q = 0; q < 150; q++) {
      // a vertex of the mesh, turned and scaled to the tree, and a little way off it
      const v = Math.floor(rng() * (p.length / 3)) * 3, vy = v + 1, vz = v + 2;
      const u = held(p[v], v, p.length), w = held(p[vz], vz, p.length), y = held(p[vy], vy, p.length);
      const dx = (s.cos * u - s.sin * w) * s.k, dz = (s.sin * u + s.cos * w) * s.k;
      out.push([t.x + dx + (rng() - 0.5) * 2 * reach, t.y + y * s.k + (rng() - 0.5) * 2 * reach, t.z + dz + (rng() - 0.5) * 2 * reach]);
    }
    for (let q = 0; q < 150; q++) {
      const a = rng() * 2 * Math.PI, d = rng() * s.ground, x = t.x + Math.cos(a) * d, z = t.z + Math.sin(a) * d;
      out.push([x, terrainHeight(x, z) + rng() * 20, z]);
    }
  }
  for (let q = 0; q < 300; q++) out.push([(rng() - 0.5) * WORLD_SIZE, rng() * 300, (rng() - 0.5) * WORLD_SIZE]);
  return out;
}

describe("the layout's grids", () => {
  test("consult no tree for a point on the open floor, 528 units clear of every footprint", () => {
    const open = ROUTES.get("open");
    if (open === undefined) throw new Error("no open route");
    expect(LAYOUT.nearGround(open.x, open.z)).toStrictEqual([]);
    expect(LAYOUT.nearWood(open.x, open.z)).toStrictEqual([]);
  });

  test("leave every query's answer that of every tree asked in turn, among the limbs, by the trunks and anywhere", () => {
    let bark = 0, walls = 0, woodOnly = 0;
    for (const [x, y, z] of points()) {
      const got = LAYOUT.woodNearest(x, y, z, Infinity, null, newBarkHit()), want = everyBark(x, y, z);
      expect(answer(got)).toStrictEqual(answer(want));
      expect([got.cubes <= want.cubes, got.measured <= want.measured]).toStrictEqual([true, true]);
      if (want.gap !== Infinity) bark++;
      for (const steep of [true, false]) {
        const w = LAYOUT.wall(x, z, steep, newWallHit()), r = everyWall(x, z, steep);
        expect([w.dist, w.x, w.z, w.nx, w.nz]).toStrictEqual([r.dist, r.x, r.z, r.nx, r.nz]);
        if (r.dist !== Infinity) walls++;
      }
      const rise = Math.max(0, ...WORLD.map(t => t.y + barkTop(t.shape, ...local(t, x, z)) - terrainHeight(x, z)));
      expect(LAYOUT.rise(x, z)).toBe(rise);
      if (LAYOUT.nearGround(x, z).length < LAYOUT.nearWood(x, z).length) woodOnly++;
    }
    // bark and walls were found, and some points among the limbs are answered by the wood's grid alone
    expect(bark).toBeGreaterThan(300);
    expect(walls).toBeGreaterThan(300);
    expect(woodOnly).toBeGreaterThan(50);
  });

  test("bound each search by the bark found last: the answers of a search from cold, looking up strictly fewer cubes along walks beside the bark", () => {
    const layout = new TreeLayout(WORLD), rng = seededRandom(71);
    let warm = 0, cold = 0, found = 0;
    const ask = (x: number, y: number, z: number): void => {
      const got = layout.woodNearest(x, y, z, Infinity, null, newBarkHit()), want = everyBark(x, y, z);
      expect(answer(got)).toStrictEqual(answer(want));
      expect([got.cubes <= want.cubes, got.measured <= want.measured]).toStrictEqual([true, true]);
      warm += got.cubes; cold += want.cubes;
      if (want.gap !== Infinity) found++;
    };
    for (let w = 0; w < 8; w++) {
      // from a little way off a vertex of a tree's mesh, sixty half-unit steps every way
      const which = w % WORLD.length, t = held(WORLD[which], which, WORLD.length), p = t.shape.scan.mesh.positions, s = t.shape;
      const v = Math.floor(rng() * (p.length / 3)) * 3, vy = v + 1, vz = v + 2;
      const u = held(p[v], v, p.length), q = held(p[vz], vz, p.length), up = held(p[vy], vy, p.length), dir = (): number => rng() - 0.5;
      let x = t.x + (s.cos * u - s.sin * q) * s.k + 6 * dir(), y = t.y + up * s.k + 6 * dir(), z = t.z + (s.sin * u + s.cos * q) * s.k + 6 * dir();
      for (let k = 0; k < 60; k++) {
        const dx = dir(), dy = dir(), dz = dir(), d = Math.hypot(dx, dy, dz) / 0.5;
        x += dx / d; y += dy / d; z += dz / d;
        ask(x, y, z);
      }
      // a point that is not a number finds nothing and leaves the bound as it was, and the same point
      // round the world's wrap, far from the bark found last, is searched from cold
      expect(layout.woodNearest(x, Number.NaN, z, Infinity, null, newBarkHit()).gap).toBe(Infinity);
      ask(x, y, z);
      ask(x + WORLD_SIZE, y, z - WORLD_SIZE);
    }
    expect(found).toBeGreaterThan(300);
    // expanding shells already prune far shells from cold; lastBark narrows the bounding box further
    expect(warm).toBeLessThan(cold);
  });

  test("count as each query's work the sum of its trees' searches, each reaching no farther than the bark found last, from nothing at every query", () => {
    // one hit written by every query, as the game's own are, so work left over from one query would be
    // counted in the next
    const layout = new TreeLayout(WORLD), hit = newBarkHit(), last = { x: Infinity, y: Infinity, z: Infinity };
    let worked = 0;
    for (const [x, y, z] of points().slice(0, 400)) {
      const within = Math.hypot(x - last.x, y - last.y, z - last.z), want = { cubes: 0, read: 0, measured: 0 };
      for (const t of layout.nearWood(x, z)) {
        const [lx, lz] = local(t, x, z), one = barkNearest(t.shape, lx, y - t.y, lz, within, null, newBarkHit());
        want.cubes += one.cubes; want.read += one.read; want.measured += one.measured;
      }
      layout.woodNearest(x, y, z, Infinity, null, hit);
      expect({ cubes: hit.cubes, read: hit.read, measured: hit.measured }).toStrictEqual(want);
      if (want.measured > 0) worked++;
      // its answer is every tree's asked in turn, nothing kept from the query before: the whole answer where
      // bark is found, and where none is the gap alone, Infinity, as the contract promises; that bark bounds the next
      const found = everyBark(x, y, z);
      expect(found.gap === Infinity ? [hit.gap] : answer(hit)).toStrictEqual(found.gap === Infinity ? [Infinity] : answer(found));
      if (found.gap !== Infinity) Object.assign(last, { x: found.x, y: found.y, z: found.z });
    }
    expect(worked).toBeGreaterThan(200);
  });

  test("span WOOD_REACH plus half a hash cube of a column's middle along both scan axes, turned any way", () => {
    expect(WOOD_SPAN).toBeCloseTo((WOOD_REACH + 0.5 * HASH_CELL) * Math.SQRT2, 6);
  });

  test("list no tree for a point that is not a number", () => {
    for (const near of [(x: number, z: number): readonly PlacedTree[] => LAYOUT.nearGround(x, z), (x: number, z: number): readonly PlacedTree[] => LAYOUT.nearWood(x, z)]) {
      expect(near(Number.NaN, 0)).toStrictEqual([]);
      expect(near(0, Number.NaN)).toStrictEqual([]);
      expect(near(0, Number.POSITIVE_INFINITY)).toStrictEqual([]);
      expect(near(Number.NEGATIVE_INFINITY, 0)).toStrictEqual([]);
    }
    expect(LAYOUT.rise(Number.NaN, 0)).toBe(0);
  });

  test("list a tree exactly where a point's coarse cell overlaps its ground's square, or a square round one of its columns, some twin of it", () => {
    // a cell c of side REACH_CELL spans [c, c + 1) cells; a square spans [m - r, m + r], each taken at
    // every twin round the world
    const overlaps = (p: number, m: number, r: number): boolean => {
      const c = Math.floor(p / REACH_CELL);
      return [-WORLD_SIZE, 0, WORLD_SIZE].some(w => Math.floor((m + w - r) / REACH_CELL) <= c && c <= Math.floor((m + w + r) / REACH_CELL));
    };
    // small boxes, some by the wrap edge and some across it
    const boxes = [
      { x: 3.3, z: -41.9, s: 1 }, { x: 987.6, z: 12.2, s: 3 }, { x: -12.4, z: -996.1, s: 8 }, { x: 513.7, z: 611.1, s: 0.5 }, { x: -999.2, z: 998.4, s: 2 },
    ].map(({ x, z, s }, i): PlacedTree => ({ i, j: 0, x, y: 0, z, shape: standTree(BOX, s, 0.4 * i) }));
    const layout = new TreeLayout(boxes);
    const tally = { ground: { listed: 0, unlisted: 0 }, wood: { listed: 0, unlisted: 0 } };
    for (const t of boxes) {
      const s = t.shape, c = s.scan.columns, r = WOOD_SPAN * s.k;
      // each column's middle in the world, turned counter-clockwise by the tree's turn and scaled
      const middles = Array.from({ length: c.length / 2 }, (_, q) => {
        const iu = 2 * q, iw = iu + 1, u = held(c[iu], iu, c.length), w = held(c[iw], iw, c.length);
        return [t.x + (s.cos * u - s.sin * w) * s.k, t.z + (s.sin * u + s.cos * w) * s.k] as const;
      });
      // every half cell over the ground's square and a cell and a half beyond it each way
      const span = s.ground + 1.5 * REACH_CELL;
      for (let dx = -span; dx <= span; dx += REACH_CELL / 2) for (let dz = -span; dz <= span; dz += REACH_CELL / 2) {
        const x = wrapCoord(t.x + dx + 0.3), z = wrapCoord(t.z + dz + 0.7);
        const ground = overlaps(x, t.x, s.ground) && overlaps(z, t.z, s.ground);
        const wood = middles.some(([mx, mz]) => overlaps(x, mx, r) && overlaps(z, mz, r));
        expect(layout.nearGround(x, z).includes(t)).toBe(ground);
        expect(layout.nearWood(x, z).includes(t)).toBe(wood);
        if (ground) tally.ground.listed++; else tally.ground.unlisted++;
        if (wood) tally.wood.listed++; else tally.wood.unlisted++;
      }
    }
    for (const { listed, unlisted } of [tally.ground, tally.wood]) {
      expect(listed).toBeGreaterThan(40);
      expect(unlisted).toBeGreaterThan(100);
    }
  });
});
