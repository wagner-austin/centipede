/**
 * Body.offRocksWithin, how a foot drawn in to its reach is kept off the boulders: pushed straight out
 * from a boulder's centre to its kept-off edge (0.035 out), but no farther round that edge than where
 * it crosses the reach, so the push never carries a foot past what its leg reaches. Each expected
 * point is worked by hand from the circles, and the property over generated boulders checks the
 * result against a brute-force search round the edge. A body pushes only off the obstacles within
 * reach of it, which it gathers when it is built (board task a77014ca).
 */
import * as THREE from "three";
import { describe, expect, test } from "vitest";
import { Body } from "../src/body.js";
import { Ground } from "../src/ground.js";
import type { Obstacle } from "../src/rocks.js";
import { ORIGIN_START } from "../src/start.js";
import { TreeLayout } from "../src/tree-layout.js";
import { seededRandom } from "../src/world/random.js";

/** How far a foot keeps off a boulder's footprint, as body.ts states it. */
const BERTH = 0.035;

/** A boulder whose kept-off edge has radius `edge`, centred at (x, z). */
const boulder = (x: number, z: number, edge: number): Obstacle =>
  ({ kind: "rock", x, z, y: 0, r: edge - BERTH, env: new Float32Array(8).fill(0.3) });

/** The point (x, z) after offRocksWithin, for a hip at the origin and the given reach. */
function kept(rocks: Obstacle[], reach: number, x: number, z: number): THREE.Vector3 {
  const p = new THREE.Vector3(x, 0.25, z);
  // on open ground, no tree in the world: the boulders alone decide
  new Body(new Ground(new TreeLayout([])), rocks, ORIGIN_START).offRocksWithin(p, new THREE.Vector3(0, 0.4, 0), reach);
  return p;
}

describe("a point in a boulder's footprint", () => {
  // the edge of radius 1 round (1.5, 0) and a reach of 2 round the hip at the origin cross where
  // x = (4 - 1 + 2.25) / 3 = 1.75 and z = +-sqrt(4 - 1.75^2) = +-sqrt(0.9375)
  const CROSS = Math.sqrt(0.9375);

  test("pushed past the reach goes round the edge only as far as the reach, on its own side", () => {
    // pushed straight out, (1.9, 0.3) would go to (2.3, 0.6), 2.377 from the hip
    const p = kept([boulder(1.5, 0, 1)], 2, 1.9, 0.3);
    expect(p.x).toBeCloseTo(1.75, 12);
    expect(p.z).toBeCloseTo(CROSS, 12);
    expect(p.y).toBe(0.25);
    const q = kept([boulder(1.5, 0, 1)], 2, 1.9, -0.3);
    expect(q.x).toBeCloseTo(1.75, 12);
    expect(q.z).toBeCloseTo(-CROSS, 12);
  });

  test("pushed within the reach is pushed straight out from the centre", () => {
    // with a reach of 3 the whole edge is within it: (1.9, 0.3) goes straight out to (2.3, 0.6)
    const p = kept([boulder(1.5, 0, 1)], 3, 1.9, 0.3);
    expect(p.x).toBeCloseTo(2.3, 12);
    expect(p.z).toBeCloseTo(0.6, 12);
    // and with a reach of 2, a point on the side facing the hip stays well within it: (1.1, 0.3)
    // goes out along (-0.4, 0.3) to (0.7, 0.6)
    const q = kept([boulder(1.5, 0, 1)], 2, 1.1, 0.3);
    expect(q.x).toBeCloseTo(0.7, 12);
    expect(q.z).toBeCloseTo(0.6, 12);
  });
});

describe("a hip standing inside a wide boulder", () => {
  test("sends the point to the edge's nearest place to the hip, out of reach", () => {
    // the edge of radius 3 round (0.5, 0) holds the hip at the origin; its nearest place to the hip
    // lies straight from the centre through the hip, at (-2.5, 0), and no place on it is within 1
    const p = kept([boulder(0.5, 0, 3)], 1, 1, 0.2);
    expect(p.x).toBeCloseTo(-2.5, 12);
    expect(p.z).toBeCloseTo(0, 12);
  });
});

describe("a point in no footprint", () => {
  test("is left exactly where it was, even past the reach", () => {
    const p = kept([boulder(1.5, 0, 1)], 2, 0.7, 2.9);
    expect(p.toArray()).toStrictEqual([0.7, 0.25, 2.9]);
  });

  test("lying on the kept-off edge itself is left exactly where it was, not worked round the edge afresh", () => {
    // (2.1, 0.8) is (0.6, 0.8) from the centre, exactly the edge's radius of 1 out
    const p = kept([boulder(1.5, 0, 1)], 3, 2.1, 0.8);
    expect(p.toArray()).toStrictEqual([2.1, 0.25, 0.8]);
  });
});

describe("the obstacles a body pushes off", () => {
  test("are those within reach of it, gathered when it is built, before any step", () => {
    // a body lies along -z from a head at the origin, its middle within a leg's reach of (1.5, 0) and
    // some 30 from (30, 0), past the 4.5 from its middle body.ts states a leg can meet
    const near = boulder(1.5, 0, 1), far = boulder(30, 0, 1), body = new Body(new Ground(new TreeLayout([])), [near, far], ORIGIN_START);
    expect(body.nearRocks).toStrictEqual([near]);
    // in the near footprint, (1.9, 0.3) goes straight out to (2.3, 0.6); in the far one it stays put
    const p = new THREE.Vector3(1.9, 0.25, 0.3), q = new THREE.Vector3(30.4, 0.25, 0.3);
    body.offRocks(p);
    body.offRocks(q);
    expect(p.x).toBeCloseTo(2.3, 12);
    expect(p.z).toBeCloseTo(0.6, 12);
    expect(q.toArray()).toStrictEqual([30.4, 0.25, 0.3]);
  });
});

describe("over generated boulders and points", () => {
  test("the point ends on the edge, within the reach, and as near where the push put it as the edge within the reach allows", () => {
    const rnd = seededRandom(11);
    let rounded = 0;
    for (let k = 0; k < 300; k++) {
      // a boulder whose edge stays clear of the hip, and a point inside it within the reach
      const a = rnd() * 2 * Math.PI, c = 0.6 + rnd() * 2, edge = 0.2 + rnd() * (c - 0.3);
      const cx = Math.cos(a) * c, cz = Math.sin(a) * c, rock = boulder(cx, cz, edge);
      const b = rnd() * 2 * Math.PI, s = rnd() * edge * 0.999, x = cx + Math.cos(b) * s, z = cz + Math.sin(b) * s;
      const reach = Math.hypot(x, z) + rnd() * 0.5;
      const p = kept([rock], reach, x, z);
      // the push straight out, and the brute-force answer: of 20000 places round the edge within the
      // reach, the nearest to it
      const pushX = cx + ((x - cx) / s) * edge, pushZ = cz + ((z - cz) / s) * edge;
      let best = Infinity, bx = 0, bz = 0;
      for (let n = 0; n < 20000; n++) {
        const t = (n / 20000) * 2 * Math.PI, ex = cx + Math.cos(t) * edge, ez = cz + Math.sin(t) * edge;
        const dist = Math.hypot(ex - pushX, ez - pushZ);
        if (Math.hypot(ex, ez) <= reach && dist < best) { best = dist; bx = ex; bz = ez; }
      }
      if (Math.hypot(pushX, pushZ) > reach) rounded++;
      expect(Math.hypot(p.x - cx, p.z - cz)).toBeCloseTo(edge, 9);
      expect(Math.hypot(p.x, p.z)).toBeLessThanOrEqual(reach + 1e-9);
      // one step round the edge is 2 pi edge / 20000, under 0.0012 for any edge here
      expect(Math.hypot(p.x - bx, p.z - bz)).toBeLessThan(0.0012);
    }
    // the property was tried on pushes the reach turned back, not only on ones it left alone
    expect(rounded).toBeGreaterThan(50);
  });
});
