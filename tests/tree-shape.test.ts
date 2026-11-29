/**
 * The tree's authoritative shape (src/tree-shape.ts) over meshes worked by hand (tests/tree-fixtures.ts):
 * the nearest-marked sweep against a brute-force search, enclosing what the soil cannot reach, and the
 * contact grids a box and a ramp give.
 */
import { beforeEach, describe, expect, test } from "vitest";
import { NONE } from "../src/grid.js";
import { box, boxMesh, cellOf, ramp, ridgeMesh, wedgeMesh } from "./tree-fixtures.js";
import { CONTACT_CAP, GRID_RES, ROOT_SLOPE_MAX, buildScan, enclose, nearestMarked, type ScanModel } from "../src/tree-shape.js";
import { at } from "../src/util.js";
import { seededRandom } from "../src/world/random.js";

// the box and the ramp, built afresh for each case (tests/tree-fixtures.ts says why)
let BOX: ScanModel, RAMP: ScanModel;
beforeEach(() => { BOX = box(); RAMP = ramp(); });

const d2 = (n: number, a: number, b: number): number => ((a % n) - (b % n)) ** 2 + (Math.floor(a / n) - Math.floor(b / n)) ** 2;

describe("the nearest marked cell", () => {
  test("is the one a brute-force search finds, the smallest index of the equally near, for random masks sparse and dense", () => {
    const rng = seededRandom(91);
    let tied = 0;
    for (let c = 0; c < 400; c++) {
      // half the masks a few cells marked over a grid up to 40 across, where the sweep's Voronoi edges
      // are long, and half marked at random up to 0.4 dense
      const n = 1 + Math.floor(rng() * 40), mask = new Uint8Array(n * n);
      if (rng() < 0.5) { const few = 1 + Math.floor(rng() * 6); for (let s = 0; s < few; s++) mask[Math.floor(rng() * n * n)] = 1; }
      else { const density = rng() * 0.4; for (let k = 0; k < n * n; k++) mask[k] = rng() < density ? 1 : 0; }
      const site = nearestMarked(mask, n), marked = [...mask.keys()].filter(k => mask[k] === 1);
      for (let k = 0; k < n * n; k++) {
        // marked runs in index order, so the first strictly nearer is the smallest of the nearest
        let best = -1;
        for (const m of marked) if (best < 0 || d2(n, k, m) < d2(n, k, best)) best = m;
        expect(at(site, k)).toBe(best);
        if (marked.filter(m => best >= 0 && d2(n, k, m) === d2(n, k, best)).length > 1) tied++;
      }
    }
    expect(tied).toBeGreaterThan(1000);
  });

  test("of equally near marked cells is the smallest index, whichever the sweep meets first", () => {
    // 3 x 3 marked at 0, 2 and 6, worked by hand: cell 1 is 1 from both 0 and 2, cell 3 is 1 from 0 and
    // 6, cell 4 is 2 from each of 0, 2 and 6, cell 5 1 from 2 alone
    const site = nearestMarked(Uint8Array.of(1, 0, 1, 0, 0, 0, 1, 0, 0), 3);
    expect([at(site, 1), at(site, 3), at(site, 4), at(site, 5)]).toStrictEqual([0, 0, 0, 2]);
    // 3 x 3 marked at 2 and 6, the corners on one diagonal: cells 0, 4 and 8, on the other, are each as
    // near both, 4, 2 and 4 away
    const two = nearestMarked(Uint8Array.of(0, 0, 1, 0, 0, 0, 1, 0, 0), 3);
    expect([at(two, 4), at(two, 0), at(two, 8)]).toStrictEqual([2, 2, 2]);
  });

  test("of a marked cell is itself", () => {
    const mask = Uint8Array.of(0, 1, 0, 1, 0, 0, 0, 0, 1);
    const site = nearestMarked(mask, 3);
    for (const k of [1, 3, 8]) expect(at(site, k)).toBe(k);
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
      if (at(wall, k) === 1 || at(soil, k) === 1) continue;
      const besideSoil = [[i - 1, j], [i + 1, j], [i, j - 1], [i, j + 1]].some(([a, b]) =>
        a === undefined || b === undefined || a < 0 || b < 0 || a >= n || b >= n || at(soil, b * n + a) === 1);
      if (besideSoil) { soil[k] = 1; grew = true; }
    }
  }
  return [...soil].map((s, k) => (s === 1 ? 0 : 1) | at(wall, k));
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
      expect([...bark]).toStrictEqual(barkBefore.map((b, k) => b | at(want, k)));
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
    expect(at(wall, 24)).toBe(1);
    expect(at(bark, 24)).toBe(1);
    expect([...wall].reduce((a, b) => a + b, 0)).toBe(9);
    expect(at(wall, 0)).toBe(0);
    expect(at(bark, 1)).toBe(0);
  });

  test("leaves a hollow open by an edge-neighbour gap as floor, and steps only between edge neighbours", () => {
    const open = ring();
    open.wall[2 * 7 + 3] = 0;
    enclose(open.bark, open.wall, 7);
    expect(at(open.wall, 24)).toBe(0);
    // a missing corner leaves the middle reachable only diagonally: still enclosed
    const corner = ring();
    corner.wall[2 * 7 + 2] = 0;
    enclose(corner.bark, corner.wall, 7);
    expect(at(corner.wall, 24)).toBe(1);
    expect(at(corner.wall, 2 * 7 + 2)).toBe(0);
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
    expect(at(one, 0)).toBe(0);
  });
});

describe("a scan's contact grids", () => {
  test("of a tall box: wall over its whole outline and hollow, soil a cell outside it, the grid round it by its margin", () => {
    // the grid's corner is the low bark's least x or z less the 6 cm margin
    expect(BOX.ox).toBeCloseTo(-0.11, 6);
    expect(BOX.oz).toBeCloseTo(-0.11, 6);
    expect(BOX.ox + BOX.n * GRID_RES).toBeGreaterThanOrEqual(0.11 - 1e-6);
    // wall over the outline and hollow: no floor, each cell its own nearest wall
    for (const [u, v] of [[0, 0], [0.045, 0.045], [-0.045, 0.01], [0.049, -0.049]] as const) {
      const k = cellOf(BOX, u, v);
      expect(at(BOX.floor, k)).toBe(NONE);
      expect(at(BOX.wallSite, k)).toBe(k);
    }
    // soil a cell outside: no floor either (the soil is the ground's), no wall and no bark
    for (const [u, v] of [[0.054, 0], [0, -0.054], [0.1, 0.1], [-0.054, 0.054]] as const) {
      const k = cellOf(BOX, u, v);
      expect(at(BOX.floor, k)).toBe(NONE);
      expect(at(BOX.wallSite, k)).not.toBe(k);
      expect(at(BOX.barkSite, k)).not.toBe(k);
    }
    // its footprint is its corner's distance from the foot, within a cell's half-diagonal
    expect(BOX.footprint).toBeCloseTo(Math.hypot(0.05, 0.05), 2);
    expect(Math.abs(BOX.footprint - Math.hypot(0.05, 0.05))).toBeLessThan(GRID_RES);
    // its grid's reach is the corner of the square 6 cm out from the box's own, (0.11, 0.11), within a cell
    expect(Math.abs(BOX.ground - Math.hypot(0.11, 0.11))).toBeLessThan(GRID_RES * Math.SQRT2);
    expect([...BOX.lo]).toStrictEqual([-0.05, -0.01, -0.05].map(Math.fround));
    expect([...BOX.hi]).toStrictEqual([0.05, 0.2, 0.05].map(Math.fround));
  });

  test("of a box off its foot: the footprint is the centre of its farthest bark cell from the foot, along x and z alike", () => {
    // the box [-0.03, 0.0515] x [-0.03, 0.0515] in plan: the grid starts at -0.03 - 0.06 = -0.09, so its
    // +x and +z sides lie three quarters into cell 70, [0.05, 0.052), whose centre 0.051 is inside the
    // box, and no edge reaches cell 71. Its other corners are nearer the foot: the farthest bark is the
    // cell centred on (0.051, 0.051)
    const s = buildScan("offset", boxMesh(-0.03, 0.0515, -0.01, 0.2, -0.03, 0.0515));
    expect(s.footprint).toBeCloseTo(Math.hypot(0.051, 0.051), 7);
    // the grid runs 6 cm past the box: ceil((0.0515 + 0.06 + 0.09) / 0.002) = ceil(100.75) = 101 cells,
    // so its far corner is (0.112, 0.112), the farthest of its four from the foot
    expect(s.ground).toBeCloseTo(Math.hypot(0.112, 0.112), 7);
  });

  test("give each triangle its unit face normal, pointing out of the solid", () => {
    const tris = BOX.mesh.indices.length / 3;
    expect(BOX.normals.length).toBe(tris * 3);
    for (let t = 0; t < tris; t++) {
      const n = [0, 1, 2].map(a => at(BOX.normals, t * 3 + a));
      expect(Math.hypot(...n)).toBeCloseTo(1, 6);
      // a box face's normal is an axis; the face's centre lies that way from the box's middle (0, 0.095, 0)
      const ix = [0, 1, 2].map(c => at(BOX.mesh.indices, t * 3 + c));
      const mid = [0, 1, 2].map(a => ix.reduce((s, v) => s + at(BOX.mesh.positions, v * 3 + a), 0) / 3 - (a === 1 ? 0.095 : 0));
      expect(at(n, 0) * at(mid, 0) + at(n, 1) * at(mid, 1) + at(n, 2) * at(mid, 2)).toBeGreaterThan(0);
    }
  });

  test("of a ramp under ROOT_SLOPE_MAX: its top is floor at its height, its upright back is wall", () => {
    // the ramp rises 0.2 a metre from u 0.02; a cell's top is its highest corner, half a cell up the slope
    for (const u of [0.03, 0.05, 0.07, 0.09, 0.11]) {
      const h = at(RAMP.floor, cellOf(RAMP, u, 0)), centre = 0.2 * (Math.floor((u - RAMP.ox) / GRID_RES) * GRID_RES + RAMP.ox + GRID_RES / 2 - 0.02);
      expect(h).toBeGreaterThan(0);
      expect(Math.abs(h - centre)).toBeLessThanOrEqual(0.2 * GRID_RES / 2 + 1e-6);
    }
    // its last cell meets the 2 cm drop at its back, and is wall; past the drop and before its foot, soil
    const back = cellOf(RAMP, 0.1195, 0);
    expect(at(RAMP.floor, back)).toBe(NONE);
    expect(at(RAMP.wallSite, back)).toBe(back);
    for (const u of [0.125, 0.0]) {
      const k = cellOf(RAMP, u, 0);
      expect(at(RAMP.floor, k)).toBe(NONE);
      expect(at(RAMP.wallSite, k)).not.toBe(k);
    }
  });

  test("of bark running on under the foot's soil: floor at its own height there, below the foot", () => {
    // a ridge 3 cm either side of its crest at the soil, flanks 0.2, running on down to 1 cm under it,
    // 8 cm out: 2 cm past the soil line, a cell's top is its centre's height, 0.2 x (0.03 - |v|) < 0
    const ridge = buildScan("ridge", ridgeMesh(-0.05, 0.05, 0.03, 0.2, -0.01));
    for (const v of [0.035, 0.045, 0.06, -0.05]) {
      const k = cellOf(ridge, 0, v), centre = ridge.oz + (Math.floor((v - ridge.oz) / GRID_RES) + 0.5) * GRID_RES;
      expect(at(ridge.floor, k)).toBeCloseTo(0.2 * (0.03 - Math.abs(centre)), 6);
      expect(at(ridge.floor, k)).toBeLessThan(0);
    }
    // past the flank's foot, 8 cm out, the soil
    expect(at(ridge.floor, cellOf(ridge, 0, 0.085))).toBe(NONE);
  });

  test("judge a slope by its steepest direction, not along the grid's axes: a ramp turned 45 degrees", () => {
    // a ramp rising along the diagonal shows each axis only 1/sqrt 2 of its slope: 0.42 is 0.297 a step
    // along each axis, under 0.36, yet the bark is steeper than ROOT_SLOPE_MAX
    const turned = (slope: number): ScanModel => {
      const flat = wedgeMesh(0.02, 0.12, 0.1 * slope, -0.03, 0.03, -0.01), c = Math.SQRT1_2;
      const positions = Float32Array.from(flat.positions, (q, a) => {
        const v = Math.floor(a / 3) * 3, x = at(flat.positions, v), z = at(flat.positions, v + 2);
        return a % 3 === 0 ? c * x - c * z : a % 3 === 2 ? c * x + c * z : q;
      });
      return buildScan(`turned ${slope}`, { ...flat, positions });
    };
    // the middle of the ramp's top, 7 cm along it
    const middle = (m: ScanModel): number => at(m.floor, cellOf(m, 0.07 * Math.SQRT1_2, 0.07 * Math.SQRT1_2));
    for (const slope of [0.38, 0.42, 0.48]) expect(middle(turned(slope))).toBe(NONE);
    for (const slope of [0.3, 0.34]) expect(middle(turned(slope))).toBeGreaterThan(0);
  });

  test("make bark steeper than ROOT_SLOPE_MAX wall, and bark above CONTACT_CAP wall however gentle", () => {
    // 0.5 a metre, steeper than 0.36
    expect(ROOT_SLOPE_MAX).toBe(0.36);
    const steep = buildScan("steep", wedgeMesh(0.02, 0.06, 0.02, -0.03, 0.03, -0.01));
    for (const u of [0.03, 0.04, 0.05]) expect(at(steep.floor, cellOf(steep, u, 0))).toBe(NONE);
    // 0.2 a metre rising to 0.1, past the cap at 0.075 (u 0.395), the cap a float32 like the mesh
    expect(CONTACT_CAP).toBe(Math.fround(0.075));
    const tall = buildScan("tall", wedgeMesh(0.02, 0.52, 0.1, -0.03, 0.03, -0.01));
    expect(at(tall.floor, cellOf(tall, 0.3, 0))).toBeGreaterThan(0);
    expect(at(tall.floor, cellOf(tall, 0.38, 0))).toBeGreaterThan(0);
    for (const u of [0.41, 0.45, 0.5]) expect(at(tall.floor, cellOf(tall, u, 0))).toBe(NONE);
  });
});
