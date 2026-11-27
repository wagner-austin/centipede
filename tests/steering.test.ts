/**
 * Where the head goes, checked against values worked by hand: the speeds each driver asks for, the
 * turn-rate limit, the player's committed U-turn, steering past a boulder dead ahead, the hard limits
 * that keep the head out of rocks and off its own body, and the autopilot turning round when wedged.
 * Steering reads nothing but numbers, so it runs here without a browser.
 */
import { describe, expect, test } from "vitest";
import type { Obstacle } from "../src/rocks.js";
import { AUTO_DASH, BASE_SPEED, CLEARANCE, DRIVEN_DASH, DRIVEN_WALK, Pace, REAR_CREEP, Steering, slide } from "../src/steering.js";
import type { Point2 } from "../src/trail.js";
import { angleDiff, at } from "../src/util.js";
import { seededRandom } from "../src/world/random.js";

const DT = 1 / 60;
const rock = (x: number, z: number, r: number): Obstacle => ({ kind: "rock", x, z, y: 0, r, env: new Float32Array(8) });

/** Ease the steering's speed for `seconds` of frames from t0, returning the clock after. */
function ease(st: Steering, seconds: number, t0 = 0): number {
  let t = t0;
  for (let k = 0; k < Math.round(seconds / DT); k++) { t += DT; st.updateBehaviour(DT, t); }
  return t;
}

describe("slide", () => {
  test("heading straight into a wall runs along it, to the side the heading leans", () => {
    // the wall's normal points back at the head, which walks +z into it
    expect(slide(0, 0, -1)).toBeCloseTo(Math.PI / 2, 12);
    expect(slide(Math.PI / 4, 0, -1)).toBeCloseTo(Math.PI / 2, 12);
    expect(slide(-Math.PI / 4, 0, -1)).toBeCloseTo(-Math.PI / 2, 12);
  });

  test("heading away from or along a wall is left alone", () => {
    expect(slide(0.3, 0, 1)).toBe(0.3);
    expect(slide(Math.PI / 2, 0, -1)).toBe(Math.PI / 2);
  });

  test("over generated headings and walls, turns one heading into a wall to run along it the nearer way, and leaves the rest", () => {
    const next = seededRandom(5);
    for (let k = 0; k < 500; k++) {
      const h = (next() - 0.5) * 4 * Math.PI, a = next() * 2 * Math.PI, nx = Math.cos(a), nz = Math.sin(a);
      const out = slide(h, nx, nz);
      if (Math.sin(h) * nx + Math.cos(h) * nz >= 0) { expect(out).toBe(h); continue; }
      // along the wall: square to its normal, and the same way as the heading rather than back
      expect(Math.abs(Math.sin(out) * nx + Math.cos(out) * nz)).toBeLessThan(1e-12);
      expect(Math.sin(out) * Math.sin(h) + Math.cos(out) * Math.cos(h)).toBeGreaterThanOrEqual(0);
    }
  });
});

describe("the speed each driver asks for", () => {
  test("the player's full stick walks at DRIVEN_WALK times the base speed, rising 6.5 a second", () => {
    const st = new Steering([]);
    st.auto = false; st.drive = { heading: 0, mag: 1 };
    st.updateBehaviour(0.1, 0.1);
    expect(st.v).toBeCloseTo(0.65, 12);
    expect(st.state).toBe(Pace.Walk);
    ease(st, 2);
    expect(st.v).toBeCloseTo(BASE_SPEED * DRIVEN_WALK, 12);
  });

  test("half a stick walks at half the speed, a dash at DRIVEN_DASH, and no stick stops at 9 a second", () => {
    const st = new Steering([]);
    st.auto = false; st.drive = { heading: 0, mag: 0.5 };
    ease(st, 2);
    expect(st.v).toBeCloseTo(BASE_SPEED * DRIVEN_WALK * 0.5, 12);
    st.dash = true;
    ease(st, 2);
    expect(st.v).toBeCloseTo(DRIVEN_DASH * 0.5, 12);
    expect(st.state).toBe(Pace.Dash);
    st.drive = null;
    st.updateBehaviour(0.1, 4.1);
    expect(st.v).toBeCloseTo(DRIVEN_DASH * 0.5 - 0.9, 12);
    expect(st.state).toBe(Pace.Pause);
  });

  test("reared up, it creeps at REAR_CREEP of the walk whatever is asked", () => {
    const st = new Steering([]);
    st.auto = false; st.drive = { heading: 0, mag: 1 }; st.dash = true; st.rearing = true;
    ease(st, 3);
    expect(st.v).toBeCloseTo(BASE_SPEED * REAR_CREEP, 12);
  });

  test("the autopilot walks six seconds, then pauses or dashes, and DASH held always dashes", () => {
    const st = new Steering([]);
    let t = ease(st, 5.9);
    expect(st.state).toBe(Pace.Walk);
    expect(st.v).toBeGreaterThan(BASE_SPEED * 0.85 - 1e-9);
    expect(st.v).toBeLessThan(BASE_SPEED * 1.15 + 1e-9);
    t = ease(st, 0.2, t);
    expect([Pace.Pause, Pace.Dash]).toContain(st.state);
    st.dash = true;
    ease(st, 1, t);
    expect(st.v).toBeCloseTo(AUTO_DASH, 12);
  });

  test("the autopilot walks 5 to 14 seconds at a time, then pauses 1.2 to 3.4 or dashes 0.9 to 2.1, pausing more often", () => {
    const st = new Steering([]);
    const spells: { pace: Pace; seconds: number }[] = [];
    let t = 0, pace = st.state, since = 0;
    for (let k = 0; k < 20 * 60 * 60; k++) {
      t += DT;
      st.updateBehaviour(DT, t);
      if (st.state !== pace) { spells.push({ pace, seconds: t - since }); pace = st.state; since = t; }
    }
    const of = (p: Pace): number[] => spells.slice(1).filter(s => s.pace === p).map(s => s.seconds);
    const [walks, pauses, dashes] = [of(Pace.Walk), of(Pace.Pause), of(Pace.Dash)];
    // the first walk is the six seconds it starts with
    expect(at(spells, 0).pace).toBe(Pace.Walk);
    expect(at(spells, 0).seconds).toBeCloseTo(6, 1);
    for (const s of walks) { expect(s).toBeGreaterThan(5 - 2 * DT); expect(s).toBeLessThan(14 + 2 * DT); }
    for (const s of pauses) { expect(s).toBeGreaterThan(1.2 - 2 * DT); expect(s).toBeLessThan(3.4 + 2 * DT); }
    for (const s of dashes) { expect(s).toBeGreaterThan(0.9 - 2 * DT); expect(s).toBeLessThan(2.1 + 2 * DT); }
    // spells spread over their ranges rather than sitting at one end
    expect(Math.max(...walks) - Math.min(...walks)).toBeGreaterThan(6);
    expect(Math.max(...pauses) - Math.min(...pauses)).toBeGreaterThan(1.4);
    expect(Math.max(...dashes) - Math.min(...dashes)).toBeGreaterThan(0.8);
    // six in ten breaks are pauses
    const share = pauses.length / (pauses.length + dashes.length);
    expect(share).toBeGreaterThan(0.5);
    expect(share).toBeLessThan(0.7);
    // every break is followed by a walk
    for (let k = 1; k < spells.length; k++) {
      if (at(spells, k - 1).pace !== Pace.Walk) expect(at(spells, k).pace).toBe(Pace.Walk);
    }
  });
});

describe("the turn rate", () => {
  test("is never tighter than the legs follow: speed over 0.75 plus 0.15", () => {
    const st = new Steering([]);
    st.auto = false; st.drive = { heading: Math.PI / 2, mag: 1 };
    expect(st.turnRate(0, 0, 0, 0, [])).toBeCloseTo(0.15, 12);
    st.v = 3;
    expect(st.turnRate(0, 0, 0, 0, [])).toBeCloseTo(3 / 0.75 + 0.15, 12);
    st.v = 0.6;
    // asked a quarter turn: 3.4 per radian, within the limit
    st.drive = { heading: 0.2, mag: 1 };
    expect(st.turnRate(0, 0, 0, 0, [])).toBeCloseTo(3.4 * 0.2, 12);
  });

  test("asked to turn right round, the player's turn commits to the side it last turned", () => {
    const st = new Steering([]);
    st.auto = false; st.v = 3;
    st.drive = { heading: 0.5, mag: 1 };
    expect(st.turnRate(0, 0, 0, 0, [])).toBeGreaterThan(0);
    // 3.0 to the left is the long way round, but it keeps turning right rather than dither
    st.drive = { heading: -3.0, mag: 1 };
    expect(st.turnRate(0, 0, 0, 0, [])).toBeCloseTo(3 / 0.75 + 0.15, 12);
    st.drive = { heading: -0.5, mag: 1 };
    expect(st.turnRate(0, 0, 0, 0, [])).toBeLessThan(0);
    st.drive = { heading: 3.0, mag: 1 };
    expect(st.turnRate(0, 0, 0, 0, [])).toBeCloseTo(-(3 / 0.75 + 0.15), 12);
  });

  test("a boulder dead ahead bends the player's path to one side by the worked amount", () => {
    const st = new Steering([rock(0, 2, 0.5)]);
    st.auto = false; st.v = 3; st.drive = { heading: 0, mag: 1 };
    // distance 2, ring 0.5 + CLEARANCE, edge 0.84 of LOOK 2.2, straight ahead, a third of the autopilot's weight
    const edge = 2 - (0.5 + CLEARANCE), urgency = (1 - edge / 2.2) ** 2;
    expect(st.turnRate(0, 0, 0, 0, [])).toBeCloseTo(-urgency * 4 * 0.3, 12);
  });

  test("a boulder behind or far off changes nothing, and neither does one under the head", () => {
    const st = new Steering([rock(0, -2, 0.5), rock(0, 9, 0.5), rock(0, 0, 0.5)]);
    st.auto = false; st.v = 3; st.drive = { heading: 0, mag: 1 };
    expect(st.turnRate(0, 0, 0, 0, [])).toBe(0);
  });

  test("its own body's far segments ahead bend the player's path too", () => {
    const st = new Steering([]);
    st.auto = false; st.v = 3; st.drive = { heading: 0, mag: 1 };
    const body: Point2[] = [...Array.from({ length: 6 }, () => ({ x: 0, z: -5 })), { x: 0.2, z: 1.5 }];
    expect(st.turnRate(0, 0, 0, 0, body)).toBeLessThan(0);
  });
});

describe("the autopilot wedged", () => {
  test("two seconds of walking that moved the head under a quarter of the way turns it round", () => {
    const st = new Steering([rock(0, 1.5, 0.5)]);
    let t = 0;
    for (let k = 0; k < Math.round(2.1 / DT); k++) {
      t += DT;
      st.updateBehaviour(DT, t);
      st.turnRate(0, 0, 0, t, []);
    }
    expect(st.escapes).toBe(1);
    expect(st.hugging).toBe(0);
    // turning round: as hard as allowed, toward a heading about half a circle away
    const turn = st.turnRate(0, 0, 0, t + DT, []);
    expect(Math.abs(turn)).toBe(3);
  });

  test("a head that walks on as far as it meant to is never taken for wedged", () => {
    const st = new Steering([]);
    let t = 0, z = 0;
    for (let k = 0; k < 10 * 60; k++) {
      t += DT;
      z += st.updateBehaviour(DT, t) * DT;
      st.turnRate(0, z, 0, t, []);
    }
    expect(st.escapes).toBe(0);
  });
});

describe("the hard limits", () => {
  test("a head inside a rock's clearance ring is put on the ring, sliding along it", () => {
    const st = new Steering([rock(0, 0, 1)]);
    const pos = { x: 0, z: -0.5 };
    const h = st.constrain(pos, 0, []);
    expect(pos.x).toBe(0);
    expect(pos.z).toBeCloseTo(-(1 + CLEARANCE), 12);
    expect(Math.abs(angleDiff(h, Math.PI / 2))).toBeLessThan(1e-12);
    expect(st.contacts).toBe(1);
  });

  test("a head outside every ring is left where it is", () => {
    const st = new Steering([rock(5, 5, 1)]);
    const pos = { x: 0, z: 0 };
    expect(st.constrain(pos, 0.4, [])).toBe(0.4);
    expect(pos).toStrictEqual({ x: 0, z: 0 });
    expect(st.contacts).toBe(0);
  });

  test("a head on its own body, from the sixth segment back, is put 0.42 off that segment's spine", () => {
    const st = new Steering([]);
    const body: Point2[] = [...Array.from({ length: 5 }, () => ({ x: 9, z: 9 })), { x: 0, z: 0.2 }];
    const pos = { x: 0, z: 0 };
    st.constrain(pos, 0, body);
    expect(pos.x).toBe(0);
    expect(pos.z).toBeCloseTo(0.2 - 0.42, 12);
    expect(st.selfContacts).toBe(1);
  });

  test("a head exactly on a segment's spine has no way out to be pushed, and is left", () => {
    const st = new Steering([]);
    const body: Point2[] = [...Array.from({ length: 5 }, () => ({ x: 9, z: 9 })), { x: 1, z: 1 }];
    const pos = { x: 1, z: 1 };
    st.constrain(pos, 0, body);
    expect(pos).toStrictEqual({ x: 1, z: 1 });
    expect(st.selfContacts).toBe(0);
  });

  test("whatever ring a generated head starts in, it ends outside it", () => {
    const next = seededRandom(9);
    const st = new Steering([rock(0, 0, 1)]);
    for (let k = 0; k < 300; k++) {
      const a = next() * 2 * Math.PI, d = 0.01 + next() * 3;
      const pos = { x: Math.cos(a) * d, z: Math.sin(a) * d };
      st.constrain(pos, next() * 6, []);
      expect(Math.hypot(pos.x, pos.z)).toBeGreaterThanOrEqual(1 + CLEARANCE - 1e-12);
    }
  });
});
