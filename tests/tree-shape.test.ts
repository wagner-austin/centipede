/**
 * The tree's authoritative shape (src/tree-shape.ts) over meshes worked by hand (tests/tree-fixtures.ts):
 * enclosing what the soil cannot reach, the contact grids a box and a ramp give, the walkable top, the
 * signed nearest wall, the start's stand-off and the signed distance to the bark against a brute-force
 * search over every triangle. The nearest marked square is tests/tree-shape.marks.test.ts's.
 */
import { beforeEach, describe, expect, test } from "vitest";
import { NONE } from "../src/grid.js";
import { box, boxMesh, cellOf, isBark, isWall, ramp, ridgeMesh, wedgeMesh } from "./tree-fixtures.js";
import { barkGap, barkNearest, newBarkHit } from "../src/bark-nearest.js";
import {
  CONTACT_CAP, GRID_MARGIN, GRID_RES, HASH_CELL, METRE, ROOT_SLOPE_MAX, START_CLEAR, WOOD_REACH, barkTop, buildScan, columnMarks, enclose, fromScan, nearestWall,
  newWallHit, standOff, standTree, type ScanModel, type TreeShape,
} from "../src/tree-shape.js";
import { held } from "../src/util.js";
import { seededRandom } from "../src/world/random.js";

// the box and the ramp, built afresh for each case (tests/tree-fixtures.ts says why)
let BOX: ScanModel, RAMP: ScanModel;
beforeEach(() => { BOX = box(); RAMP = ramp(); });

describe("the shape's sizes", () => {
  test("are the plan's: a unit is 0.75 cm, the start keeps every tree's bark 25 units off, and the wood's gap is read within WOOD_REACH of scan", () => {
    // docs/plans/trees.md, Scale: the centipede sets 1 unit at 0.75 cm, so 400/3 units to the metre
    expect(METRE).toBe(400 / 3);
    // docs/plans/trees.md, Placement (revision 5): "every cell of its bark 25 units from the starting body"
    expect(START_CLEAR).toBe(25);
    // WOOD_REACH is chosen: 12 cm of scan (6.08 to 7.68 units drawn, past feeler reach at smaller sapling scale),
    // while HASH_CELL (2 cm) sets the finer triangle-hash cell size.
    expect(HASH_CELL).toBe(0.02);
    expect(WOOD_REACH).toBe(0.12);
    const s = standTree(BOX, 1, 0), near = WOOD_REACH - 0.0005, far = WOOD_REACH + 0.0005;
    expect(barkGap(s, (0.05 + near) * METRE, 0.1 * METRE, 0)).toBeCloseTo(near * METRE, 6);
    expect(barkGap(s, (0.05 + far) * METRE, 0.1 * METRE, 0)).toBe(Infinity);
  });
});

/**
 * The cells no foot reaches from the grid's edge, worked the slow way: the open soil beyond the edge
 * grows into each non-wall cell beside it or beside soil already reached, over and over until it grows no
 * more. 1 where a cell is wall or unreached.
 */
function unreached(wall: Uint8Array, n: number): number[] {
  const soil = new Uint8Array(n * n);
  for (let grew = true; grew;) {
    grew = false;
    for (let k = 0; k < n * n; k++) {
      const i = k % n, j = Math.floor(k / n);
      if (held(wall[k], k, wall.length) === 1 || held(soil[k], k, soil.length) === 1) continue;
      const besideSoil = [[i - 1, j], [i + 1, j], [i, j - 1], [i, j + 1]].some(([a, b]) =>
        a === undefined || b === undefined || a < 0 || b < 0 || a >= n || b >= n || held(soil[b * n + a], b * n + a, soil.length) === 1);
      if (besideSoil) { soil[k] = 1; grew = true; }
    }
  }
  return [...soil].map((s, k) => (s === 1 ? 0 : 1) | held(wall[k], k, wall.length));
}

describe("enclosing", () => {
  test("walls and barks every cell the edge's soil cannot reach, as the slow reference finds, for random masks", () => {
    const rng = seededRandom(53);
    let enclosed = 0;
    for (let c = 0; c < 400; c++) {
      const n = 1 + Math.floor(rng() * 14), density = 0.25 + rng() * 0.4;
      const wall = Uint8Array.from({ length: n * n }, () => (rng() < density ? 1 : 0));
      const bark = Uint8Array.from(wall, (w) => (w === 1 || rng() < 0.2 ? 1 : 0)), barkBefore = [...bark];
      const want = unreached(wall, n), walls = [...wall].reduce((a, b) => a + b, 0);
      enclose(bark, wall, n);
      expect([...wall]).toStrictEqual(want);
      expect([...bark]).toStrictEqual(barkBefore.map((b, k) => b | held(want[k], k, want.length)));
      enclosed += want.reduce((a, b) => a + b, 0) - walls;
    }
    // the masks did hold pockets the soil could not reach
    expect(enclosed).toBeGreaterThan(100);
  });

  // 7 x 7, a wall ring round the middle cell (3, 3)
  const ring = (): { bark: Uint8Array; wall: Uint8Array } => {
    const wall = new Uint8Array(49);
    for (let j = 2; j <= 4; j++) for (let i = 2; i <= 4; i++) if (i !== 3 || j !== 3) wall[j * 7 + i] = 1;
    return { bark: Uint8Array.from(wall), wall };
  };

  test("makes the hollow of a closed ring bark and wall, and leaves the soil round it alone", () => {
    const { bark, wall } = ring();
    enclose(bark, wall, 7);
    expect(held(wall[24], 24, wall.length)).toBe(1);
    expect(held(bark[24], 24, bark.length)).toBe(1);
    expect([...wall].reduce((a, b) => a + b, 0)).toBe(9);
    expect(held(wall[0], 0, wall.length)).toBe(0);
    expect(held(bark[1], 1, bark.length)).toBe(0);
  });

  test("leaves a hollow open by an edge-neighbour gap as floor, and steps only between edge neighbours", () => {
    const open = ring();
    open.wall[2 * 7 + 3] = 0;
    enclose(open.bark, open.wall, 7);
    expect(held(open.wall[24], 24, open.wall.length)).toBe(0);
    // a missing corner leaves the middle reachable only diagonally: still enclosed
    const corner = ring();
    corner.wall[2 * 7 + 2] = 0;
    enclose(corner.bark, corner.wall, 7);
    expect(held(corner.wall[24], 24, corner.wall.length)).toBe(1);
    expect(held(corner.wall[2 * 7 + 2], 2 * 7 + 2, corner.wall.length)).toBe(0);
  });

  test("seeds from all four edges, whichever side the soil touches", () => {
    // a wall across the grid one cell in from each edge in turn: the strip beyond it reaches its own edge
    for (const [a, b] of [[1, 0], [5, 0], [1, 1], [5, 1]] as const) {
      const wall = new Uint8Array(49);
      for (let q = 0; q < 7; q++) wall[b === 0 ? q * 7 + a : a * 7 + q] = 1;
      const bark = Uint8Array.from(wall);
      enclose(bark, wall, 7);
      expect([...wall].reduce((x, y) => x + y, 0)).toBe(7);
    }
    // a 1 x 1 grid of soil is its own edge
    const one = new Uint8Array(1);
    enclose(new Uint8Array(1), one, 1);
    expect(held(one[0], 0, one.length)).toBe(0);
  });
});

describe("a scan's contact grids", () => {
  test("of a tall box: wall over its whole outline and hollow, soil a cell outside it, the grid round it by its margin", () => {
    // the grid's corner is the low bark's least x or z less GRID_MARGIN
    const span = 0.05 + GRID_MARGIN;
    expect(BOX.ox).toBeCloseTo(-span, 6);
    expect(BOX.oz).toBeCloseTo(-span, 6);
    expect(BOX.ox + BOX.n * GRID_RES).toBeGreaterThanOrEqual(span - 1e-6);
    // wall over the outline and hollow: no floor, each cell a wall
    for (const [u, v] of [[0, 0], [0.045, 0.045], [-0.045, 0.01], [0.049, -0.049]] as const) {
      const k = cellOf(BOX, u, v);
      expect(held(BOX.floor[k], k, BOX.floor.length)).toBe(NONE);
      expect(isWall(BOX, k)).toBe(true);
    }
    // soil a cell outside: no floor either (the soil is the ground's), no wall and no bark
    for (const [u, v] of [[0.065, 0], [0, -0.065], [0.1, 0.1], [-0.065, 0.065]] as const) {
      const k = cellOf(BOX, u, v);
      expect(held(BOX.floor[k], k, BOX.floor.length)).toBe(NONE);
      expect(isWall(BOX, k)).toBe(false);
      expect(isBark(BOX, k)).toBe(false);
    }
    // its footprint is its corner's distance from the foot, within a cell's half-diagonal
    expect(BOX.footprint).toBeCloseTo(Math.hypot(0.05, 0.05), 1);
    expect(Math.abs(BOX.footprint - Math.hypot(0.05, 0.05))).toBeLessThan(GRID_RES);
    // its grid's reach is the corner of the square GRID_MARGIN out from the box's own, within a cell
    expect(Math.abs(BOX.ground - Math.hypot(span, span))).toBeLessThan(GRID_RES * Math.SQRT2);
    expect([...BOX.lo]).toStrictEqual([-0.05, -0.01, -0.05].map(Math.fround));
    expect([...BOX.hi]).toStrictEqual([0.05, 0.2, 0.05].map(Math.fround));
  });

  test("of a box off its foot: the footprint is the centre of its farthest bark cell from the foot, along x and z alike", () => {
    // the box [-0.03, 0.055] x [-0.03, 0.055] in plan: the grid starts at -0.03 - GRID_MARGIN = -0.53,
    // so its +x and +z sides fall mid-way into cell 58, [0.05, 0.06), centred on 0.055, and no edge
    // reaches cell 59. Its farthest bark cell is centred on (0.055, 0.055)
    const s = buildScan("offset", boxMesh(-0.03, 0.055, -0.01, 0.2, -0.03, 0.055));
    expect(s.footprint).toBeCloseTo(Math.hypot(0.055, 0.055), 7);
    // the grid runs GRID_MARGIN past the box: ceil((0.055 + 0.5 + 0.53) / 0.01) = ceil(108.5) = 109 cells,
    // so its far corner is (-0.53 + 1.09, -0.53 + 1.09) = (0.56, 0.56), the farthest of its four from the foot
    const far = Math.fround(-0.03) - GRID_MARGIN + Math.ceil((Math.fround(0.055) + GRID_MARGIN - (Math.fround(-0.03) - GRID_MARGIN)) / GRID_RES) * GRID_RES;
    expect(s.ground).toBeCloseTo(Math.hypot(far, far), 7);
  });

  test("give each triangle its unit face normal, pointing out of the solid", () => {
    const tris = BOX.mesh.indices.length / 3;
    expect(BOX.normals.length).toBe(tris * 3);
    for (let t = 0; t < tris; t++) {
      const n = [0, 1, 2].map(a => held(BOX.normals[t * 3 + a], t * 3 + a, BOX.normals.length));
      expect(Math.hypot(...n)).toBeCloseTo(1, 6);
      // a box face's normal is an axis; the face's centre lies that way from the box's middle (0, 0.095, 0)
      const ix = [0, 1, 2].map(c => held(BOX.mesh.indices[t * 3 + c], t * 3 + c, BOX.mesh.indices.length));
      const mid = [0, 1, 2].map(a => ix.reduce((s, v) => s + held(BOX.mesh.positions[v * 3 + a], v * 3 + a, BOX.mesh.positions.length), 0) / 3 - (a === 1 ? 0.095 : 0));
      expect(held(n[0], 0, n.length) * held(mid[0], 0, mid.length) + held(n[1], 1, n.length) * held(mid[1], 1, mid.length) + held(n[2], 2, n.length) * held(mid[2], 2, mid.length)).toBeGreaterThan(0);
    }
  });

  test("of a ramp under ROOT_SLOPE_MAX: its top is floor at its height, its upright back is wall", () => {
    // the ramp rises 0.2 a metre from u 0.02; a cell's top is its highest corner, half a cell up the slope
    for (const u of [0.03, 0.05, 0.07, 0.09, 0.11]) {
      const h = held(RAMP.floor[cellOf(RAMP, u, 0)], cellOf(RAMP, u, 0), RAMP.floor.length), centre = 0.2 * (Math.floor((u - RAMP.ox) / GRID_RES) * GRID_RES + RAMP.ox + GRID_RES / 2 - 0.02);
      expect(h).toBeGreaterThan(0);
      expect(Math.abs(h - centre)).toBeLessThanOrEqual(0.2 * GRID_RES / 2 + 1e-6);
    }
    // its last cell meets the 2 cm drop at its back, and is wall; past the drop and before its foot, soil
    const back = cellOf(RAMP, 0.1195, 0);
    expect(held(RAMP.floor[back], back, RAMP.floor.length)).toBe(NONE);
    expect(isWall(RAMP, back)).toBe(true);
    for (const u of [0.125, 0.0]) {
      const k = cellOf(RAMP, u, 0);
      expect(held(RAMP.floor[k], k, RAMP.floor.length)).toBe(NONE);
      expect(isWall(RAMP, k)).toBe(false);
    }
  });

  test("of bark running on under the foot's soil: floor at its own height there, below the foot", () => {
    // a ridge 3 cm either side of its crest at the soil, flanks 0.2, running on down to 1 cm under it,
    // 8 cm out: 2 cm past the soil line, a cell's top is its centre's height, 0.2 x (0.03 - |v|) < 0
    const ridge = buildScan("ridge", ridgeMesh(-0.05, 0.05, 0.03, 0.2, -0.01));
    for (const v of [0.035, 0.045, 0.06, -0.05]) {
      const k = cellOf(ridge, 0, v), centre = ridge.oz + (Math.floor((v - ridge.oz) / GRID_RES) + 0.5) * GRID_RES;
      expect(held(ridge.floor[k], k, ridge.floor.length)).toBeCloseTo(0.2 * (0.03 - Math.abs(centre)), 6);
      expect(held(ridge.floor[k], k, ridge.floor.length)).toBeLessThan(0);
    }
    // past the flank's foot, 8 cm out, the soil
    expect(held(ridge.floor[cellOf(ridge, 0, 0.085)], cellOf(ridge, 0, 0.085), ridge.floor.length)).toBe(NONE);
    // and a tree of it reads that bark below its foot, so the ground stands a foot on whichever is higher
    const tree = standTree(ridge, 1, 0);
    expect(barkTop(tree, 0, 0.045 * METRE)).toBeCloseTo(0.2 * (0.03 - 0.045) * METRE, 1);
  });

  test("judge a slope by its steepest direction, not along the grid's axes: a ramp turned 45 degrees", () => {
    // a ramp rising along the diagonal shows each axis only 1/sqrt 2 of its slope: 0.42 is 0.297 a step
    // along each axis, under 0.36, yet the bark is steeper than ROOT_SLOPE_MAX
    const turned = (slope: number): ScanModel => {
      const flat = wedgeMesh(0.02, 0.12, 0.1 * slope, -0.03, 0.03, -0.01), c = Math.SQRT1_2;
      const positions = Float32Array.from(flat.positions, (q, a) => {
        const v = Math.floor(a / 3) * 3, x = held(flat.positions[v], v, flat.positions.length), z = held(flat.positions[v + 2], v + 2, flat.positions.length);
        return a % 3 === 0 ? c * x - c * z : a % 3 === 2 ? c * x + c * z : q;
      });
      return buildScan(`turned ${slope}`, { ...flat, positions });
    };
    // the middle of the ramp's top, 7 cm along it
    const middle = (m: ScanModel): number => held(m.floor[cellOf(m, 0.07 * Math.SQRT1_2, 0.07 * Math.SQRT1_2)], cellOf(m, 0.07 * Math.SQRT1_2, 0.07 * Math.SQRT1_2), m.floor.length);
    for (const slope of [0.38, 0.42, 0.48]) expect(middle(turned(slope))).toBe(NONE);
    for (const slope of [0.3, 0.34]) expect(middle(turned(slope))).toBeGreaterThan(0);
  });

  test("make bark steeper than ROOT_SLOPE_MAX wall, and bark above CONTACT_CAP wall however gentle", () => {
    // 0.5 a metre, steeper than 0.36
    expect(ROOT_SLOPE_MAX).toBe(0.36);
    const steep = buildScan("steep", wedgeMesh(0.02, 0.06, 0.02, -0.03, 0.03, -0.01));
    for (const u of [0.03, 0.04, 0.05]) expect(held(steep.floor[cellOf(steep, u, 0)], cellOf(steep, u, 0), steep.floor.length)).toBe(NONE);
    // 0.2 a metre rising to 0.1, past the cap at 0.075 (u 0.395), the cap a float32 like the mesh
    expect(CONTACT_CAP).toBe(Math.fround(0.075));
    const tall = buildScan("tall", wedgeMesh(0.02, 0.52, 0.1, -0.03, 0.03, -0.01));
    expect(held(tall.floor[cellOf(tall, 0.3, 0)], cellOf(tall, 0.3, 0), tall.floor.length)).toBeGreaterThan(0);
    expect(held(tall.floor[cellOf(tall, 0.38, 0)], cellOf(tall, 0.38, 0), tall.floor.length)).toBeGreaterThan(0);
    for (const u of [0.41, 0.45, 0.5]) expect(held(tall.floor[cellOf(tall, u, 0)], cellOf(tall, u, 0), tall.floor.length)).toBe(NONE);
  });
});

describe("a tree stood from a scan", () => {
  test("scales by scale x METRE and turns its scan's (u, v) counter-clockwise about the foot", () => {
    const s = standTree(BOX, 2, Math.PI / 2);
    expect(s.k).toBe(2 * METRE);
    expect(s.footprint).toBe(BOX.footprint * 2 * METRE);
    expect(s.ground).toBe(BOX.ground * 2 * METRE);
    // u along +x turned a quarter: to +z
    const p = fromScan(s, 1, 0.5, 0, { x: 0, y: 0, z: 0 });
    expect(p.x).toBeCloseTo(0, 9);
    expect(p.y).toBe(METRE);
    expect(p.z).toBeCloseTo(2 * METRE, 9);
    const q = fromScan(standTree(BOX, 1, Math.PI / 6), 0, 0, 1, { x: 0, y: 0, z: 0 });
    expect(q.x).toBeCloseTo(-Math.sin(Math.PI / 6) * METRE, 9);
    expect(q.z).toBeCloseTo(Math.cos(Math.PI / 6) * METRE, 9);
  });

  test("answers its walkable top the same at any turn and in proportion at any scale", () => {
    const rng = seededRandom(5), flat = standTree(RAMP, 1, 0);
    for (let c = 0; c < 200; c++) {
      const scale = 1 + rng() * 4, turn = rng() * 2 * Math.PI, s = standTree(RAMP, scale, turn);
      const x = (0.025 + rng() * 0.09) * METRE, z = (rng() - 0.5) * 0.05 * METRE;
      const w = fromScan(s, x / METRE, 0, z / METRE, { x: 0, y: 0, z: 0 });
      expect(barkTop(s, w.x, w.z)).toBeCloseTo(scale * barkTop(flat, x, z), 6);
    }
  });

  test("has no walkable top on the soil, on a wall, or right beside a wall, where a foot stands on the soil", () => {
    const s = standTree(BOX, 1, 0);
    expect(barkTop(standTree(RAMP, 1, 0), 0.07 * METRE, 0)).toBeCloseTo(0.01 * METRE, 1);
    expect(barkTop(s, 0.2 * METRE, 0)).toBe(-Infinity);
    expect(barkTop(s, 0, 0)).toBe(-Infinity);
    // half a cell to a cell and a half outside the box's wall: bilinear sampling reads the wall's cells
    for (const off of [0.5, 0.8, 1.2, 1.5]) expect(barkTop(s, (0.05 + off * GRID_RES) * METRE, 0.01 * METRE)).toBe(-Infinity);
  });
});

describe("the nearest wall", () => {
  const k = METRE;
  let s: TreeShape;
  beforeEach(() => { s = standTree(BOX, 1, 0); });

  test("outside a wall: the distance to the wall's edge, the wall point that far off, and the unit normal toward the point", () => {
    const hit = newWallHit();
    nearestWall(s, 0.1 * k, 0.01 * k, true, hit);
    // the box's wall cells end on the cell grid at its +u face, u 0.05, or up to a cell past it
    expect(hit.dist).toBeLessThanOrEqual(0.05 * k + 1e-9);
    expect(hit.dist).toBeGreaterThanOrEqual((0.05 - GRID_RES) * k - 1e-9);
    expect(hit.nx).toBeCloseTo(1, 12);
    expect(hit.nz).toBeCloseTo(0, 12);
    expect(hit.z).toBeCloseTo(0.01 * k, 9);
    expect(Math.hypot(0.1 * k - hit.x, 0.01 * k - hit.z)).toBeCloseTo(hit.dist, 9);
  });

  test("inside a wall: negative, how far in, its normal toward the nearest free cell, and a push along it by (c - dist) stands c off", () => {
    const rng = seededRandom(17);
    for (let c = 0; c < 200; c++) {
      const u = (rng() - 0.5) * 0.09, v = (rng() - 0.5) * 0.09, hit = newWallHit();
      nearestWall(s, u * k, v * k, true, hit);
      // the nearest soil is past the nearer face, depth in: the wall's edge lies on the cell grid, at the
      // face or up to a cell past it
      const depth = 0.05 - Math.max(Math.abs(u), Math.abs(v));
      expect(-hit.dist).toBeGreaterThanOrEqual(depth * k - 1e-9);
      expect(-hit.dist).toBeLessThanOrEqual((depth + GRID_RES) * k + 1e-9);
      expect(Math.hypot(hit.nx, hit.nz)).toBeCloseTo(1, 9);
      // the wall is the box's solid square of cells, so the way out lies square to its nearer side, and a
      // point pushed out along it stands exactly as far off as it was pushed past the edge
      const clear = 1, out = newWallHit();
      nearestWall(s, u * k + hit.nx * (clear - hit.dist), v * k + hit.nz * (clear - hit.dist), true, out);
      expect(out.dist).toBeCloseTo(clear, 9);
    }
  });

  test("of the whole footprint (not steep): 0 on any bark cell, and the edge distance off it", () => {
    for (const [u, v] of [[0, 0], [0.0441, 0.0441], [-0.0359, 0.0119]] as const) {
      const hit = newWallHit();
      nearestWall(s, u * k, v * k, false, hit);
      expect(hit.dist).toBe(0);
    }
    const hit = newWallHit();
    nearestWall(s, 0.08 * k, 0, false, hit);
    expect(Math.abs(hit.dist - 0.03 * k)).toBeLessThan(GRID_RES * k);
  });

  test("leaves the hit alone off the grid, and where what it holds is nearer", () => {
    const off = newWallHit(), past = (0.05 + GRID_MARGIN + 0.1) * k;
    nearestWall(s, past, 0, true, off);
    expect(off).toStrictEqual(newWallHit());
    nearestWall(s, -past, 0, true, off);
    nearestWall(s, 0, past, true, off);
    nearestWall(s, 0, -past, true, off);
    expect(off.dist).toBe(Infinity);
    const near = { x: 1, z: 2, nx: 0, nz: 1, dist: 0.1 };
    nearestWall(s, 0.1 * k, 0, true, near);
    expect(near).toStrictEqual({ x: 1, z: 2, nx: 0, nz: 1, dist: 0.1 });
    // a wall exactly as near as the one held, another tree's say, leaves the held one
    const own = newWallHit();
    nearestWall(s, 0.1 * k, 0, true, own);
    const tie = { x: 1, z: 2, nx: 0, nz: 1, dist: own.dist };
    nearestWall(s, 0.1 * k, 0, true, tie);
    expect(tie).toStrictEqual({ x: 1, z: 2, nx: 0, nz: 1, dist: own.dist });
  });

  test("finds no wall in a scan that has none, and refuses one that is wall in every cell", () => {
    const n = BOX.n, empty = columnMarks(new Uint8Array(n * n), n), full = columnMarks(new Uint8Array(n * n).fill(1), n);
    const none: ScanModel = { ...BOX, wallMarks: empty };
    const hit = newWallHit();
    nearestWall(standTree(none, 1, 0), 0.1 * k, 0, true, hit);
    expect(hit.dist).toBe(Infinity);
    const all: ScanModel = { ...BOX, wallMarks: full, freeMarks: empty };
    expect(() => nearestWall(standTree(all, 1, 0), 0.1 * k, 0, true, newWallHit())).toThrow("TREE_NO_FREE_CELL: scan box is wall in every cell");
  });
});

describe("the start's stand-off", () => {
  test("is the least distance ahead at which the disc round every bark cell's square clears the point and the line behind it, where the nearest wall reads clear", () => {
    const rng = seededRandom(23);
    for (let c = 0; c < 60; c++) {
      const scale = 1 + rng() * 3, turn = rng() * 2 * Math.PI, heading = rng() * 2 * Math.PI, clear = 1 + rng() * 25, s = standTree(BOX, scale, turn);
      const ahead = standOff(s, heading, clear), fx = Math.sin(heading), fz = Math.cos(heading), cell = GRID_RES * Math.SQRT1_2 * s.k;
      // the worst disc's distance from the ray running back from the point at -ahead along the heading
      const worst = (a: number): number => {
        let least = Infinity;
        for (let q = 0; q < BOX.n * BOX.n; q++) {
          if (!isBark(BOX, q)) continue;
          const p = fromScan(s, BOX.ox + ((q % BOX.n) + 0.5) * GRID_RES, 0, BOX.oz + (Math.floor(q / BOX.n) + 0.5) * GRID_RES, { x: 0, y: 0, z: 0 });
          const along = fx * p.x + fz * p.z + a, off = Math.abs(fz * p.x - fx * p.z);
          least = Math.min(least, (along > 0 ? Math.hypot(along, off) : off) - cell);
        }
        return least;
      };
      expect(worst(ahead)).toBeGreaterThanOrEqual(clear - 1e-6);
      expect(worst(ahead - 0.01)).toBeLessThan(clear);
      // the footprint's nearest wall, read at the point and every 0.1 units back along the line until
      // it is off the contact grid, is at least clear: no square's corner reaches past its disc
      for (let t = 0; t <= 2 * s.ground; t += 0.1) {
        const hit = newWallHit();
        nearestWall(s, -(ahead + t) * fx, -(ahead + t) * fz, false, hit);
        expect(hit.dist).toBeGreaterThanOrEqual(clear - 1e-9);
      }
    }
  });

  test("refuses a scan with no bark near the line", () => {
    // a scrap of bark a metre off along +x, and the heading along +z: 133 units off the line
    const far = buildScan("far", boxMesh(0.99, 1.01, -0.01, 0.01, -0.01, 0.01));
    expect(() => standOff(standTree(far, 1, 0), 0, 25)).toThrow("TREE_NO_BARK: scan far has no bark within 25 of the line");
    // heading along +x toward it: the nearest of its cells is on the line 0.99 m (132 units) ahead, so
    // the foot stands that less the cleared reach behind the point, to within a cell
    const reach = 25 + GRID_RES * Math.SQRT1_2 * METRE;
    expect(Math.abs(standOff(standTree(far, 1, 0), Math.PI / 2, 25) - (reach - 0.99 * METRE))).toBeLessThan(1.5 * GRID_RES * METRE);
  });
});

/** The distance from (u, y, v) to every triangle of a mesh, by sampling each triangle finely: a reference independent of the code's closest point. */
function bruteDistance(m: ScanModel, u: number, y: number, v: number): number {
  let best = Infinity;
  const p = m.mesh.positions, ix = m.mesh.indices, steps = 60;
  for (let t = 0; t < ix.length; t += 3) {
    const index = (k: number): number => held(ix[k], k, ix.length), coord = (k: number): number => held(p[k], k, p.length);
    const a = index(t) * 3, b = index(t + 1) * 3, c = index(t + 2) * 3;
    for (let i = 0; i <= steps; i++) for (let j = 0; i + j <= steps; j++) {
      const s = i / steps, w = j / steps, r = 1 - s - w;
      const x = r * coord(a) + s * coord(b) + w * coord(c), yy = r * coord(a + 1) + s * coord(b + 1) + w * coord(c + 1), z = r * coord(a + 2) + s * coord(b + 2) + w * coord(c + 2);
      best = Math.min(best, Math.hypot(u - x, y - yy, v - z));
    }
  }
  return best;
}

describe("the bark gap", () => {
  test("is the distance to the nearest triangle within HASH_CELL, negative inside the wood; farther, Infinity outside and -Infinity in the wood", () => {
    const s = standTree(BOX, 1, 0), rng = seededRandom(29);
    // the box's faces are 10 or 21 cm across; sampled at 60 steps the reference is within 1.8 mm of the true distance
    for (let c = 0; c < 120; c++) {
      const u = (rng() - 0.5) * 0.16, y = -0.03 + rng() * 0.26, v = (rng() - 0.5) * 0.16;
      const inside = Math.abs(u) < 0.05 && Math.abs(v) < 0.05 && y > -0.01 && y < 0.2;
      const exact = inside
        ? Math.min(0.05 - Math.abs(u), 0.05 - Math.abs(v), y + 0.01, 0.2 - y)
        : Math.hypot(Math.max(Math.abs(u) - 0.05, 0), Math.max(-0.01 - y, 0, y - 0.2), Math.max(Math.abs(v) - 0.05, 0));
      expect(Math.abs(bruteDistance(BOX, u, y, v) - exact)).toBeLessThan(0.0018);
      if (Math.abs(exact - WOOD_REACH) < 1e-4) continue;
      const gap = barkGap(s, u * METRE, y * METRE, v * METRE);
      if (exact > WOOD_REACH) expect(gap).toBe(inside ? -Infinity : Infinity);
      else expect(gap).toBeCloseTo((inside ? -exact : exact) * METRE, 6);
    }
  });

  test("is the same at any turn and in proportion at any scale", () => {
    const rng = seededRandom(31), flat = standTree(BOX, 1, 0);
    for (let c = 0; c < 100; c++) {
      const scale = 1 + rng() * 4, turn = rng() * 2 * Math.PI, s = standTree(BOX, scale, turn);
      const u = (rng() - 0.5) * 0.13, y = rng() * 0.21, v = (rng() - 0.5) * 0.13, w = fromScan(s, u, y, v, { x: 0, y: 0, z: 0 });
      const want = barkGap(flat, u * METRE, y * METRE, v * METRE);
      if (want === Infinity) expect(barkGap(s, w.x, w.y, w.z)).toBe(Infinity);
      else expect(barkGap(s, w.x, w.y, w.z)).toBeCloseTo(scale * want, 6);
    }
  });

  test("is found with the bark point it is measured to, and the way out of the wood from it, at any scale and turn", () => {
    const rng = seededRandom(37), hit = newBarkHit();
    let found = 0, within = 0;
    for (let c = 0; c < 300; c++) {
      const scale = 1 + rng() * 4, turn = rng() * 2 * Math.PI, s = standTree(BOX, scale, turn), k = scale * METRE;
      const p = fromScan(s, (rng() - 0.5) * 0.14, -0.03 + rng() * 0.25, (rng() - 0.5) * 0.14, { x: 0, y: 0, z: 0 });
      barkNearest(s, p.x, p.y, p.z, Infinity, null, hit);
      // with no bark within HASH_CELL the gap is the deep side's, Infinity or -Infinity
      if (hit.gap === Infinity) { expect(Math.abs(barkGap(s, p.x, p.y, p.z))).toBe(Infinity); continue; }
      expect(hit.gap).toBe(barkGap(s, p.x, p.y, p.z));
      found++;
      // the bark point is on the box (10 by 21 by 10 cm, its floor 1 cm under the foot): back in the
      // scan's frame, within every face and on one of them, to the mesh's own float32 precision (half a
      // float32 step at 0.2 m is 7.5e-9)
      const u = (s.cos * hit.x + s.sin * hit.z) / k, y = hit.y / k, v = (-s.sin * hit.x + s.cos * hit.z) / k;
      const off = [Math.abs(u) - 0.05, Math.abs(v) - 0.05, Math.abs(y - 0.095) - 0.105];
      expect(Math.abs(Math.max(...off))).toBeLessThan(7.5e-9);
      // the way out is a unit vector, and the point lies the gap along it from the bark point
      expect(Math.hypot(hit.nx, hit.ny, hit.nz)).toBeCloseTo(1, 9);
      expect([p.x - (hit.x + hit.nx * hit.gap), p.y - (hit.y + hit.ny * hit.gap), p.z - (hit.z + hit.nz * hit.gap)].map(e => Math.abs(e) < 1e-9)).toStrictEqual([true, true, true]);
      if (hit.gap < 0) within++;
    }
    expect([found > 150, within > 20]).toStrictEqual([true, true]);
  });

  test("is found within a reach only where the bark is that near, by the box's exact distance", () => {
    const s = standTree(BOX, 1, 0), rng = seededRandom(39), hit = newBarkHit();
    let near = 0, far = 0;
    for (let c = 0; c < 300; c++) {
      const u = (rng() - 0.5) * 0.14, y = -0.03 + rng() * 0.25, v = (rng() - 0.5) * 0.14, reach = rng() * HASH_CELL * METRE;
      const inside = Math.abs(u) < 0.05 && Math.abs(v) < 0.05 && y > -0.01 && y < 0.2;
      const exact = (inside
        ? Math.min(0.05 - Math.abs(u), 0.05 - Math.abs(v), y + 0.01, 0.2 - y)
        : Math.hypot(Math.max(Math.abs(u) - 0.05, 0), Math.max(-0.01 - y, 0, y - 0.2), Math.max(Math.abs(v) - 0.05, 0))) * METRE;
      if (Math.abs(exact - reach) < 1e-6) continue;
      barkNearest(s, u * METRE, y * METRE, v * METRE, reach, null, hit);
      if (exact > reach) { expect(hit.gap).toBe(Infinity); far++; continue; }
      expect(hit.gap).toBeCloseTo(inside ? -exact : exact, 6);
      near++;
    }
    expect([near > 30, far > 30]).toStrictEqual([true, true]);
  });

  test("on the bark's face is no gap, and the way out is the face's", () => {
    const hit = newBarkHit();
    // to a millionth: the mesh stores 0.05 m in float32 (0.05 + 7.5e-10), so a point at 0.05 m lies
    // 1e-7 units inside the face
    const rounded = (): number[] => [hit.gap, hit.nx, hit.ny, hit.nz].map(q => Math.round(q * 1e6) / 1e6 + 0);
    // a point on the box's +u face at turn 0 and scale 1: no gap, out along +x
    barkNearest(standTree(BOX, 1, 0), 0.05 * METRE, 0.05 * METRE, 0.013 * METRE, Infinity, null, hit);
    expect(rounded()).toStrictEqual([0, 1, 0, 0]);
    // at scale 2 turned a quarter, (0, 0.1, -0.08) m from the foot is the scan's (-0.04, 0.05, 0): 1 cm
    // inside its -u face (2 cm at scale 2), which faces -z once turned
    barkNearest(standTree(BOX, 2, Math.PI / 2), 0, 0.1 * METRE, -0.08 * METRE, Infinity, null, hit);
    expect(rounded()).toStrictEqual([Math.round(-0.02 * METRE * 1e6) / 1e6, 0, 0, -1]);
  });

  test("is Infinity beyond the mesh's bounds by WOOD_REACH on every side", () => {
    const s = standTree(BOX, 1, 0), past = (WOOD_REACH + 0.001) * METRE;
    for (const [x, y, z] of [[0.05, 0.1, 0], [-0.05, 0.1, 0], [0, 0.2, 0], [0, -0.01, 0], [0, 0.1, 0.05], [0, 0.1, -0.05]] as const) {
      const out = [x, y, z].map((q, a) => q * METRE + Math.sign(q === 0 ? 0 : q - (a === 1 ? 0.095 : 0)) * past);
      expect(barkGap(s, held(out[0], 0, out.length), held(out[1], 1, out.length), held(out[2], 2, out.length))).toBe(Infinity);
    }
  });
});
