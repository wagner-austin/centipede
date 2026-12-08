/**
 * Steering held to what it must do wherever it happens, and to the draws it is told to make. Turned and
 * moved anywhere in the world, the same scene steers and is held back the same way; the autopilot's
 * wander, its walking drift, its run along a rock and its turn round each come out exactly as worked
 * by hand from the seeded noise and generator it is built with (makeNoise3(3) and seededRandom(99)).
 */
import { beforeEach, describe, expect, test } from "vitest";
import type { TreeLayout } from "../src/tree-layout.js";
import type { Obstacle } from "../src/rocks.js";
import { BASE_SPEED, CLEARANCE, Steering } from "../src/steering.js";
import type { Point3 } from "../src/trail.js";
import { angleDiff, makeNoise3 } from "../src/util.js";
import { seededRandom } from "../src/world/random.js";
import { headingDrive } from "./drive-fixtures.js";
import { openTrees } from "./tree-fixtures.js";

const DT = 1 / 60;
// open floor, the real ground with no trees and so no walls, made afresh for each case
// (tests/tree-fixtures.ts says why)
let OPEN: TreeLayout;
beforeEach(() => { OPEN = openTrees(); });
const rock = (x: number, z: number, r: number): Obstacle => ({ kind: "rock", x, z, y: 0, r, env: new Float32Array(8) });

/**
 * A point turned by θ about the origin the way a heading's direction (sin h, cos h) turns when θ is added
 * to the heading, then moved by (dx, dz): (sin h, cos h) goes to (sin(h + θ), cos(h + θ)).
 */
function moved(p: Point3, θ: number, dx: number, dz: number): Point3 {
  return { x: p.x * Math.cos(θ) + p.z * Math.sin(θ) + dx, y: p.y, z: p.z * Math.cos(θ) - p.x * Math.sin(θ) + dz };
}

/** A scene on level floor: the head, its heading, rocks near it, and a body whose segments lie round it. */
interface Scene { readonly head: Point3; readonly heading: number; readonly rocks: Obstacle[]; readonly body: Point3[] }

/** A scene drawn from `next`: the head within 3 of the origin, three rocks and twelve segments within reach of it. */
function scene(next: () => number): Scene {
  const head = { x: (next() - 0.5) * 6, y: 0, z: (next() - 0.5) * 6 };
  const near = (reach: number): Point3 => ({ x: head.x + (next() - 0.5) * 2 * reach, y: 0, z: head.z + (next() - 0.5) * 2 * reach });
  const rocks = Array.from({ length: 3 }, () => { const p = near(3); return rock(p.x, p.z, 0.2 + next() * 0.6); });
  return { head, heading: (next() - 0.5) * 2 * Math.PI, rocks, body: Array.from({ length: 12 }, () => near(2)) };
}

/** The same scene turned by θ and moved by (dx, dz). */
function turned(s: Scene, θ: number, dx: number, dz: number): Scene {
  return {
    head: moved(s.head, θ, dx, dz), heading: s.heading + θ,
    rocks: s.rocks.map(r => { const p = moved(r, θ, dx, dz); return rock(p.x, p.z, r.r); }),
    body: s.body.map(p => moved(p, θ, dx, dz)),
  };
}

describe("steering wherever it happens", () => {
  const next = seededRandom(17);
  const cases = Array.from({ length: 150 }, () => ({ s: scene(next), θ: next() * 2 * Math.PI, dx: (next() - 0.5) * 40, dz: (next() - 0.5) * 40, wish: (next() - 0.5) * 2 * Math.PI }));

  test("the same scene turned and moved anywhere asks the same turn, of the autopilot and of the player", () => {
    let followed = 0;
    for (const { s, θ, dx, dz, wish } of cases) {
      const o = turned(s, θ, dx, dz);
      for (const auto of [true, false]) {
        const a = new Steering(s.rocks, OPEN, seededRandom(99)), b = new Steering(o.rocks, OPEN, seededRandom(99));
        for (const [st, w] of [[a, wish], [b, wish + θ]] as const) { st.v = 2.5; st.auto = auto; st.drive = headingDrive(w, 1); }
        const want = a.turnRate(s.head.x, s.head.z, s.heading, 0.7, s.body);
        expect(b.turnRate(o.head.x, o.head.z, o.heading, 0.7, o.body)).toBeCloseTo(want, 9);
        expect(b.hugging).toBe(a.hugging);
        followed += a.hugging;
      }
    }
    // some scenes put a ring within half a unit, where the autopilot runs along the rock instead
    expect(followed).toBeGreaterThan(10);
  });

  test("the same scene turned and moved anywhere is held back to the same place, turned and moved with it", () => {
    let contacts = 0, selfContacts = 0;
    for (const { s, θ, dx, dz } of cases) {
      const o = turned(s, θ, dx, dz);
      const a = new Steering(s.rocks, OPEN, seededRandom(99)), b = new Steering(o.rocks, OPEN, seededRandom(99));
      const pa = { ...s.head }, pb = { ...o.head };
      const ha = a.constrain(pa, s.heading, s.body), hb = b.constrain(pb, o.heading, o.body);
      const want = moved(pa, θ, dx, dz);
      expect(pb.x).toBeCloseTo(want.x, 9);
      expect(pb.z).toBeCloseTo(want.z, 9);
      expect(angleDiff(hb, ha + θ)).toBeCloseTo(0, 9);
      expect([b.contacts, b.selfContacts]).toStrictEqual([a.contacts, a.selfContacts]);
      contacts += a.contacts; selfContacts += a.selfContacts;
    }
    // both limits were met, so both were checked
    expect(contacts).toBeGreaterThan(10);
    expect(selfContacts).toBeGreaterThan(10);
  });
});

describe("the autopilot's own draws", () => {
  const noise = makeNoise3(3);
  const wander = (t: number): number => 1.1 * noise(t * 0.23, 0.5, 4.2) + 0.5 * noise(t * 0.8, 9.1, 1.3);

  test("with nothing near, it turns by its two-octave wander of the clock", () => {
    const st = new Steering([], OPEN, seededRandom(99));
    st.v = 100;
    // under two seconds in, before its first wedge check
    for (let k = 0; k < 40; k++) expect(st.turnRate(0, 0, 0, k * 0.049, [])).toBeCloseTo(wander(k * 0.049), 12);
  });

  test("walking, it asks for the base speed times a drift between 0.85 and 1.15 that wanders with the clock", () => {
    const st = new Steering([], OPEN, seededRandom(99));
    for (let k = 1; k <= 40; k++) {
      const t = k * 0.13, want = BASE_SPEED * (0.85 + 0.3 * (noise(t * 0.21, 1.7, 0) * 0.5 + 0.5));
      // already at the speed it should ask for, a thousandth of a second leaves it there
      st.v = want;
      expect(st.updateBehaviour(1e-3, t)).toBeCloseTo(want, 12);
    }
  });

  // Its generator's first draw is 0.2605, under the 0.45 that decides to follow, so a fresh autopilot whose
  // head is within half a unit of a ring runs along that rock from its first turn. The rock of radius 0.4
  // sits at the origin and the head south of it, at -z, so the way from rock to head is (0, -1) and the
  // tangent is along x. Facing +x the rock is on its left; facing -x, on its right.
  test.each([
    [0.18, Math.PI / 2, -1], [0.38, Math.PI / 2, -1], [0.18, -Math.PI / 2, 1], [0.38, -Math.PI / 2, 1],
  ])("an edge %f outside the ring, heading %f, turns by 0.35 of its wander, the lean, and v over d toward the rock", (edge, heading, toward) => {
    const st = new Steering([rock(0, 0, 0.4)], OPEN, seededRandom(99));
    st.v = 3;
    const d = 0.4 + CLEARANCE + edge, t = 0.5;
    // the lean toward the rock is 2.5 per unit past the held 0.18; the wanted heading leans that much off
    // the tangent, so the turn toward it is atan(lean), three times over, and circling takes v / d more
    const lean = (edge - 0.18) * 2.5;
    expect(st.turnRate(0, -d, heading, t, [])).toBeCloseTo(0.35 * wander(t) + toward * (3 * Math.atan(lean) + 3 / d), 9);
    expect(st.hugging).toBe(1);
  });

  test("each turn round heads back the way it came, give or take 0.6, spread across that", () => {
    const st = new Steering([], OPEN, seededRandom(99));
    // facing 1 rather than +z, so the half circle is measured from the heading and not from nothing
    const h = 1, offsets: number[] = [];
    let t = 0;
    while (offsets.length < 40) {
      t += DT;
      st.updateBehaviour(DT, t);
      const before = st.escapes;
      st.turnRate(0, 0, h, t, []);
      // facing exactly back, its turn is three times the way off its new heading, inside every limit
      // while it walks fast enough that the legs allow 1.8 a second
      if (st.escapes > before && st.v > 1.4) offsets.push(st.turnRate(0, 0, h + Math.PI, t, []) / 3);
    }
    for (const o of offsets) expect(Math.abs(o)).toBeLessThanOrEqual(0.6 + 1e-9);
    expect(Math.max(...offsets) - Math.min(...offsets)).toBeGreaterThan(0.9);
    expect(Math.abs(offsets.reduce((a, b) => a + b, 0) / offsets.length)).toBeLessThan(0.2);
  });
});
