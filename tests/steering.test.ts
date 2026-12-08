/**
 * Where the head goes, checked against values worked by hand: the speeds each driver asks for, the
 * turn-rate limit, the player's committed U-turn, steering past a boulder dead ahead, the hard limits
 * that keep the head out of rocks and off its own body, and the autopilot turning round when wedged.
 * Steering reads nothing but numbers, so it runs here without a browser.
 */
import * as THREE from "three";
import { beforeEach, describe, expect, test } from "vitest";
import type { TreeLayout } from "../src/tree-layout.js";
import type { Obstacle } from "../src/rocks.js";
import {
  AUTO_DASH, BASE_SPEED, CLEARANCE, DRIVEN_DASH, DRIVEN_WALK, LOOK, Pace, REVERSE_SPEED, REVERSE_TURN_RATE, SELF_CLEAR, STEER_RATE, Steering, slide, type Footing,
} from "../src/steering.js";
import { SurfaceKind } from "../src/surface.js";
import type { Point3 } from "../src/trail.js";
import { angleDiff, held } from "../src/util.js";
import { seededRandom } from "../src/world/random.js";
import { steerDrive } from "./drive-fixtures.js";
import { openTrees } from "./tree-fixtures.js";

const DT = 1 / 60;
// open floor, the real ground with no trees and so no walls, made afresh for each case
// (tests/tree-fixtures.ts says why)
let OPEN: TreeLayout;
beforeEach(() => { OPEN = openTrees(); });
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
    const st = new Steering([], OPEN, seededRandom(99));
    st.auto = false; st.drive = steerDrive(0, 1);
    st.updateBehaviour(0.1, 0.1);
    expect(st.v).toBeCloseTo(0.65, 12);
    expect(st.dir).toBe(1);
    expect(st.state).toBe(Pace.Walk);
    ease(st, 2);
    expect(st.v).toBeCloseTo(BASE_SPEED * DRIVEN_WALK, 12);
  });

  test("half a stick walks at half the speed, a dash at DRIVEN_DASH, and no stick stops at 9 a second", () => {
    const st = new Steering([], OPEN, seededRandom(99));
    st.auto = false; st.drive = steerDrive(0, 0.5);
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

  test("negative throttle reverses slowly at REVERSE_SPEED and eases smoothly back to zero", () => {
    const st = new Steering([], OPEN, seededRandom(99));
    st.auto = false; st.dash = true; st.drive = steerDrive(0, -1);
    ease(st, 1);
    expect(st.dir).toBe(-1);
    expect(st.v).toBeCloseTo(REVERSE_SPEED, 12);
    expect(st.state).toBe(Pace.Walk);
    st.drive = null;
    st.updateBehaviour(0.1, 1.1);
    expect(st.v).toBeCloseTo(REVERSE_SPEED - 0.9, 12);
    ease(st, 1, 1.1);
    expect(st.v).toBe(0);
    expect(st.dir).toBe(1);
  });

  test("the autopilot walks six seconds, then pauses or dashes, and DASH held always dashes", () => {
    const st = new Steering([], OPEN, seededRandom(99));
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

  test("the autopilot walks 5 to 14 seconds at a time, then pauses 8 to 20 or dashes 0.9 to 2.1, pausing more often", () => {
    const st = new Steering([], OPEN, seededRandom(99));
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
    expect(held(spells[0], 0, spells.length).pace).toBe(Pace.Walk);
    expect(held(spells[0], 0, spells.length).seconds).toBeCloseTo(6, 1);
    for (const s of walks) { expect(s).toBeGreaterThan(5 - 2 * DT); expect(s).toBeLessThan(14 + 2 * DT); }
    for (const s of pauses) { expect(s).toBeGreaterThan(8 - 2 * DT); expect(s).toBeLessThan(20 + 2 * DT); }
    for (const s of dashes) { expect(s).toBeGreaterThan(0.9 - 2 * DT); expect(s).toBeLessThan(2.1 + 2 * DT); }
    // spells spread over their ranges rather than sitting at one end
    expect(Math.max(...walks) - Math.min(...walks)).toBeGreaterThan(6);
    expect(Math.max(...pauses) - Math.min(...pauses)).toBeGreaterThan(8);
    expect(Math.max(...dashes) - Math.min(...dashes)).toBeGreaterThan(0.8);
    // seven in ten breaks are calm standing-still pauses
    const share = pauses.length / (pauses.length + dashes.length);
    expect(share).toBeGreaterThan(0.6);
    expect(share).toBeLessThan(0.8);
    // every break is followed by a walk
    for (let k = 1; k < spells.length; k++) {
      if (held(spells[k - 1], k - 1, spells.length).pace !== Pace.Walk) expect(held(spells[k], k, spells.length).pace).toBe(Pace.Walk);
    }
  });
});

describe("the turn rate", () => {
  test("is never tighter than the legs follow: speed over 0.75 plus 0.15", () => {
    const st = new Steering([], OPEN, seededRandom(99));
    st.auto = false; st.drive = steerDrive(1, 1);
    expect(st.turnRate(0, 0, 0, 0, [])).toBeCloseTo(0.15, 12);
    st.v = 0.6;
    expect(st.turnRate(0, 0, 0, 0, [])).toBeCloseTo(0.6 / 0.75 + 0.15, 12);
    st.v = 3;
    // full body-relative left steer: STEER_RATE within the turn limit
    expect(st.turnRate(0, 0, 0, 0, [])).toBeCloseTo(STEER_RATE, 12);
    st.drive = steerDrive(-0.5, 1);
    expect(st.turnRate(0, 0, 0, 0, [])).toBeCloseTo(-0.5 * STEER_RATE, 12);
  });

  test("reverseTurnRate scales steer within the turn limit and returns 0 when auto or idle", () => {
    const st = new Steering([], OPEN, seededRandom(99));
    expect(st.reverseTurnRate()).toBe(0);
    st.auto = false;
    expect(st.reverseTurnRate()).toBe(0);
    st.drive = steerDrive(1, -1);
    expect(st.reverseTurnRate()).toBeCloseTo(0.15, 12);
    st.v = REVERSE_SPEED;
    expect(st.reverseTurnRate()).toBeCloseTo(REVERSE_TURN_RATE, 12);
    st.drive = steerDrive(-0.5, -1);
    expect(st.reverseTurnRate()).toBeCloseTo(-0.5 * REVERSE_TURN_RATE, 12);
  });

  test("constrainTail passes freely on bark, slides off floor rocks and front body segments, and blocks dead-on hits", () => {
    const st = new Steering([rock(0, -1, 0.5)], OPEN, seededRandom(99));
    // On bark, tail extension is unrestricted.
    const onBark = { x: 0, y: 10, z: -1 };
    expect(st.constrainTail(onBark, { x: 0, y: 10, z: -0.97 }, true, [])).toBe(true);
    // Floor rock dead-on behind prev (ring at z = -1 + 0.5 + 0.66 = 0.16): pushed back to prev -> blocked.
    const blocked = { x: 0, y: 0, z: 0.13 };
    expect(st.constrainTail(blocked, { x: 0, y: 0, z: 0.16 }, false, [])).toBe(false);
    // Floor rock at exact centre (d === 0) is skipped cleanly without NaN.
    const atCentre = { x: 0, y: 0, z: -1 };
    expect(st.constrainTail(atCentre, { x: 0, y: 0, z: -0.97 }, false, [])).toBe(true);
    // Floor rock off to the side pushes tail laterally while preserving backward progress.
    const graze = { x: 1.14, y: 0, z: -0.9 };
    expect(st.constrainTail(graze, { x: 1.14, y: 0, z: -0.87 }, false, [])).toBe(true);
    expect(Math.hypot(graze.x, graze.z + 1)).toBeCloseTo(0.5 + CLEARANCE, 9);
    // Front body segment blocks tail when directly behind, ignores exact overlap (d === 0) and far segments.
    const front = [{ x: 5, y: 0, z: -1 }, { x: 5, y: 0, z: 5 }];
    const hitSelf = { x: 5, y: 0, z: -0.8 };
    expect(st.constrainTail(hitSelf, { x: 5, y: 0, z: -0.77 }, false, front)).toBe(false);
    const samePt = { x: 5, y: 0, z: -1 };
    expect(st.constrainTail(samePt, { x: 5, y: 0, z: -0.97 }, false, front)).toBe(true);
  });

  test("a boulder dead ahead bends the player's path to one side by the worked amount", () => {
    const st = new Steering([rock(0, 2.5, 0.5)], OPEN, seededRandom(99));
    st.auto = false; st.v = 3; st.drive = steerDrive(0, 1);
    // distance 2.5, ring 0.5 + CLEARANCE, edge inside LOOK, straight ahead, three tenths of the autopilot's weight
    const edge = 2.5 - (0.5 + CLEARANCE), urgency = (1 - edge / LOOK) ** 2;
    expect(st.turnRate(0, 0, 0, 0, [])).toBeCloseTo(-urgency * 4 * 0.3, 12);
  });

  test("a boulder behind or far off changes nothing, and neither does one under the head", () => {
    const st = new Steering([rock(0, -2, 0.5), rock(0, 9, 0.5), rock(0, 0, 0.5)], OPEN, seededRandom(99));
    st.auto = false; st.v = 3; st.drive = steerDrive(0, 1);
    expect(st.turnRate(0, 0, 0, 0, [])).toBe(0);
  });

  test("its own body's far segments ahead bend the player's path too", () => {
    const st = new Steering([], OPEN, seededRandom(99));
    st.auto = false; st.v = 3; st.drive = steerDrive(0, 1);
    const body: Point3[] = [...Array.from({ length: 6 }, () => ({ x: 0, y: 0, z: -5 })), { x: 0.2, y: 0, z: 1.5 }];
    expect(st.turnRate(0, 0, 0, 0, body)).toBeLessThan(0);
  });

  test("on bark, far body segments on the same bark plane bend the player away while segments off the plane are ignored", () => {
    const st = new Steering([], OPEN, seededRandom(99));
    st.auto = false; st.v = 3;
    st.drive = steerDrive(0, 1);
    const head = { x: 0, y: 10, z: 0, nx: 0, ny: 0, nz: 1, kind: SurfaceKind.Bark };
    st.bark = { head, fwd: new THREE.Vector3(0, 1, 0), overHead: (out: THREE.Vector3): THREE.Vector3 => out.set(0, 10, 0.2) };
    const farBehind = Array.from({ length: 6 }, () => ({ x: 0, y: 5, z: 0 }));
    const offPlane: Point3[] = [...farBehind, { x: -0.2, y: 11.2, z: SELF_CLEAR + 0.5 }];
    expect(st.turnRate(0, 0, 0, 0, offPlane)).toBeCloseTo(0, 12);
    const farSide: Point3[] = [...farBehind, { x: -0.2, y: 11.2, z: -0.3 }];
    expect(st.turnRate(0, 0, 0, 0, farSide)).toBeCloseTo(0, 12);
    const inPlane: Point3[] = [...farBehind, { x: -0.2, y: 11.2, z: 0 }];
    expect(st.turnRate(0, 0, 0, 0, inPlane)).toBeLessThan(0);

    // Constrain on bark also ignores a trailing segment on the opposite side of a thin twig (q.y < 0)
    // while still pushing off a segment on the same face (q.y >= 0).
    const posFar = { x: 0, y: 10, z: 0.2 };
    st.constrain(posFar, 0, [...farBehind, { x: 0.1, y: 10.1, z: -0.2 }]);
    expect(st.selfContacts).toBe(0);
    const posSame = { x: 0, y: 10, z: 0.2 };
    st.constrain(posSame, 0, [...farBehind, { x: 0.1, y: 10.1, z: 0.2 }]);
    expect(st.selfContacts).toBe(1);
  });
});

/**
 * The turn an obstacle adds, worked by hand: a head at the origin facing +z, its right along +x, an
 * obstacle of ring `ring` at (x, z), weighted `weight`.
 */
function worked(x: number, z: number, ring: number, weight: number): number {
  const d = Math.hypot(x, z), edge = d - ring, ahead = z / d;
  if (edge > LOOK || ahead < -0.15) return 0;
  const side = x < 0 ? -1 : 1;
  return -side * (1 - Math.max(edge, 0) / LOOK) ** 2 * (0.35 + 0.65 * ahead) * 4 * weight;
}

/** The autopilot's turn with these rocks and body, less its turn with neither: what they add. */
function autoAdded(rocks: Obstacle[], body: Point3[]): number {
  const bare = new Steering([], OPEN, seededRandom(99)), st = new Steering(rocks, OPEN, seededRandom(99));
  bare.v = 100; st.v = 100;
  return st.turnRate(0, 0, 0, 0, body) - bare.turnRate(0, 0, 0, 0, []);
}

/** The player's turn toward straight ahead with this rock, less with none: what it adds. */
function playerAdded(r: Obstacle): number {
  const st = new Steering([r], OPEN, seededRandom(99)), bare = new Steering([], OPEN, seededRandom(99));
  for (const s of [st, bare]) { s.auto = false; s.v = 100; s.drive = steerDrive(0, 1); }
  return st.turnRate(0, 0, 0, 0, []) - bare.turnRate(0, 0, 0, 0, []);
}

describe("what an obstacle adds to the turn", () => {
  // [x, z] of a rock of radius 0.5, a ring of 0.5 + CLEARANCE, its ring's edge 0.5 or more away: inside
  // 0.5 the autopilot may follow the edge instead, which the next describe checks
  const clear: [number, number][] = [[0, 2.2], [1.2, 1.7], [-1.2, 1.7], [1.99, -0.2], [-2.9, 0.4], [1.2, 2.2]];
  // ring edges inside 0.5 and inside the ring itself, where the player's urgency is at its most
  const close: [number, number][] = [[1.6, 0.4], [0.3, 0.9], [-0.2, 0.5]];

  test.each(clear)("a rock at (%f, %f) bends the autopilot by the worked amount, and the player by three tenths of it", (x, z) => {
    expect(autoAdded([rock(x, z, 0.5)], [])).toBeCloseTo(worked(x, z, 0.5 + CLEARANCE, 1), 12);
    expect(playerAdded(rock(x, z, 0.5))).toBeCloseTo(worked(x, z, 0.5 + CLEARANCE, 0.3), 12);
  });

  test.each(close)("a rock at (%f, %f), close or overlapping, bends the player by the worked amount", (x, z) => {
    expect(playerAdded(rock(x, z, 0.5))).toBeCloseTo(worked(x, z, 0.5 + CLEARANCE, 0.3), 12);
  });

  test("a rock just behind the head's side still counts and one a little farther back does not", () => {
    // ahead is the cosine off the heading: -0.1 counts, -0.2 is behind the cut at -0.15
    expect(autoAdded([rock(2 * Math.sqrt(0.99), -0.2, 0.5)], [])).toBeLessThan(0);
    expect(autoAdded([rock(2 * Math.sqrt(0.96), -0.4, 0.5)], [])).toBe(0);
  });

  test("a rock whose ring edge is just inside LOOK counts and one just past it does not", () => {
    expect(autoAdded([rock(0, LOOK - 0.1 + 0.5 + CLEARANCE, 0.5)], [])).toBeLessThan(0);
    expect(autoAdded([rock(0, LOOK + 0.1 + 0.5 + CLEARANCE, 0.5)], [])).toBe(0);
  });

  test("the autopilot keeps clear of its body from the seventh segment back, by the worked amount at seven tenths", () => {
    const far = (seg: number, p: Point3): Point3[] => [...Array.from({ length: seg }, () => ({ x: 50, y: 0, z: -50 })), p];
    expect(autoAdded([], far(5, { x: 0.3, y: 0, z: 1.2 }))).toBe(0);
    expect(autoAdded([], far(6, { x: 0.3, y: 0, z: 1.2 }))).toBeCloseTo(worked(0.3, 1.2, 0.95, 0.7), 12);
    expect(autoAdded([], far(6, { x: -0.6, y: 0, z: 1.5 }))).toBeCloseTo(worked(-0.6, 1.5, 0.95, 0.7), 12);
  });
});

describe("the autopilot wedged", () => {
  test("two seconds of walking that moved the head under a quarter of the way turns it round", () => {
    const st = new Steering([rock(0, 1.5, 0.5)], OPEN, seededRandom(99));
    let t = 0;
    for (let k = 0; k < Math.round(2.1 / DT); k++) {
      t += DT;
      st.updateBehaviour(DT, t);
      st.turnRate(0, 0, 0, t, []);
    }
    expect(st.escapes).toBe(1);
    expect(st.hugging).toBe(0);
    // turning round, toward a heading about half a circle away: the rock's ring of 0.5 + 0.66 lies
    // 0.34 dead ahead, and even the tightest turn, a circle of 0.75 * 1.25 (the legs push up to 1.25
    // times the speed asked), comes within hypot(0.9375, 1.5) - 0.9375 = 0.83 of the rock, 0.33
    // inside the ring: so it turns at the whole limit, v / 0.75 + 0.15, past the turn round's own 3
    // (board task 27d49884, claim 8f6be079)
    const turn = st.turnRate(0, 0, 0, t + DT, []);
    expect(Math.abs(turn)).toBeCloseTo(st.v / 0.75 + 0.15, 12);
    expect(Math.abs(turn)).toBeGreaterThan(3);
  });

  test("a wedge check begun on the floor starts again when the head goes onto bark, and is read there", () => {
    // the head stands still throughout: 1.9 s on the floor, then on a trunk's face, where the body
    // rides 0.1 over the floor point the check began from. Begun again on bark at 1.9, the check is
    // read at 3.9, two seconds on: never against the floor's from 0, whose 0.1 would be under a
    // quarter of the way and turn it round at 2
    const st = new Steering([], OPEN, seededRandom(99));
    const on: Footing = { head: { x: 0, y: 0.1, z: 0, nx: 1, ny: 0, nz: 0, kind: SurfaceKind.Bark }, fwd: new THREE.Vector3(0, 1, 0), overHead: (out) => out.set(0, 0.1, 0) };
    const walk = (from: number, to: number): void => {
      for (let k = Math.round(from / DT); k < Math.round(to / DT); k++) {
        st.updateBehaviour(DT, (k + 1) * DT);
        st.turnRate(0, 0, 0, (k + 1) * DT, []);
      }
    };
    walk(0, 1.9);
    st.bark = on;
    walk(1.9, 2.2);
    expect([st.escapes, st.hugging]).toStrictEqual([0, 0]);
    walk(2.2, 4);
    expect(st.escapes).toBe(1);
  });

  test("a head that walks on as far as it meant to is never taken for wedged", () => {
    const st = new Steering([], OPEN, seededRandom(99));
    let t = 0, z = 0;
    for (let k = 0; k < 10 * 60; k++) {
      t += DT;
      z += st.updateBehaviour(DT, t) * DT;
      st.turnRate(0, z, 0, t, []);
    }
    expect(st.escapes).toBe(0);
  });

  test("a head that moved a third of the way it meant is walking, and one that moved a fifth is wedged", () => {
    for (const [share, escapes] of [[0.34, 0], [0.2, 1]] as const) {
      const st = new Steering([], OPEN, seededRandom(99));
      let t = 0, z = 0;
      for (let k = 0; k < Math.round(2.1 / DT); k++) {
        t += DT;
        z += st.updateBehaviour(DT, t) * DT * share;
        st.turnRate(0, z, 0, t, []);
      }
      expect(st.escapes).toBe(escapes);
    }
  });

  test("a head that meant to go under 1 in its two seconds is not wedged, however still it stood", () => {
    // from rest, rising 6.5 a second to about 2.3: 0.4 s of walking means about 0.5, 1 s about 1.9
    for (const [walked, escapes] of [[0.4, 0], [1, 1]] as const) {
      const st = new Steering([], OPEN, seededRandom(99));
      ease(st, walked);
      st.turnRate(0, 0, 0, 2, []);
      expect(st.escapes).toBe(escapes);
    }
  });

  test("a turn round lasts 1.6 seconds, and then the autopilot wanders gently again", () => {
    const st = new Steering([], OPEN, seededRandom(99));
    let t = 0;
    while (st.escapes === 0) { t += DT; st.updateBehaviour(DT, t); st.turnRate(0, 0, 0, t, []); }
    expect(Math.abs(st.turnRate(0, 0, 0, t + 1.55, []))).toBe(3);
    // its own wandering turns at most 1.1 + 0.5 a second
    expect(Math.abs(st.turnRate(0, 0, 0, t + 1.65, []))).toBeLessThan(1.6);
  });
});

/**
 * Walk an autopilot head for `seconds` through a lattice of rocks `spacing` apart, as the centipede
 * walks it: speed, turn, a step along the heading, the hard limits, and a wrap back by three lattice
 * cells when it walks out of the middle one, as the world wraps. Returns, per frame, whether it was
 * following an edge and how far its nearest ring's edge was.
 */
function roam(rocks: Obstacle[], spacing: number, seconds: number): { st: Steering; frames: { hugging: number; edge: number }[] } {
  const st = new Steering(rocks, openTrees(), seededRandom(99));
  const frames: { hugging: number; edge: number }[] = [];
  const period = 3 * spacing, half = period / 2;
  const wrap = (c: number): number => c > half ? -period : c < -half ? period : 0;
  let t = 0, h = 0;
  const pos = { x: 0.5, y: 0, z: 0.5 };
  for (let k = 0; k < Math.round(seconds / DT); k++) {
    t += DT;
    const v = st.updateBehaviour(DT, t);
    h += st.turnRate(pos.x, pos.z, h, t, []) * DT;
    pos.x += Math.sin(h) * v * DT; pos.z += Math.cos(h) * v * DT;
    h = st.constrain(pos, h, []);
    const dx = wrap(pos.x), dz = wrap(pos.z);
    pos.x += dx; pos.z += dz; st.shift(dx, dz);
    const edge = Math.min(...rocks.map(r => Math.hypot(r.x - pos.x, r.z - pos.z) - r.r - CLEARANCE));
    frames.push({ hugging: st.hugging, edge });
  }
  return { st, frames };
}

describe("the autopilot among rocks", () => {
  // rocks of radius 0.4, 4 apart: 9 by 9 of them reach past what the head looks at from the middle three
  const lattice: Obstacle[] = [];
  for (let i = -4; i <= 4; i++) for (let j = -4; j <= 4; j++) lattice.push(rock(i * 4 + 2, j * 4 + 2, 0.4));
  const { st, frames } = roam(lattice, 4, 300);
  const hugged = frames.filter(f => f.hugging === 1).map(f => f.edge).sort((a, b) => a - b);
  const spells: number[] = [];
  frames.forEach((f, k) => {
    if (f.hugging === 0) return;
    if (k === 0 || held(frames[k - 1], k - 1, frames.length).hugging === 0) spells.push(0);
    spells[spells.length - 1] = held(spells[spells.length - 1], spells.length - 1, spells.length) + 1;
  });

  test("sometimes runs along a rock it meets, each time for at most six seconds", () => {
    // neighbouring rings are 1.7 or more apart beyond the held edge, so no two follows run together
    expect(spells.length).toBeGreaterThanOrEqual(5);
    for (const n of spells) expect(n * DT).toBeLessThanOrEqual(6 + 2 * DT);
  });

  test("runs along a rock holding its edge 0.18 outside the ring, as it is told to", () => {
    expect(held(hugged[Math.floor(hugged.length / 2)], Math.floor(hugged.length / 2), hugged.length)).toBeGreaterThan(0.18 - 0.06);
    expect(held(hugged[Math.floor(hugged.length / 2)], Math.floor(hugged.length / 2), hugged.length)).toBeLessThan(0.18 + 0.06);
    expect(held(hugged[Math.floor(hugged.length * 0.9)], Math.floor(hugged.length * 0.9), hugged.length)).toBeLessThan(0.3);
  });

  test("bends round rocks rather than scraping them: the hard limit pushes it out in under one frame in two hundred", () => {
    expect(st.contacts / frames.length).toBeLessThan(0.005);
  });
});

describe("the hard limits", () => {
  test("a head inside a rock's clearance ring is put on the ring, sliding along it", () => {
    const st = new Steering([rock(0, 0, 1)], OPEN, seededRandom(99));
    const pos = { x: 0, y: 0, z: -0.5 };
    const h = st.constrain(pos, 0, []);
    expect(pos.x).toBe(0);
    expect(pos.z).toBeCloseTo(-(1 + CLEARANCE), 12);
    expect(Math.abs(angleDiff(h, Math.PI / 2))).toBeLessThan(1e-12);
    expect(st.contacts).toBe(1);
  });

  test("a head the limits have just put on a ring, or off its body, is outside and not met again", () => {
    // pushed straight back along an axis, the head lands exactly on the ring and exactly 0.42 off the spine
    const st = new Steering([rock(0, 0, 1)], OPEN, seededRandom(99));
    const body: Point3[] = [...Array.from({ length: 5 }, () => ({ x: 9, y: 0, z: 9 })), { x: 5, y: 0, z: 0.5 }];
    const pos = { x: 0, y: 0, z: -0.5 }, off = { x: 5, y: 0, z: 0.2 };
    st.constrain(pos, 0, []); st.constrain(off, 0, body);
    expect([st.contacts, st.selfContacts]).toStrictEqual([1, 1]);
    const ring = { ...pos }, spine = { ...off };
    st.constrain(pos, 0, []); st.constrain(off, 0, body);
    expect([st.contacts, st.selfContacts]).toStrictEqual([1, 1]);
    expect([pos, off]).toStrictEqual([ring, spine]);
  });

  test("a head outside every ring is left where it is", () => {
    const st = new Steering([rock(5, 5, 1)], OPEN, seededRandom(99));
    const pos = { x: 0, y: 0, z: 0 };
    expect(st.constrain(pos, 0.4, [])).toBe(0.4);
    expect(pos).toStrictEqual({ x: 0, y: 0, z: 0 });
    expect(st.contacts).toBe(0);
  });

  test("a head on its own body, from the sixth segment back, is put SELF_CLEAR off that segment's spine", () => {
    const st = new Steering([], OPEN, seededRandom(99));
    const body: Point3[] = [...Array.from({ length: 5 }, () => ({ x: 9, y: 0, z: 9 })), { x: 0, y: 0, z: 0.2 }];
    const pos = { x: 0, y: 0, z: 0 };
    st.constrain(pos, 0, body);
    expect(pos.x).toBe(0);
    expect(pos.z).toBeCloseTo(0.2 - SELF_CLEAR, 12);
    expect(st.selfContacts).toBe(1);
  });

  test("a head exactly on a segment's spine has no way out to be pushed, and is left", () => {
    const st = new Steering([], OPEN, seededRandom(99));
    const body: Point3[] = [...Array.from({ length: 5 }, () => ({ x: 9, y: 0, z: 9 })), { x: 1, y: 0, z: 1 }];
    const pos = { x: 1, y: 0, z: 1 };
    st.constrain(pos, 0, body);
    expect(pos).toStrictEqual({ x: 1, y: 0, z: 1 });
    expect(st.selfContacts).toBe(0);
  });

  test("a tail segment vertically above a head back on the soil is far in 3D and never pushes it", () => {
    const st = new Steering([], OPEN, seededRandom(99));
    const body: Point3[] = [...Array.from({ length: 5 }, () => ({ x: 9, y: 0, z: 9 })), { x: 0, y: 3, z: 0.2 }];
    const pos = { x: 0, y: 0, z: 0 };
    expect(st.constrain(pos, 0.3, body)).toBe(0.3);
    expect(pos).toStrictEqual({ x: 0, y: 0, z: 0 });
    expect(st.selfContacts).toBe(0);
  });

  test("whatever ring a generated head starts in, it ends outside it", () => {
    const next = seededRandom(9);
    const st = new Steering([rock(0, 0, 1)], OPEN, seededRandom(99));
    for (let k = 0; k < 300; k++) {
      const a = next() * 2 * Math.PI, d = 0.01 + next() * 3;
      const pos = { x: Math.cos(a) * d, y: 0, z: Math.sin(a) * d };
      st.constrain(pos, next() * 6, []);
      expect(Math.hypot(pos.x, pos.z)).toBeGreaterThanOrEqual(1 + CLEARANCE - 1e-12);
    }
  });
});
