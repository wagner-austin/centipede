/**
 * The body's surface query (src/surface.ts) against answers worked by hand: on open soil, the nearest
 * point, its normal and gap from terrain.ts's sum differentiated by hand, over generated points; beside
 * and across a stone's edge, the stones' smoothed field; on a mushroom of two boxes at the game's
 * scale, the bark of its post's side, the underside of its overhanging cap (a way out pointing down), a
 * point inside the wood and the seam where the post meets the soil; which of soil and bark answers
 * where both are near, and what is beyond the reach; a walkable root's top read from its mesh, and the
 * open gap under a low shelf.
 */
import { beforeEach, describe, expect, test } from "vitest";
import { Ground } from "../src/ground.js";
import { stoneShape } from "../src/stones.js";
import { Surface, SurfaceKind, holdContact, newContact, newSurfaceHit } from "../src/surface.js";
import { terrainHeight } from "../src/terrain.js";
import { TreeLayout } from "../src/tree-layout.js";
import { buildScan, standTree } from "../src/tree-shape.js";
import { seededRandom } from "../src/world/random.js";
import { k, slope } from "./terrain-hand.js";
import { R, near, plateau } from "./cast-fixtures.js";
import { MESH, SCALE, boxMesh, mergeMeshes, mushroom, ramp as rampScan, tree } from "./tree-fixtures.js";

const OPEN = new Surface(new Ground(new TreeLayout([])));
// the capped tree's surface, built afresh for each case (tests/tree-fixtures.ts says why)
let CAPPED: Surface;
beforeEach(() => { CAPPED = new Surface(new Ground(new TreeLayout([tree(standTree(mushroom(), SCALE, 0))]))); });

describe("on open soil", () => {
  test("the answer is the soil's nearest point: on it, its normal there the hand-worked one, the point on that normal, and no neighbour nearer", () => {
    const rng = seededRandom(7), ground = new Ground(new TreeLayout([])), hit = newSurfaceHit();
    // only where the stones' field is the bare soil everywhere the answer and its slope are read
    const bare = (x: number, z: number): boolean => [-0.02, 0, 0.02].every(dx => [-0.02, 0, 0.02].every(dz => ground.body(x + dx, z + dz) === terrainHeight(x + dx, z + dz)));
    let examined = 0;
    for (let n = 0; n < 400; n++) {
      const x = (rng() - 0.5) * 2000, z = (rng() - 0.5) * 2000, up = 0.05 + rng(), y = terrainHeight(x, z) + up;
      if (!bare(x, z)) continue;
      OPEN.nearest(x, y, z, 5, hit);
      if (!bare(hit.x, hit.z)) continue;
      examined++;
      const [sx, sz] = slope(hit.x, hit.z), len = Math.hypot(sx, 1, sz);
      expect(hit.y).toBe(terrainHeight(hit.x, hit.z));
      // the normal at the answer, against the slope differentiated by hand there: central differences
      // across 0.01 err by the slope's third derivative times 1e-4 / 6, under 1e-6
      expect(Math.abs(hit.nx + sx / len)).toBeLessThan(1e-5);
      expect(Math.abs(hit.ny - 1 / len)).toBeLessThan(1e-5);
      expect(Math.abs(hit.nz + sz / len)).toBeLessThan(1e-5);
      // the point is the answer plus the way out times the gap: it lies on the normal there
      expect(Math.hypot(x - (hit.x + hit.nx * hit.gap), y - (hit.y + hit.ny * hit.gap), z - (hit.z + hit.nz * hit.gap))).toBeLessThan(1e-6);
      expect(hit.gap).toBeGreaterThan(0);
      // and no field point a hundredth of a unit round it is nearer
      for (const [dx, dz] of [[0.01, 0], [-0.01, 0], [0, 0.01], [0, -0.01]] as const) {
        const qx = hit.x + dx, qz = hit.z + dz;
        expect(Math.hypot(x - qx, y - terrainHeight(qx, qz), z - qz)).toBeGreaterThanOrEqual(hit.gap - 1e-12);
      }
      expect(hit.kind).toBe(SurfaceKind.Soil);
    }
    expect(examined).toBeGreaterThan(300);
  });

  test("a point under the soil is inside, its gap negative and its way out up through the soil", () => {
    const hit = OPEN.nearest(3, terrainHeight(3, 0) - 0.05, 0, 0.1, newSurfaceHit());
    const [sx, sz] = slope(hit.x, hit.z), len = Math.hypot(sx, 1, sz);
    expect([hit.kind, hit.gap < 0, Math.abs(hit.gap + 0.05) < 0.001]).toStrictEqual([SurfaceKind.Soil, true, true]);
    expect(near([hit.nx, hit.ny, hit.nz], [-sx / len, 1 / len, -sz / len], MESH)).toBe(true);
  });


  test("beside a stone the body rides the stones' smoothed field, widened past the stone's own top", () => {
    // set on the soil at the origin: at x 0.3 the stone's top has ended, but the body's field, widened
    // by the belly's 0.17, still stands at the plateau's height
    const ground = new Ground(new TreeLayout([])), surface = new Surface(ground);
    ground.stones.add(stoneShape(plateau, R), 0, terrainHeight(0, 0), 0);
    expect(ground.stones.surface(0.3, 0)).toBe(terrainHeight(0.3, 0));
    const body = surface.nearest(0.3, ground.stones.body(0.3, 0) + 0.02, 0, 0.05, newSurfaceHit());
    expect(body.y).toBe(ground.stones.body(body.x, body.z));
    expect(Math.abs(body.y - (terrainHeight(0, 0) + 0.15))).toBeLessThan(0.01);
  });

  test("at a stone's upright edge, where its top ends, every point near the ground has the body's field point nearest it", () => {
    // board task 389b1076, post 528b70d5: x from 0.18 to 0.3 across the plateau's edge at 0.2, each from
    // 0.005 to 0.2 over the stone's top or the soil there. The body's field is continuous, its kinks
    // rounded by the stones' blur: each point lies on the normal of its answer, none of whose
    // neighbours a hundredth of a unit round is nearer
    const ground = new Ground(new TreeLayout([])), surface = new Surface(ground), hit = newSurfaceHit();
    ground.stones.add(stoneShape(plateau, R), 0, terrainHeight(0, 0), 0);
    let examined = 0;
    for (const x of [0.18, 0.19, 0.195, 0.199, 0.2, 0.201, 0.205, 0.21, 0.22, 0.3]) for (const lift of [0.005, 0.02, 0.1, 0.2]) {
      const y = ground.stones.surface(x, 0) + lift;
      surface.nearest(x, y, 0, 5, hit);
      examined++;
      expect(hit.y).toBe(ground.stones.body(hit.x, hit.z));
      expect(Math.hypot(x - (hit.x + hit.nx * hit.gap), y - (hit.y + hit.ny * hit.gap), -(hit.z + hit.nz * hit.gap))).toBeLessThan(1e-6);
      for (const [dx, dz] of [[0.01, 0], [-0.01, 0], [0, 0.01], [0, -0.01]] as const) {
        const qx = hit.x + dx, qz = hit.z + dz;
        expect(Math.hypot(x - qx, y - ground.stones.body(qx, qz), -qz)).toBeGreaterThanOrEqual(Math.abs(hit.gap) - 1e-12);
      }
    }
    expect(examined).toBe(40);
  });

  test("bark beside a stone, under the stones' smoothed field, is buried, and a point under that field by the post finds the seam where the field meets the post", () => {
    // the plateau set 0.3 off the post's side, from x 28.3 to 28.7: the body's field, widened by the
    // belly, rises from the post's side toward the stone, over the side 0.04 up. A point 0.03 off the
    // side and 0.04 up is under the field, in the ground, and the bark beside it is buried. The field
    // rising away from the post, its nearest point lies over the post, under the wood: the nearest
    // exposed surface is the seam on the side at x 28, where the field meets it, as the samples confirm.
    // The soil slopes along z there, so the seam's nearest point is not at z 0: it is found along the
    // seam, (28, the field at (28, z), z), at every 1e-5 of z within 0.3 and then every 1e-8 round the
    // nearest (test claim 7516e8e3 on board task 389b1076, upheld)
    const ground = new Ground(new TreeLayout([tree(standTree(mushroom(), SCALE, 0))])), surface = new Surface(ground);
    ground.stones.add(stoneShape(plateau, R), 28.5, terrainHeight(28.5, 0), 0);
    const y = terrainHeight(28.03, 0) + 0.04, side = ground.stones.body(28, 0);
    const along = (sz: number): number => Math.hypot(0.03, ground.stones.body(28, sz) - y, sz);
    let sz = 0;
    for (let k = -30000; k <= 30000; k++) if (along(k * 1e-5) < along(sz)) sz = k * 1e-5;
    for (let k = -1000; k <= 1000; k++) if (along(sz + k * 1e-8) < along(sz)) sz += k * 1e-8;
    const seam = ground.stones.body(28, sz), d = along(sz);
    expect(side).toBeGreaterThan(y + 0.05);
    expect(ground.stones.body(28.03, 0)).toBeGreaterThan(side);
    const hit = surface.nearest(28.03, y, 0, 0.2, newSurfaceHit());
    expect(hit.kind).toBe(SurfaceKind.Bark);
    expect(near([hit.x, hit.y, hit.z, hit.gap], [28, seam, sz, -d], MESH)).toBe(true);
    for (let k = 1; k <= 300; k++) {
      const sx = 28 + k * 0.001;
      expect(Math.hypot(sx - 28.03, ground.stones.body(sx, 0) - y)).toBeGreaterThan(d);
      expect(Math.hypot(0.03, side + k * 0.001 - y)).toBeGreaterThan(d);
    }
  });
});

describe("from too far off a curved field", () => {
  test("the field's nearest point is still the nearest: 30 above soil that curves tighter than that", () => {
    // the finest ripple alone bends the soil at up to 0.025 (k(414)^2 + k(350)^2), some 0.0725, a
    // radius of curvature of 13.8, and the other terms add to it: from 30 off, past that radius, the
    // foot of the perpendicular overshoots each step, and the point's distance has many stationary
    // points (test claim 7ccbbed3 on board task 389b1076, upheld: a correct nearest answer, not the old
    // solver's refusal)
    expect(0.025 * (k(414) ** 2 + k(350) ** 2)).toBeCloseTo(0.0725, 3);
    const x = 28.3, y = 30, z = 0, hit = OPEN.nearest(x, y, z, 50, newSurfaceHit());
    expect(hit.kind).toBe(SurfaceKind.Soil);
    expect(hit.y).toBe(terrainHeight(hit.x, hit.z));
    // the soil rises no faster than its slope s, so a point p in plan from the one under the point, the
    // soil there no higher than that times s over it, is no nearer than the soil straight under unless
    // p^2 + (u - s p)^2 <= u^2: p <= 2 u s / (1 + s^2). Searched at every 0.02 of that square, then at
    // every 1e-4 round the nearest, the soil's own heights (terrainHeight)
    // s from the three terms differentiated by hand (terrain-hand.ts): each rises no faster than its
    // height times the length of its wave numbers
    const s = 0.16 * Math.hypot(k(73), k(60)) + 0.07 * Math.hypot(k(194), k(137)) + 0.025 * Math.hypot(k(414), k(350));
    const u = y - terrainHeight(x, z), reach = (2 * u * s) / (1 + s * s);
    const d = (px: number, pz: number): number => Math.hypot(px - x, terrainHeight(px, pz) - y, pz - z);
    let coarse = Infinity, bx = x, bz = z;
    for (let i = -Math.ceil(reach / 0.02); i <= Math.ceil(reach / 0.02); i++) {
      for (let j = -Math.ceil(reach / 0.02); j <= Math.ceil(reach / 0.02); j++) {
        const e = d(x + i * 0.02, z + j * 0.02);
        if (e < coarse) { coarse = e; bx = x + i * 0.02; bz = z + j * 0.02; }
      }
    }
    let fine = coarse;
    for (let i = -200; i <= 200; i++) for (let j = -200; j <= 200; j++) fine = Math.min(fine, d(bx + i * 1e-4, bz + j * 1e-4));
    // no farther than a soil point the search found, and no nearer than any soil point of the square
    // may be: within the soil's cone times the coarse grid's half-diagonal of the nearest it read
    expect(hit.gap).toBeLessThanOrEqual(fine + 1e-9);
    expect(hit.gap).toBeGreaterThanOrEqual(coarse - Math.hypot(1, s) * 0.02 * Math.SQRT1_2);
  });
});

describe("on a tree's bark", () => {
  test("a point off the post's side is that far out along +x", () => {
    const hit = CAPPED.nearest(28.3, 30, 0, 5, newSurfaceHit());
    expect(hit.kind).toBe(SurfaceKind.Bark);
    expect(near([hit.gap, hit.x, hit.y, hit.z, hit.nx, hit.ny, hit.nz], [0.3, 28, 30, 0, 1, 0, 0], MESH)).toBe(true);
  });

  test("a point under the cap's overhang faces bark whose way out points down", () => {
    const hit = CAPPED.nearest(42, 84 - 0.3, 5, 5, newSurfaceHit());
    expect(hit.kind).toBe(SurfaceKind.Bark);
    expect(near([hit.gap, hit.x, hit.y, hit.z, hit.nx, hit.ny, hit.nz], [0.3, 42, 84, 5, 0, -1, 0], MESH)).toBe(true);
  });

  test("a point just inside the wood has a negative gap and the way out of it", () => {
    const hit = CAPPED.nearest(27.9, 30, 0, 5, newSurfaceHit());
    expect(hit.kind).toBe(SurfaceKind.Bark);
    expect(near([hit.gap, hit.x, hit.y, hit.z, hit.nx, hit.ny, hit.nz], [-0.1, 28, 30, 0, 1, 0, 0], MESH)).toBe(true);
  });
});

describe("soil and bark both near", () => {
  test("the nearer answers: bark 0.3 away beats soil 2 below, then soil 0.2 below beats bark 1 away, in the same hit written over", () => {
    const hit = newSurfaceHit();
    CAPPED.nearest(28.3, terrainHeight(28.3, 0) + 2, 0, 5, hit);
    expect([hit.kind, Math.abs(hit.gap - 0.3) < MESH]).toStrictEqual([SurfaceKind.Bark, true]);
    CAPPED.nearest(29, terrainHeight(29, 0) + 0.2, 0, 5, hit);
    expect(hit.kind).toBe(SurfaceKind.Soil);
    expect(Math.abs(hit.gap - 0.2)).toBeLessThan(0.01);
  });

  test("a point inside the post, over or under the soil buried in it, is in the solid, and its contact the seam where the post's side meets the soil", () => {
    // the soil under the post is covered by wood, and the post's side 1 away is covered by the soil
    // there, which rises from x 27 to 28 by more than 0.05: the nearest exposed surface is their seam,
    // the curve (28, h(28, z), z) where the soil meets the side. Its point nearest (27, y, 0) makes
    // (h(28, z) - y)^2 + z^2 least, where z = -(h - y) h_z, solved here by iterating with the slope
    // differentiated by hand. Soil beyond the side rises farther off and the side above the seam is
    // farther up, as the samples below confirm
    expect(terrainHeight(28, 0) - terrainHeight(27, 0)).toBeGreaterThan(0.05);
    for (const over of [0.05, -0.05]) {
      // the seam is some 1 off: a reach of 1.5 holds it, and one a millionth short of it is refused
      const y = terrainHeight(27, 0) + over, hit = CAPPED.nearest(27, y, 0, 1.5, newSurfaceHit());
      let z = 0;
      for (let k = 0; k < 20; k++) z = -(terrainHeight(28, z) - y) * slope(28, z)[1];
      const seamY = terrainHeight(28, z), d = Math.hypot(1, seamY - y, z);
      expect(hit.kind).toBe(SurfaceKind.Bark);
      expect(near([hit.x, hit.y, hit.z, hit.gap, hit.nx, hit.ny, hit.nz], [28, seamY, z, -d, 1 / d, (seamY - y) / d, z / d], MESH), JSON.stringify({ over, hit, seamY, z, d })).toBe(true);
      expect(() => CAPPED.nearest(27, y, 0, d - 1e-6, newSurfaceHit())).toThrow(/^SURFACE_NONE: /);
      for (let k = 1; k <= 100; k++) {
        const sx = 28 + k * 0.01, up = seamY + k * 0.01;
        expect(Math.hypot(sx - 27, terrainHeight(sx, z) - y, z)).toBeGreaterThan(d);
        expect(Math.hypot(1, up - y, z)).toBeGreaterThan(d);
      }
    }
  });

  test("a candidate beyond the reach is none: the soil 2 below and bark 0.3 off are refused at 0.25, and the soil 0.2 below answers there", () => {
    expect(() => CAPPED.nearest(28.3, terrainHeight(28.3, 0) + 2, 0, 0.25, newSurfaceHit()))
      .toThrow(`SURFACE_NONE: no exposed surface within 0.25 of (28.3, ${String(terrainHeight(28.3, 0) + 2)}, 0)`);
    expect(CAPPED.nearest(28.3, terrainHeight(28.3, 0) + 0.2, 0, 0.25, newSurfaceHit()).kind).toBe(SurfaceKind.Soil);
  });
});

describe("the reach", () => {
  test("holds an exposed contact nearer than the point's height over the field: Codex's sloped soil, 1 under the point, its nearest point nearer", () => {
    // board task 389b1076, Codex's fixed-SHA review: from 1 over the soil at (-2.5, 2), where it
    // slopes, the soil's nearest point is nearer than the 1 straight down, and a reach between the
    // two must still find it
    const y = terrainHeight(-2.5, 2) + 1, far = OPEN.nearest(-2.5, y, 2, 5, newSurfaceHit());
    // a simpler reference: the least distance to terrainHeight over 101 x 101 points round the point,
    // and again round the best of them on finer and finer squares, the last 0.00002 apart, where the
    // distance is within the square of that step times the soil's bend of its least
    let best = Infinity, bx = -2.5, bz = 2;
    for (const span of [1, 0.04, 0.002]) {
      const cx = bx, cz = bz;
      for (let i = -50; i <= 50; i++) for (let j = -50; j <= 50; j++) {
        const px = cx + (i * span) / 100, pz = cz + (j * span) / 100, d = Math.hypot(-2.5 - px, y - terrainHeight(px, pz), 2 - pz);
        if (d < best) { best = d; bx = px; bz = pz; }
      }
    }
    expect(best).toBeLessThan(0.998);
    expect(far.gap).toBeLessThanOrEqual(best + 1e-12);
    expect(best - far.gap).toBeLessThan(1e-8);
    expect(Math.hypot(-2.5 - far.x, y - far.y, 2 - far.z)).toBeCloseTo(far.gap, 12);
    // the point lies on the normal there, worked from the slope differentiated by hand
    const [sx, sz] = slope(far.x, far.z), len = Math.hypot(sx, 1, sz);
    expect(near([(-2.5 - far.x) / far.gap, (y - far.y) / far.gap, (2 - far.z) / far.gap], [-sx / len, 1 / len, -sz / len], MESH)).toBe(true);
    // a reach halfway between that distance and the 1 straight down holds it
    const held = OPEN.nearest(-2.5, y, 2, (best + 1) / 2, newSurfaceHit());
    expect([held.x, held.y, held.z, held.gap]).toStrictEqual([far.x, far.y, far.z, far.gap]);
    expect(() => OPEN.nearest(-2.5, y, 2, far.gap - 1e-6, newSurfaceHit())).toThrow(/^SURFACE_NONE: /);
  });

  test("at any reach, answers the nearest exposed surface when it is within that reach and refuses it otherwise, over generated points by soil, stone and bark", () => {
    const ground = new Ground(new TreeLayout([tree(standTree(mushroom(), SCALE, 0))])), surface = new Surface(ground);
    ground.stones.add(stoneShape(plateau, R), 31, terrainHeight(31, 3) - 0.01, 3);
    const rng = seededRandom(5), all = newSurfaceHit(), some = newSurfaceHit();
    let held = 0, refused = 0;
    for (let n = 0; n < 400; n++) {
      // round the post's side, the stone beside it and the soil: x 28 to 34, z -3 to 6, up to 0.155 over
      // the field, as near as the body's own path sits, within the ramp's bend (some 0.2 across, its
      // slope changing by up to 0.1 from one 0.03 cell to the next); reaches from 0.005 to 0.205
      const x = 28.02 + rng() * 6, z = -3 + rng() * 9, y = ground.stones.body(x, z) + 0.005 + rng() * 0.15, reach = 0.005 + rng() * 0.2;
      surface.nearest(x, y, z, 5, all);
      if (Math.abs(all.gap) <= reach) {
        held++;
        surface.nearest(x, y, z, reach, some);
        expect([some.x, some.y, some.z, some.gap, some.kind]).toStrictEqual([all.x, all.y, all.z, all.gap, all.kind]);
      } else {
        refused++;
        expect(() => surface.nearest(x, y, z, reach, some)).toThrow(/^SURFACE_NONE: /);
      }
    }
    expect(held).toBeGreaterThan(100);
    expect(refused).toBeGreaterThan(100);
  });
});

describe("a walkable root", () => {
  // the ramp rises from y 0 at x 2 cm to 2 cm at 12 cm, over z -3 to 3 cm: at scale 4.2 from x 11.2 to
  // 67.2 units, rising 0.2 for each 1 along x, so 5.6 up at x 39.2; its top's way out is (-0.2, 1, 0)
  // over sqrt(1.04)
  let ground: Ground, ramp: Surface;
  beforeEach(() => { ground = new Ground(new TreeLayout([tree(standTree(rampScan(), SCALE, 0))])); ramp = new Surface(ground); });

  test("its top is the bark of its mesh, though the trees' stage-one field carries it as a height", () => {
    expect(ground.surface(39.2, 0) - terrainHeight(39.2, 0)).toBeGreaterThan(5);
    const n = Math.sqrt(1.04), up = 0.005, on = ramp.nearest(39.2 - (0.2 / n) * up, 5.6 + up / n, 0, 0.01, newSurfaceHit());
    expect(on.kind).toBe(SurfaceKind.Bark);
    expect(near([on.gap, on.x, on.y, on.z, on.nx, on.ny, on.nz], [up, 39.2, 5.6, 0, -0.2 / n, 1 / n, 0], MESH)).toBe(true);
    const off = ramp.nearest(39.2, terrainHeight(39.2, 30) + 0.005, 30, 0.01, newSurfaceHit());
    expect(off.kind).toBe(SurfaceKind.Soil);
  });

  test("the open gap under a low shelf is outside, over the soil and under the shelf's underside", () => {
    // a post 2 cm square standing 0.6 cm high carries a slab 6 cm square from 0.6 to 0.8 cm: at scale
    // 4.2 the slab overhangs from x 5.6 out to 16.8, its underside 3.36 up and its top 4.48 up
    const shelf = buildScan("shelf", mergeMeshes(boxMesh(-0.01, 0.01, -0.01, 0.006, -0.01, 0.01), boxMesh(-0.03, 0.03, 0.006, 0.008, -0.03, 0.03)));
    const s = new Surface(new Ground(new TreeLayout([tree(standTree(shelf, SCALE, 0))])));
    const soilY = terrainHeight(10, 0);
    expect(3.36 - soilY).toBeGreaterThan(2.5);
    // 1 over the soil, 2.1 or more under the slab: the soil, 1 out
    const low = s.nearest(10, soilY + 1, 0, 1.5, newSurfaceHit());
    expect([low.kind, low.gap > 0.99 && low.gap <= 1]).toStrictEqual([SurfaceKind.Soil, true]);
    // 0.36 under the slab: its underside, 0.36 out, its way out down
    const high = s.nearest(10, 3.0, 0, 0.5, newSurfaceHit());
    expect(high.kind).toBe(SurfaceKind.Bark);
    expect(near([high.gap, high.x, high.y, high.z, high.nx, high.ny, high.nz], [0.36, 10, 3.36, 0, 0, -1, 0], MESH)).toBe(true);
  });

  test("holdContact copies every contact field into out and returns out", () => {
    const src = newContact();
    src.nx = 0.25; src.ny = 0.75; src.nz = -0.5;
    src.kind = SurfaceKind.Bark; src.stone = null; src.tree = null; src.tri = 42;
    const out = newContact();
    expect(holdContact(src, out)).toBe(out);
    expect(out).toStrictEqual(src);
  });
});
