/**
 * Steering round trees' walls: the clearance kept from them is the walking legs' full span, worked by
 * hand from the body plan; a wall is steered from exactly as a boulder would be that stands where its
 * wide circle does; and the hard limit puts a head that came inside a wall's clearance back on it,
 * out of a concave corner too, sliding its heading along. The tree is an L-shaped solid
 * (tests/tree-fixtures.ts) at the game's scale, so its walls are the contact grid's, cell by cell.
 */
import { beforeEach, describe, expect, test } from "vitest";
import { BUG_SCALE, LEG, LEG_SPAN, legScale, segWidth } from "../src/dimensions.js";
import type { Obstacle } from "../src/rocks.js";
import { CLEARANCE, Steering, WALL_CIRCLE, WALL_CLEARANCE, WALL_PASSES, WALL_ROUNDING } from "../src/steering.js";
import { ORIGIN_START } from "../src/start.js";
import { TreeLayout, placeTrees, type PlacedTree } from "../src/tree-layout.js";
import { WORLD_SEED } from "../src/world.js";
import { METRE, buildScan, newWallHit, standTree } from "../src/tree-shape.js";
import { headingDrive } from "./drive-fixtures.js";
import { seededRandom } from "../src/world/random.js";
import { box, boxMesh, ell, openTrees, ramp } from "./tree-fixtures.js";

const rock = (x: number, z: number, r: number): Obstacle => ({ kind: "rock", x, z, y: 0, r, env: new Float32Array(8) });

// the L at scale 4.2, its foot at the origin: the box is 28 units either side of the foot, its arm
// runs on along +x to 84 between z -28 and -11.2, and the concave corner is at (28, -11.2)
const SCALE = 4.2, K = SCALE * METRE, HALF = 0.05 * K;
// a world holding the L and one holding no tree, built afresh for each case (tests/tree-fixtures.ts says why)
let TREES: TreeLayout, OPEN: TreeLayout;
beforeEach(() => {
  OPEN = openTrees();
  const placed: PlacedTree = { i: 0, j: 0, x: 0, y: 0, z: 0, shape: standTree(ell(), SCALE, 0) };
  TREES = new TreeLayout([placed]);
});

describe("the clearance kept from walls", () => {
  test("is the widest half-width plus the longest leg laid out straight, and a slack for chords", () => {
    // the trunk is widest, 0.27, from segment 4 to 9; the last walking leg is 1.75 times the first,
    // whose articles are 0.46 + 0.52 + 0.34 + 0.1 = 1.42 long: 0.27 + 2.485
    expect(segWidth(6)).toBeCloseTo(0.27 * BUG_SCALE, 12);
    expect(legScale(13)).toBeCloseTo(1.75, 12);
    expect(LEG.femur + LEG.tibia + LEG.tarsus + LEG.tip).toBeCloseTo(1.42 * BUG_SCALE, 12);
    expect(LEG_SPAN).toBeCloseTo(2.755 * BUG_SCALE, 12);
    expect(WALL_CLEARANCE).toBeCloseTo(2.805 * BUG_SCALE, 12);
    expect(WALL_CIRCLE).toBe(40);
  });
});

/**
 * How far a head passes a ring of radius `ring` round (cx, cz) the better of two ways, worked from the
 * circle's geometry: going straight on, how far its line ahead misses the ring (its distance from the
 * centre where the centre is behind it); turning away from the centre's side round a circle of radius
 * 0.75 times the legs' most push of 1.25, how far that circle misses it.
 */
function ringMargin(x: number, z: number, heading: number, cx: number, cz: number, ring: number): number {
  const hx = Math.sin(heading), hz = Math.cos(heading), dx = cx - x, dz = cz - z, across = dx * hz - dz * hx, wide = 0.75 * 1.25;
  const line = (dx * hx + dz * hz > 0 ? Math.abs(across) : Math.hypot(dx, dz)) - ring;
  // the away circle's centre stands `wide` to the side of the head the ring's centre is not
  const side = across > 0 ? -1 : 1, ax = x + side * wide * hz, az = z - side * wide * hx;
  return Math.max(line, Math.hypot(cx - ax, cz - az) - ring - wide);
}

/** The margin under which a ring may bound a head's turn, as steering-rings.test.ts works it: 1.25 times the driven dash of 5.2, plus 0.75 times 1.25 times the creep turn of 0.15, over a 60th of an own second, and 0.05 over that. */
const RING_FREE = (1.25 * 5.2 + 0.75 * 1.25 * 0.15) / 60 + 0.05;

describe("a wall ahead", () => {
  test("is steered from as a boulder standing where its wide circle does, by the player and the autopilot", () => {
    // test claim adcddc04 on board task 389b1076, upheld: the autopilot steers from the wall as from the
    // boulder everywhere. The player climbs walls, so its turn equals the boulder's only where the
    // boulder's ring bounds nothing, its margin RING_FREE or more; elsewhere the boulder, an obstacle
    // the player is kept out of, turns it the more away from the circle's centre
    const next = seededRandom(41), hit = newWallHit();
    let turned = 0, tried = 0, free = 0, bounded = 0;
    while (tried < 500) {
      // a head somewhere round the L, outside the clearance and within 6 of it, facing anywhere; the
      // last 200 within 0.3 of it, where the boulder's ring bounds the player's turn
      const x = (next() * 2 - 1) * 100, z = (next() * 2 - 1) * 60, w = TREES.wall(x, z, true, hit);
      if (w.dist < WALL_CLEARANCE || w.dist > WALL_CLEARANCE + (tried < 300 ? 6 : 0.3)) continue;
      tried++;
      const heading = next() * 2 * Math.PI;
      const circle = rock(w.x - w.nx * WALL_CIRCLE, w.z - w.nz * WALL_CIRCLE, WALL_CIRCLE + WALL_CLEARANCE - CLEARANCE);
      for (const auto of [false, true]) {
        const walled = new Steering([], TREES, seededRandom(5)), rocked = new Steering([circle], OPEN, seededRandom(5));
        for (const st of [walled, rocked]) { st.auto = auto; st.v = 2; st.drive = headingDrive(heading + 0.3, 1); }
        const turn = walled.turnRate(x, z, heading, 1, []), boulder = rocked.turnRate(x, z, heading, 1, []);
        if (auto || ringMargin(x, z, heading, circle.x, circle.z, circle.r + CLEARANCE) >= RING_FREE) {
          expect(turn).toBeCloseTo(boulder, 9);
          if (!auto) free++;
        } else {
          // the way of turning that takes the heading off the centre's bearing: turned a little that
          // way, the angle between heading and bearing grows
          const bearing = Math.atan2(circle.x - x, circle.z - z), off = (h: number): number => Math.abs(Math.atan2(Math.sin(h - bearing), Math.cos(h - bearing)));
          const away = off(heading + 1e-6) > off(heading - 1e-6) ? 1 : -1;
          expect(away * boulder).toBeGreaterThanOrEqual(away * turn - 1e-9);
          bounded++;
        }
        if (turn !== new Steering([], OPEN, seededRandom(5)).turnRate(x, z, heading, 1, [])) turned++;
      }
    }
    // and near a wall it does change the turn; both of the player's cases are met
    expect(turned).toBeGreaterThan(100);
    expect(free).toBeGreaterThan(20);
    expect(bounded).toBeGreaterThan(20);
  });

  test("is not there with no tree near", () => {
    const st = new Steering([], TREES, seededRandom(5)), open = new Steering([], OPEN, seededRandom(5));
    for (const s of [st, open]) { s.v = 2; s.drive = headingDrive(1, 1); }
    expect(st.turnRate(900, 900, 0, 1, [])).toBe(open.turnRate(900, 900, 0, 1, []));
  });

  test("ignores low walkable roots when steering away from walls", () => {
    const rootTrees = new TreeLayout([{ i: 0, j: 0, x: 0, y: 0, z: 0, shape: standTree(ramp(), SCALE, 0) }]);
    const hit = newWallHit();
    // just off the ramp's low foot: bark is within WALL_CLEARANCE, while its upright back wall is far past look-ahead
    const x = 0.02 * K - 1, z = 0;
    expect(rootTrees.wall(x, z, false, hit).dist).toBeLessThan(WALL_CLEARANCE);
    expect(rootTrees.wall(x, z, true, hit).dist).toBeGreaterThan(WALL_CLEARANCE + 8);
    const onRoot = new Steering([], rootTrees, seededRandom(5)), open = new Steering([], OPEN, seededRandom(5));
    for (const s of [onRoot, open]) { s.v = 2; s.drive = headingDrive(Math.PI / 2, 1); }
    expect(onRoot.turnRate(x, z, Math.PI / 2 - 0.2, 1, [])).toBe(open.turnRate(x, z, Math.PI / 2 - 0.2, 1, []));
  });
});

describe("the hard limit", () => {
  test("puts a head inside a trunk's clearance back on it along its normal, sliding the heading along the bark", () => {
    const st = new Steering([], TREES, seededRandom(5)), hit = newWallHit();
    // 1 out from the box's -x face on its middle line, heading in (+x is heading pi / 2)
    const pos = { x: -(HALF + 1), y: 0, z: 0 };
    // the hit is reused by every query, so what it read before the push is copied out of it
    const before = TREES.wall(pos.x, pos.z, true, hit), { nx, nz, dist } = before, cx = before.x, cz = before.z;
    expect(dist).toBeLessThan(WALL_CLEARANCE);
    // the box's -x face is flat across z 0, so the nearest point of the wall squares is straight across
    // on it, and the way out is the face's own outward normal, -x, its z exactly 0
    expect(cz).toBe(0);
    // (the distance is measured in cells and scaled to world units, so it agrees to rounding)
    expect(cx - pos.x).toBeCloseTo(dist, 9);
    expect([nx, nz]).toStrictEqual([-1, 0]);
    const h = st.constrain(pos, Math.PI / 2 + 0.3, []);
    // one push along that normal by what the head lacked sets it WALL_CLEARANCE off the face, moved
    // straight out and not along it, and no other wall is nearer
    const after = TREES.wall(pos.x, pos.z, true, hit);
    expect(after.dist).toBeCloseTo(WALL_CLEARANCE, 9);
    expect(pos.x).toBeCloseTo(cx - WALL_CLEARANCE, 9);
    expect(pos.z).toBe(0);
    expect(st.wallContacts).toBe(1);
    // heading in against the face (+x) and leaning toward -z (its z part is cos(pi / 2 + 0.3) = -sin 0.3),
    // it was turned along the bark to the side it leans: square to the normal, (0, -1), heading pi (or
    // -pi, the same way, which atan2 gives from the tangent's x of -0)
    expect(Math.abs(h)).toBe(Math.PI);
  });

  test("pushes out along +z from a z-facing wall by WALL_CLEARANCE minus the wall distance", () => {
    const st = new Steering([], TREES, seededRandom(5)), hit = newWallHit();
    const face = TREES.wall(0, HALF + 10, true, hit).z;
    const pos = { x: 0, y: 0, z: face + 1 };
    const before = TREES.wall(pos.x, pos.z, true, hit), { nx, nz, dist } = before, cz = before.z;
    expect([nx + 0, nz + 0]).toStrictEqual([0, 1]);
    expect(dist).toBeGreaterThan(0.5);
    expect(dist).toBeLessThan(WALL_CLEARANCE);
    st.constrain(pos, Math.PI, []);
    expect(pos.x).toBe(0);
    expect(pos.z).toBeCloseTo(cz + WALL_CLEARANCE, 9);
    expect(st.wallContacts).toBe(1);
  });

  test("stops without pushing when distance equals WALL_CLEARANCE minus WALL_ROUNDING", () => {
    // scale 1 / (GRID_RES * METRE) gives 1 unit per grid cell; step to the exact boundary >= target
    const thin = buildScan("thin", boxMesh(-0.005, 0.005, -0.01, 0.2, -0.05, 0.05));
    const shape = standTree(thin, 100 / METRE, 0), hit = newWallHit();
    const face0 = new TreeLayout([{ i: 0, j: 0, x: 0, y: 0, z: 0, shape }]).wall(-2, 0, true, hit).x;
    const pow2 = new TreeLayout([{ i: 0, j: 0, x: -face0, y: 0, z: 0, shape }]);
    const st = new Steering([], pow2, seededRandom(5));
    const target = WALL_CLEARANCE - WALL_ROUNDING;
    const pos = { x: -target, y: 0, z: 0 };
    while (pow2.wall(pos.x, pos.z, true, hit).dist < target) pos.x -= Number.EPSILON * 16;
    expect(pow2.wall(pos.x, pos.z, true, hit).dist).toBeGreaterThanOrEqual(target);
    expect(pow2.wall(pos.x, pos.z, true, hit).dist).toBeCloseTo(target, 12);
    st.constrain(pos, 0.3, []);
    expect(st.wallContacts).toBe(0);
  });

  test("stops after exactly WALL_PASSES pushes in a slot narrower than twice WALL_CLEARANCE", () => {
    const left = standTree(box(), SCALE, 0), right = standTree(box(), SCALE, 0);
    // two box trunks whose facing sides stand 2 units apart (< 2 * WALL_CLEARANCE = 5.61)
    const slot = new TreeLayout([
      { i: 0, j: 0, x: -(HALF + 1), y: 0, z: 0, shape: left },
      { i: 0, j: 0, x: HALF + 1, y: 0, z: 0, shape: right },
    ]);
    const st = new Steering([], slot, seededRandom(5));
    st.constrain({ x: 0, y: 0, z: 0 }, 0, []);
    expect(st.wallContacts).toBe(WALL_PASSES);
  });

  test("leaves a head already WALL_CLEARANCE off where it is", () => {
    const st = new Steering([], TREES, seededRandom(5)), hit = newWallHit();
    // step out along -x until the wall is just past the clearance
    let x = -HALF;
    while (TREES.wall(x, 0, true, hit).dist < WALL_CLEARANCE + 1e-9) x -= 0.001;
    const pos = { x, y: 0, z: 0 };
    expect(st.constrain(pos, 0.4, [])).toBe(0.4);
    expect(pos).toStrictEqual({ x, y: 0, z: 0 });
    expect(st.wallContacts).toBe(0);
  });

  test("gets every head round the world's own trunks that was clear a frame before back out of their clearance, narrow wedges of bark included", () => {
    // the head is constrained every frame, so it comes inside the clearance only by the one step it
    // took from where it was clear; at DRIVEN_DASH a 60 Hz frame is 0.087 units, and these heads step up
    // to half a unit, a frame of a fifth of a second at that speed. (A slot of bark narrower than twice
    // the clearance holds no clear point, so a head in it, which no clear head can reach, has none to go to.)
    const trees = placeTrees(WORLD_SEED, ORIGIN_START), layout = new TreeLayout(trees), next = seededRandom(7), hit = newWallHit();
    let heads = 0, most = 0;
    const perTree = 2000;
    for (const t of trees) {
      for (let k = 0; k < 400_000 && heads < perTree * (trees.indexOf(t) + 1); k++) {
        // a point round the trunk, carried out along its nearest wall's normal to up to half a unit past
        // the clearance, kept only where that leaves it clear of every wall
        const a = next() * 2 * Math.PI, r = next() * t.shape.footprint * 1.1;
        const w = layout.wall(t.x + Math.sin(a) * r, t.z + Math.cos(a) * r, true, hit), off = WALL_CLEARANCE + next() * 0.5;
        const pos = { x: w.x + w.nx * off, y: 0, z: w.z + w.nz * off };
        if (layout.wall(pos.x, pos.z, true, hit).dist < WALL_CLEARANCE) continue;
        // and one step from there, any way, that takes it inside the clearance
        const b = next() * 2 * Math.PI, s = next() * 0.5;
        pos.x += Math.sin(b) * s; pos.z += Math.cos(b) * s;
        if (layout.wall(pos.x, pos.z, true, hit).dist >= WALL_CLEARANCE) continue;
        heads++;
        const st = new Steering([], layout, seededRandom(5));
        st.constrain(pos, next() * 6, []);
        expect(layout.wall(pos.x, pos.z, true, hit).dist).toBeGreaterThanOrEqual(WALL_CLEARANCE - WALL_ROUNDING);
        most = Math.max(most, st.wallContacts);
      }
    }
    expect(heads).toBe(perTree * trees.length);
    // every head came clear before the pushes ran out
    expect(most).toBeLessThan(WALL_PASSES);
  });

  test("stops pushing once the head reads WALL_CLEARANCE off to within the rounding of a world coordinate", () => {
    // 1 out from the box's -x face moved a world's width over, where a coordinate's ulp is 1.1e-13: one
    // push sets the head on the clearance, and the distance read back from it, rounded, is no push away
    const far = new TreeLayout([{ i: 0, j: 0, x: 990, y: 0, z: 0, shape: standTree(ell(), SCALE, 0) }]);
    const st = new Steering([], far, seededRandom(5)), hit = newWallHit(), pos = { x: 990 - (HALF + 1), y: 0, z: 0 };
    st.constrain(pos, Math.PI / 2, []);
    expect(st.wallContacts).toBe(1);
    expect(Math.abs(far.wall(pos.x, pos.z, true, hit).dist - WALL_CLEARANCE)).toBeLessThanOrEqual(WALL_ROUNDING);
  });

  test("gets a head out of the concave corner where the arm meets the box", () => {
    const next = seededRandom(43), hit = newWallHit();
    for (let k = 0; k < 200; k++) {
      const st = new Steering([], TREES, seededRandom(5));
      // inside the clearance of both the box's +x face and the arm's +z face, near where they meet
      const pos = { x: HALF + next() * 8, y: 0, z: -0.02 * K + next() * WALL_CLEARANCE };
      st.constrain(pos, next() * 6, []);
      expect(TREES.wall(pos.x, pos.z, true, hit).dist).toBeGreaterThanOrEqual(WALL_CLEARANCE - 1e-6);
    }
  });
});
