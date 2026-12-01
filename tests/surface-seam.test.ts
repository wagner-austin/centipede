/**
 * The nearest exposed surface from inside a box standing a centimetre into the soil (board task
 * 389b1076), at the game's scale: 28 units either side of its foot, its floor 5.6 under it, which the
 * soil buries. From a point in the box nearer that floor than any side, the nearest bark is the floor,
 * buried, and the nearest soil is under the box, covered; neither is exposed. The exposed surface is
 * the box's sides above the soil and the soil round it, and the nearest of it is worked here by hand.
 *
 * Red at a058c9a (repo centipede), where a point covered on both sides took the seam by rounds that
 * read the bark nearest each soil point: the floor, under the soil there, whose way out runs with the
 * soil's, so the slide along their crossing ran off and the query was refused as
 * SURFACE_SEAM_UNCONVERGED from 2667 of 3000 points in the wood by the box's foot.
 */
import { beforeEach, describe, expect, test } from "vitest";
import { Ground } from "../src/ground.js";
import { Surface, SurfaceKind, newSurfaceHit } from "../src/surface.js";
import { terrainHeight } from "../src/terrain.js";
import { TreeLayout } from "../src/tree-layout.js";
import { standTree } from "../src/tree-shape.js";
import { near } from "./cast-fixtures.js";
import { slope } from "./terrain-hand.js";
import { MESH, SCALE, box, tree } from "./tree-fixtures.js";

/** The box's side at z -28, 6.78 from the points asked from, which stand 21.22 in from it. */
const SIDE = -28, X0 = 10.13, Z0 = -21.22, IN = Z0 - SIDE;

let BOXED: Surface;
beforeEach(() => { BOXED = new Surface(new Ground(new TreeLayout([tree(standTree(box(), SCALE, 0))]))); });

describe("from inside a box whose floor the soil buries", () => {
  test("the points asked from stand nearer the floor than the side, and the floor is under the soil", () => {
    for (const up of [0.2, -0.1]) {
      const y = terrainHeight(X0, Z0) + up;
      expect(y + 5.6).toBeLessThan(IN);
    }
    expect(terrainHeight(X0, Z0)).toBeGreaterThan(-5.6);
  });

  test("a point over the soil has the side straight out at its own height, which stands over the soil there", () => {
    // the side at the point's height is exposed (the soil at the side lies under it), and no exposed
    // point is nearer: the floor and the soil under the box are covered, the other sides farther
    const y = terrainHeight(X0, Z0) + 0.2;
    expect(y).toBeGreaterThan(terrainHeight(X0, SIDE));
    const hit = BOXED.nearest(X0, y, Z0, 20, newSurfaceHit());
    expect(hit.kind).toBe(SurfaceKind.Bark);
    expect(near([hit.x, hit.y, hit.z, hit.gap, hit.nx, hit.ny, hit.nz], [X0, y, SIDE, -IN, 0, 0, -1], MESH), JSON.stringify(hit)).toBe(true);
    // the way out is a unit: the distance it is taken over is the world's, not the scan's
    expect(Math.abs(Math.hypot(hit.nx, hit.ny, hit.nz) - 1)).toBeLessThanOrEqual(1e-15);
  });

  test("a point on the side itself has its gap 0 and the side's own way out", () => {
    // the side's own nearest point to a point inside, asked again from that point: no way runs from
    // it to the point, so the face's normal, -z, is the way out. The side stands at the float32
    // -28.000000417, and its point half a unit over the soil at x0 reads back to the bit (measured
    // 2026-11-29; 0.3 lower it reads back 3.7e-15 off, which takes the way to it instead)
    const y = terrainHeight(X0, SIDE) + 0.5, on = BOXED.nearest(X0, y, -27.5, 20, newSurfaceHit());
    const hit = BOXED.nearest(on.x, on.y, on.z, 20, newSurfaceHit());
    expect([hit.kind, hit.gap, hit.x, hit.y, hit.z, hit.nx + 0, hit.ny + 0, hit.nz]).toStrictEqual([SurfaceKind.Bark, 0, on.x, on.y, on.z, 0, 0, -1]);
  });

  test("a point under the soil has the seam, where the side meets the soil, the side under the soil there buried", () => {
    // the side's points under the soil are buried and the soil under the box is covered: the nearest
    // exposed point is on the seam (x, h(x, -28), -28), the x making (x - x0)^2 + (h(x, -28) - y)^2
    // least, where x = x0 - (h - y) h_x, solved by iterating with the slope differentiated by hand
    const y = terrainHeight(X0, Z0) - 0.1;
    expect(y).toBeLessThan(terrainHeight(X0, SIDE));
    let x = X0;
    for (let k = 0; k < 30; k++) x = X0 - (terrainHeight(x, SIDE) - y) * slope(x, SIDE)[0];
    const seamY = terrainHeight(x, SIDE), d = Math.hypot(x - X0, seamY - y, IN);
    const hit = BOXED.nearest(X0, y, Z0, 20, newSurfaceHit());
    expect(hit.kind).toBe(SurfaceKind.Bark);
    expect(near([hit.x, hit.y, hit.z, hit.gap], [x, seamY, SIDE, -d], MESH), JSON.stringify({ hit, x, seamY, d })).toBe(true);
    // the way out runs from the point to the seam
    expect(near([hit.nx, hit.ny, hit.nz], [(x - X0) / d, (seamY - y) / d, -IN / d], 1e-6)).toBe(true);
    // the soil beyond the side rises farther off, and the side over the seam is farther up
    for (let k = 1; k <= 100; k++) {
      expect(Math.hypot(x - X0, terrainHeight(x, SIDE - k * 0.01) - y, IN + k * 0.01)).toBeGreaterThan(d);
      expect(Math.hypot(x - X0, seamY + k * 0.01 - y, IN)).toBeGreaterThan(d);
    }
  });
});
