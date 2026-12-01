/**
 * Which points a trunk's wood could hold (src/tree-shape.ts mayHoldWood, from ScanModel.woodCells), and
 * the layout answering every other point outside the wood with no bark search (TreeLayout.insideWood).
 * Under CONTACT_CAP, wood lies over a point only where some triangle under the cap covers the point's
 * cell in plan, or where such cells ring round a trunk's open base. Each case below is worked from a
 * box or an open tube whose cells follow from its corners.
 */
import { beforeEach, describe, expect, test } from "vitest";
import { TreeLayout } from "../src/tree-layout.js";
import { newBarkHit, type BarkHit } from "../src/bark-nearest.js";
import type { FieldAtFoot } from "../src/bark-seam.js";
import { CONTACT_CAP, GRID_RES, buildScan, mayHoldWood, standTree, type ScanModel, type TreeShape } from "../src/tree-shape.js";
import { box as boxScan, triangles } from "./tree-fixtures.js";

/** At scale 0.0075 a unit is a scan metre exactly (0.0075 x 400 / 3 is 1), and turn 0 keeps x and z. */
const SCALE = 0.0075;

/**
 * The upright sides of the box [-0.05, 0.05] x [-0.05, 0.05] from y -0.01 to 0.2, with no floor or top:
 * a tube open at both ends, like a trunk's base. Its walls stand exactly upright, so no cell centre is
 * under them in plan, only the ring of cells their edges pass through.
 */
function tube(): [number, number, number][][] {
  const c = [[-0.05, -0.05], [0.05, -0.05], [0.05, 0.05], [-0.05, 0.05]] as const, out: [number, number, number][][] = [];
  for (let s = 0; s < 4; s++) {
    const [ax, az] = c[s] ?? [0, 0], [bx, bz] = c[(s + 1) % 4] ?? [0, 0];
    out.push([[ax, -0.01, az], [bx, -0.01, bz], [bx, 0.2, bz]], [[ax, -0.01, az], [bx, 0.2, bz], [ax, 0.2, az]]);
  }
  return out;
}

// the box's scan, built afresh for each case (tests/tree-fixtures.ts says why)
let BOX: ScanModel;
beforeEach(() => { BOX = boxScan(); });

describe("a point the wood could hold", () => {
  let box: TreeShape, open: TreeShape;
  beforeEach(() => { box = standTree(BOX, SCALE, 0); open = standTree(buildScan("tube", triangles(...tube())), SCALE, 0); });
  const may = (s: TreeShape, x: number, y: number, z: number, whisker = 0): boolean => mayHoldWood(s, x, y, z, whisker);

  test("is any point over the box's footprint under the cap, and none a few cells beside it", () => {
    // the box's floor covers every cell over [-0.05, 0.05] square; 0.06 is five 2 mm cells past its side
    expect([may(box, 0, 0.05, 0), may(box, 0.049, 0, -0.049), may(box, 0.06, 0.05, 0), may(box, 0, 0.05, -0.06)]).toStrictEqual([true, true, false, false]);
  });

  test("is any point above the cap, and at the cap itself only over the footprint", () => {
    // CONTACT_CAP is a float32, so cap + 2^-20 is above it
    expect([may(box, 0.06, CONTACT_CAP + 2 ** -20, 0), may(box, 0.06, CONTACT_CAP, 0), may(box, 0, CONTACT_CAP, 0)]).toStrictEqual([true, false, true]);
    // at twice the scale a unit is half a scan metre: CONTACT_CAP units up is half the cap, still under
    // it, and twice the cap is past it
    const big = standTree(BOX, 2 * SCALE, 0);
    expect([may(big, 0.12, CONTACT_CAP, 0), may(big, 0.12, 2 * CONTACT_CAP + 2 ** -19, 0)]).toStrictEqual([false, true]);
  });

  test("is any point in the cell the box's side stands in, and none in the cell past it, along x and along z", () => {
    // the grid starts at -0.05 - 0.06 = -0.11 (both float32 roundings up, by 7.5e-10), so the box's +x
    // and +z sides at 0.05 fall just inside cell 80, [0.05, 0.052), which their edges pass through;
    // cell 81 from 0.052 holds nothing
    expect([may(box, 0.0515, 0.05, 0), may(box, 0.053, 0.05, 0), may(box, 0, 0.05, 0.0515), may(box, 0, 0.05, 0.053)]).toStrictEqual([true, false, true, false]);
  });

  test("within a whisker is any point that whisker of a wood cell, in plan or past the cap, either sign of whisker", () => {
    // 0.06 is 0.008 past cell 80's far side at 0.052: a whisker of 0.009 reaches into it, 0.007 does not
    expect([may(box, 0.06, 0.05, 0, 0.009), may(box, 0.06, 0.05, 0, -0.009), may(box, 0.06, 0.05, 0, 0.007), may(box, 0, 0.05, 0.06, 0.009)])
      .toStrictEqual([true, true, false, true]);
    // from the -x and -z sides: cell 30, [-0.05, -0.048), is the first under the box and cell 29 holds
    // nothing, so from -0.06 a whisker of 0.011 reaches into the wood (-0.049) and 0.009 (-0.051) not
    expect([may(box, -0.06, 0.05, 0, 0.011), may(box, -0.06, 0.05, 0, 0.009), may(box, 0, 0.05, -0.06, 0.011), may(box, 0, 0.05, -0.06, 0.009)])
      .toStrictEqual([true, false, true, false]);
    // a whisker reaching off the grid reads only the cells on it
    expect([may(box, -0.1, 0.05, 0, 0.02), may(box, 0.1, 0.05, 0.1, 0.02), may(box, -0.1, 0.05, -0.1, 0.07)]).toStrictEqual([false, false, true]);
    // 0.001 under the cap, a whisker of 0.002 reaches past it
    expect([may(box, 0.06, CONTACT_CAP - 0.001, 0, 0.002), may(box, 0.06, CONTACT_CAP - 0.003, 0, 0.002)]).toStrictEqual([true, false]);
    // 0.04 lies 7.5e-10 into cell 75 (0.04 - (-0.11) is 75 cells): a whisker of 0.001 either way meets
    // cells 74 and 75, both under the box
    expect([may(box, 0.04, 0.05, 0, -0.001), may(box, 0, 0.05, 0.04, -0.001)]).toStrictEqual([true, true]);
  });

  test("within a whisker reads the whisker in units, which at twice the scale is half as many scan metres", () => {
    // at twice the scale 0.12 units is 0.06 scan metres, 0.008 past cell 80: a whisker of 0.018 units
    // (0.009 m) reaches it, 0.014 units (0.007 m) does not
    const big = standTree(BOX, 2 * SCALE, 0);
    expect([may(big, 0.12, 0.1, 0, 0.018), may(big, 0.12, 0.1, 0, 0.014)]).toStrictEqual([true, false]);
  });

  test("is none off the contact grid under the cap, on any side or just past any corner", () => {
    expect([[1, 0], [-1, 0], [0, 1], [0, -1]].map(([x = 0, z = 0]) => may(box, x, 0.05, z))).toStrictEqual([false, false, false, false]);
    // the middles of the cells just past the grid beside each of its corners, (ox, oz) and n cells on
    const at = (i: number, j: number): boolean => may(box, BOX.ox + (i + 0.5) * GRID_RES, 0.05, BOX.oz + (j + 0.5) * GRID_RES);
    const n = BOX.n;
    expect([at(-1, 0), at(0, -1), at(n, n - 1), at(n - 1, n)]).toStrictEqual([false, false, false, false]);
  });

  test("is any point inside a tube open at its base, whose walls cover none of the cells they ring round", () => {
    expect([may(open, 0, 0.05, 0), may(open, 0.04, -0.005, 0.04), may(open, 0.06, 0.05, 0)]).toStrictEqual([true, true, false]);
  });
});

describe("the layout's wood", () => {
  test("is searched for only where a tree's wood could hold the point, and found there", () => {
    // the box's foot stood at (100, 0.5, 100): a point 1 cm inside its +x side, 5 cm up, is in the wood
    // (within HASH_CELL of the bark, as insideWood reads), and a point 1 cm outside it, five cells off,
    // is not. Both are under the cap from the box's foot, though 0.55 + 0.5 from the world's 0 is not
    const layout = new TreeLayout([{ i: 0, j: 0, x: 100, y: 0.5, z: 100, shape: standTree(BOX, SCALE, 0) }]), find = layout.woodNearest.bind(layout);
    let searches = 0;
    layout.woodNearest = <P,>(x: number, y: number, z: number, reach: number, field: FieldAtFoot<P> | null, hit: BarkHit): BarkHit => { searches++; return find(x, y, z, reach, field, hit); };
    const beside = layout.insideWood(100.06, 0.55, 100, 0), besideSearches = searches;
    const inside = layout.insideWood(100.04, 0.55, 100, 0), insideSearches = searches;
    expect([beside, besideSearches, inside, insideSearches]).toStrictEqual([false, 0, true, 1]);
    // the point beside it is outside the wood by the search too, 1 cm off the box's +x side
    expect(find(100.06, 0.55, 100, Infinity, null, newBarkHit()).gap).toBeCloseTo(0.01, 6);
  });

  test("counts a point within the whisker outside the bark as inside, and a negative whisker asks that much wood round it", () => {
    // 1 cm outside the box's +x side and 1 cm inside it, as above, each searched once
    const layout = new TreeLayout([{ i: 0, j: 0, x: 100, y: 0.5, z: 100, shape: standTree(BOX, SCALE, 0) }]);
    expect([layout.insideWood(100.06, 0.55, 100, 0.011), layout.insideWood(100.06, 0.55, 100, 0.009),
      layout.insideWood(100.04, 0.55, 100, -0.009), layout.insideWood(100.04, 0.55, 100, -0.011)]).toStrictEqual([true, false, true, false]);
  });
});
