/**
 * The stepping rules at their limits, on real games' centipedes in Chromium: a planted foot stands at
 * exactly each limit the gait states and steps just past it (left behind by 0.75 S + 0.06 from its
 * neutral spot while more than 0.3 S from where a step would land, stretched past 0.995 of its
 * reach); a foothold is judged at exactly the strain reach and exactly a tenth of the way from folded
 * to straight; a fresh leg is planted in the first step cycle and steps when its phase runs a whole
 * cycle in one frame, and a foot past the end of its stance lifts unforced, from where it stood; a
 * landing spot out of reach is drawn in to the landing reach and stood on the ground; a swinging foot
 * heads for where it will land when its swing ends and comes down the moment it does, or with no
 * foothold there swings again from where it is, and lifted from out of its reach is drawn straight
 * back to it; and a raised leg is drawn back within its reach, let
 * down swings from where it was held, and is otherwise left where the body carried it.
 */
import * as THREE from "three";
import { describe, expect, test } from "vitest";
import { LEG, legScale, segS } from "../../src/dimensions.js";
import { duty, stride, type Gait, type Leg } from "../../src/gait.js";
import type { Game } from "../../src/game.js";
import { hipOf, placeTarsus, poseLeg, type LegPose } from "../../src/leg-pose.js";
import { newStats, type BugStats } from "../../src/stats.js";
import { BERTH, boulderBeside } from "./boulders.js";
import { crossing, exactly } from "./doubles.js";
import { legAt, makeGame } from "./page.js";

const DT = 1 / 60;
// the rules gait.ts states: a step lands within 0.96 of its reach and a planted foot past 0.995 steps;
// a foothold folds its leg no tighter than a tenth of the way from folded to straight; a swing takes
// at least 0.22 s; a step lands ahead of the neutral spot by 0.5 + 0.14 of the stance's travel; a
// foot's whole reach, and a raised leg's limit, put its ankle 0.97 of femur plus tibia from its hip;
// and a foot finding no foothold swings again over half a swing
const LAND = 0.96, STRAIN = 0.995, FOLD = 0.1, MIN_SWING_TIME = 0.22, REACH_BIAS = 0.14, AERIAL_REACH = 0.97, RESWING = 0.5;
/** How far behind its neutral spot a planted foot may be left before it steps early. */
const leftLimit = (S: number): number => 0.75 * S + 0.06;
/** The swing's path along the way to its foothold, as gait.ts states it: thrown past it, then pulled back onto it. */
const swingAlong = (t: number): number => 1 - Math.pow(1 - t, 2.2) + 0.08 * Math.sin(Math.PI * t) * t;
const run = (g: Game, seconds: number): void => { for (let k = 0; k < Math.round(seconds / DT); k++) g.tick(DT); };

/** A new centipede, posed once and standing still, with its gait and the stride and duty of standing. */
function still(): { g: Game; gait: Gait; S: number; D: number } {
  const g = makeGame();
  g.bug.update(1e-6);
  return { g, gait: g.bug.gait, S: stride(0), D: duty(0) };
}

/** Step the gait one frame with the body still: no gait clock advance, so a planted foot's phase stays put. */
function stepStill(gait: Gait, S: number, D: number): BugStats {
  const stats = newStats();
  gait.update(DT, 0, 0, 0, 0, S, D, stats);
  return stats;
}

/** Which step the leg is in, read afresh (an update called meanwhile may have changed it). */
const stepOf = (leg: Leg): Leg["step"] => leg.step;

/** A point stood on the ground at (x, z). */
const onGround = (g: Game, x: number, z: number): THREE.Vector3 => new THREE.Vector3(x, g.world.ground.surface(x, z) + 0.004, z);

/** The foot at distance d from the hip along the horizontal unit direction u, stood on the ground. */
function along(g: Game, hip: THREE.Vector3, u: THREE.Vector3, d: number): THREE.Vector3 {
  return onGround(g, hip.x + u.x * d, hip.z + u.z * d);
}

/** The horizontal unit direction from the leg's hip through its neutral spot: straight out along the leg. */
function outward(g: Game, leg: Leg): { hip: THREE.Vector3; u: THREE.Vector3 } {
  const hip = hipOf(g.bug.body, leg.i, leg.side, new THREE.Vector3());
  const n = g.bug.gait.neutralFoot(leg.i, leg.side, segS(leg.i), new THREE.Vector3());
  return { hip, u: new THREE.Vector3(n.x - hip.x, 0, n.z - hip.z).normalize() };
}

/** Whether a planted foot set at `foot` steps when the still body's gait runs one frame, and how many forced steps that counted. */
function stepsFrom(gait: Gait, leg: Leg, foot: THREE.Vector3, S: number, D: number): { steps: boolean; forced: number } {
  leg.foot.copy(foot);
  const stats = stepStill(gait, S, D);
  return { steps: stepOf(leg).kind !== "planted", forced: stats.forcedSteps };
}

describe("a planted foot", () => {
  test("left behind by exactly 0.75 S + 0.06 from its neutral spot stands, and left behind by more steps early", () => {
    const { g, gait, S, D } = still();
    const T = leftLimit(S);
    // a leg, and a direction straight along x from its neutral spot, keeping the foot well within its
    // reach there and more than 0.3 S from where a step would land, so being left behind decides it
    const pick = gait.legs.flatMap(leg => [-1, 1].map(sign => ({ leg, sign }))).find(({ leg, sign }) => {
      const n = gait.neutralFoot(leg.i, leg.side, segS(leg.i), new THREE.Vector3()), land = new THREE.Vector3();
      gait.landingSpot(leg, 0, S, D, land);
      const foot = onGround(g, n.x + sign * T, n.z);
      return gait.reach(leg, foot) < 0.97 && foot.distanceTo(land) > 0.3 * S + 0.05;
    });
    if (pick === undefined) throw new Error("no leg can be left behind along x within its reach");
    const { leg, sign } = pick, n = gait.neutralFoot(leg.i, leg.side, segS(leg.i), new THREE.Vector3());
    const lagAt = (x: number): number => Math.hypot(x - n.x, 0);
    const edge = exactly(lagAt, n.x + sign * T * 0.9, n.x + sign * T * 1.1, T);
    expect(stepsFrom(gait, leg, onGround(g, n.x + sign * T * (1 - 1e-6), n.z), S, D)).toStrictEqual({ steps: false, forced: 0 });
    expect(stepsFrom(gait, leg, onGround(g, edge, n.z), S, D)).toStrictEqual({ steps: false, forced: 0 });
    const p = leg.p, from = onGround(g, n.x + sign * T * (1 + 1e-6), n.z);
    expect(stepsFrom(gait, leg, from, S, D)).toStrictEqual({ steps: true, forced: 1 });
    // it swings from where it stood over what was left of a swing's share of the cycle
    expect(stepOf(leg)).toStrictEqual({ kind: "swinging", start: p, end: p + (1 - D) });
    expect(leg.lift.toArray()).toStrictEqual(from.toArray());
  });

  test("past the end of its stance lifts, unforced, to swing until the next step cycle begins", () => {
    const { g, gait, S, D } = still();
    const leg = legAt(g, 8, 1), foot = leg.foot.clone();
    leg.p = D + 0.01;
    const stats = stepStill(gait, S, D);
    expect(stats.forcedSteps).toBe(0);
    expect(stepOf(leg)).toStrictEqual({ kind: "swinging", start: D + 0.01, end: 1 });
    expect(leg.lift.toArray()).toStrictEqual(foot.toArray());
  });

  test("left behind but exactly 0.3 S from where a step would land stands, since a step would hardly move it, and farther steps early", () => {
    const { g, gait, S, D } = still();
    // beside a boulder the neutral spot is pushed round its edge, far from where a step lands
    const leg = legAt(g, 8, 1), open = new THREE.Vector3();
    gait.landingSpot(leg, 0, S, D, open);
    boulderBeside(g, leg, open, 0.1, 0.6, 0.3);
    const n = gait.neutralFoot(leg.i, leg.side, segS(leg.i), new THREE.Vector3()), land = new THREE.Vector3();
    expect(gait.landingSpot(leg, 0, S, D, land)).toBe(true);
    const near = 0.3 * S;
    // the foot straight along x or along z from where the step lands, at its height, so its distance
    // there is that one coordinate's; one of the four keeps it within reach and left behind
    const footAt = (axis: "x" | "z", c: number): THREE.Vector3 =>
      axis === "x" ? new THREE.Vector3(c, land.y, land.z) : new THREE.Vector3(land.x, land.y, c);
    const pick = (["x", "z"] as const).flatMap(axis => [-1, 1].map(sign => ({ axis, sign }))).find(({ axis, sign }) => {
      const f = footAt(axis, land[axis] + sign * near);
      return Math.hypot(f.x - n.x, f.z - n.z) > leftLimit(S) + 0.03 && gait.reach(leg, f) < 0.97;
    });
    if (pick === undefined) throw new Error("no foot beside the landing spot is left behind and within reach");
    const { axis, sign } = pick, from = land[axis];
    const edge = exactly(c => footAt(axis, c).distanceTo(land), from + sign * near * 0.9, from + sign * near * 1.1, near);
    expect(stepsFrom(gait, leg, footAt(axis, from + sign * near * (1 - 1e-6)), S, D)).toStrictEqual({ steps: false, forced: 0 });
    expect(stepsFrom(gait, leg, footAt(axis, edge), S, D)).toStrictEqual({ steps: false, forced: 0 });
    expect(stepsFrom(gait, leg, footAt(axis, from + sign * near * (1 + 1e-6)), S, D)).toStrictEqual({ steps: true, forced: 1 });
  });

  test("at exactly 0.995 of its reach stands, and stretched past it steps early", () => {
    const { g, gait, S, D } = still();
    const leg = legAt(g, 8, 1), { hip, u } = outward(g, leg);
    const reachAt = (d: number): number => gait.reach(leg, along(g, hip, u, d));
    const edge = exactly(reachAt, 0.3, 4, STRAIN);
    // straight out along the leg its foot is not left behind, so the reach alone decides
    const n = gait.neutralFoot(leg.i, leg.side, segS(leg.i), new THREE.Vector3()), foot = along(g, hip, u, edge);
    expect(Math.hypot(foot.x - n.x, foot.z - n.z)).toBeLessThan(leftLimit(S) - 0.02);
    expect(stepsFrom(gait, leg, foot, S, D)).toStrictEqual({ steps: false, forced: 0 });
    expect(stepsFrom(gait, leg, along(g, hip, u, edge * (1 + 1e-6)), S, D)).toStrictEqual({ steps: true, forced: 1 });
  });

  test("of a new centipede was set down in the first step cycle, and steps when its phase runs a whole cycle in one frame", () => {
    const { g, gait, S, D } = still();
    const leg = legAt(g, 0, -1), p = leg.p;
    expect(stepOf(leg)).toStrictEqual({ kind: "planted", cycle: 0 });
    // the gait clock where this leg's wave position is its own phase, so a frame's advance is dPhi itself
    const phi = p - 0.5, stats = newStats();
    gait.update(DT, 0, phi, 0, 0, S, D, stats);
    expect(stepOf(leg).kind).toBe("planted");
    gait.update(DT, 0, phi, 1, 0, S, D, stats);
    // a whole cycle on it is back in its stance, but in a cycle it was never set down in, so it steps
    expect(leg.p).toBe(p + 1);
    expect(leg.p % 1).toBeLessThan(D);
    const step = stepOf(leg);
    if (step.kind !== "swinging") throw new Error(`it did not step: ${step.kind}`);
    expect(step.start).toBe(p + 1);
    expect(stats.forcedSteps).toBe(0);
  });
});

describe("a foot's reach", () => {
  test("is whole exactly where the ankle the tarsus puts on the foot lies 0.97 of femur plus tibia from the hip", () => {
    const { g, gait } = still();
    for (const leg of [legAt(g, 0, -1), legAt(g, 8, 1), legAt(g, 13, 1)]) {
      const { hip, u } = outward(g, leg);
      const whole = exactly(d => gait.reach(leg, along(g, hip, u, d)), 0.3, 4, 1);
      const t: LegPose = { knee: new THREE.Vector3(), ankle: new THREE.Vector3(), out: new THREE.Vector3(), tipEnd: new THREE.Vector3() };
      placeTarsus(leg.i, hip, along(g, hip, u, whole), t);
      expect(t.ankle.distanceTo(hip) / (AERIAL_REACH * (LEG.femur + LEG.tibia) * legScale(leg.i))).toBeCloseTo(1, 12);
    }
  });
});

describe("a foothold", () => {
  test("is one at exactly the strain reach and none past it", () => {
    const { g, gait } = still();
    const leg = legAt(g, 8, 1), { hip, u } = outward(g, leg);
    const edge = exactly(d => gait.reach(leg, along(g, hip, u, d)), 0.3, 4, STRAIN);
    expect(gait.standable(leg, along(g, hip, u, edge * 0.99))).toBe(true);
    expect(gait.standable(leg, along(g, hip, u, edge))).toBe(true);
    const past = along(g, hip, u, edge * (1 + 1e-6));
    expect(gait.reach(leg, past)).toBeGreaterThan(STRAIN);
    expect(gait.standable(leg, past)).toBe(false);
  });

  test("is one folded exactly a tenth of the way from folded to straight and none folded tighter", () => {
    const { g, gait } = still();
    const leg = legAt(g, 8, 1), { hip, u } = outward(g, leg), ls = legScale(leg.i);
    const a = LEG.femur * ls, b = LEG.tibia * ls, folded = Math.abs(a - b);
    const pose: LegPose = { knee: new THREE.Vector3(), ankle: new THREE.Vector3(), out: new THREE.Vector3(), tipEnd: new THREE.Vector3() };
    // the foot d out along the leg and w across it
    const footAt = (d: number, w: number): THREE.Vector3 => onGround(g, hip.x + u.x * d - u.z * w, hip.z + u.z * d + u.x * w);
    const foldAt = (w: number) => (d: number): number => (poseLeg(g.bug.body, leg.i, hip, footAt(d, w), pose) - folded) / (a + b - folded);
    // out along the leg the fold tightens to nothing about a third of the way out, then opens again:
    // the limit is where it opens past a tenth. A step of one double along a line moves the fold by
    // several doubles of a tenth, so lines a ten-millionth apart are tried until one meets it exactly
    const hit = Array.from({ length: 400 }, (_, k) => k * 1e-7)
      .map(w => ({ w, d: crossing(foldAt(w), 0.35, 1.2, FOLD) }))
      .find(h => h.d !== undefined);
    if (hit?.d === undefined) throw new Error("no line meets the fold limit exactly");
    const { w, d: edge } = hit;
    // two thousandths of a unit either side of the fold limit, which open and tighten the fold by about
    // a thousandth of the way, and at it
    const loosen = edge + 2e-3, tighten = edge - 2e-3;
    expect(foldAt(w)(loosen) - FOLD).toBeGreaterThan(5e-4);
    expect(FOLD - foldAt(w)(tighten)).toBeGreaterThan(5e-4);
    expect(gait.standable(leg, footAt(loosen, w))).toBe(true);
    expect(gait.standable(leg, footAt(edge, w))).toBe(true);
    expect(gait.standable(leg, footAt(tighten, w))).toBe(false);
  });
});

describe("a landing spot", () => {
  test("past the leg's reach is drawn in toward the hip to the landing reach and stood on the ground there", () => {
    const { g, gait, S, D } = still();
    const leg = legAt(g, 8, 1), remaining = 3, hip = hipOf(g.bug.body, leg.i, leg.side, new THREE.Vector3());
    // its own spot three strides ahead, out of the leg's reach
    const own = gait.neutralFoot(leg.i, leg.side, segS(leg.i) - S * remaining - S * D * (0.5 + REACH_BIAS), new THREE.Vector3());
    expect(gait.reach(leg, own.clone())).toBeGreaterThan(1.2);
    const got = new THREE.Vector3();
    expect(gait.landingSpot(leg, remaining, S, D, got)).toBe(true);
    // on the line from the hip to its own spot, at the landing reach, on the ground beneath
    const ux = own.x - hip.x, uz = own.z - hip.z, gx = got.x - hip.x, gz = got.z - hip.z;
    expect(Math.abs(ux * gz - uz * gx) / Math.hypot(ux, uz)).toBeLessThan(1e-9);
    expect(ux * gx + uz * gz).toBeGreaterThan(0);
    expect(gait.reach(leg, got)).toBeCloseTo(LAND, 2);
    expect(got.y).toBe(g.world.ground.surface(got.x, got.z) + 0.004);
    // the ground there is not at the height of its own spot, so the foot was stood on it afresh
    expect(Math.abs(got.y - own.y)).toBeGreaterThan(1e-4);
  });

  test("with no foothold anywhere along the body is still its own spot drawn in to the landing reach, for a raised foot to head toward", () => {
    const { g, gait, S, D } = still();
    const leg = legAt(g, 8, 1), remaining = 3, hip = hipOf(g.bug.body, leg.i, leg.side, new THREE.Vector3());
    const own = gait.neutralFoot(leg.i, leg.side, segS(leg.i) - S * remaining - S * D * (0.5 + REACH_BIAS), new THREE.Vector3());
    // a boulder twice the leg's height standing between the hip and every spot, so each leg drawn crosses it
    const u = new THREE.Vector3(own.x - hip.x, 0, own.z - hip.z).normalize();
    boulderBeside(g, leg, u.clone().add(hip), 0.9 - 0.5 - BERTH, 0.5, 2);
    const got = new THREE.Vector3();
    expect(gait.landingSpot(leg, remaining, S, D, got)).toBe(false);
    const ux = own.x - hip.x, uz = own.z - hip.z, gx = got.x - hip.x, gz = got.z - hip.z;
    expect(Math.abs(ux * gz - uz * gx) / Math.hypot(ux, uz)).toBeLessThan(1e-9);
    expect(ux * gx + uz * gz).toBeGreaterThan(0);
    expect(gait.reach(leg, got)).toBeCloseTo(LAND, 2);
    expect(got.y).toBe(g.world.ground.surface(got.x, got.z) + 0.004);
    expect(Math.abs(got.y - own.y)).toBeGreaterThan(1e-4);
  });
});

describe("a swinging foot", () => {
  test("heads for where it will land when its swing ends", () => {
    const { g, gait, S, D } = still();
    const leg = legAt(g, 8, 1), start = leg.p, end = leg.p + 0.34, lift = leg.foot.clone();
    leg.lift.copy(lift);
    leg.step = { kind: "swinging", start, end };
    stepStill(gait, S, D);
    // a still body's swing advances at the fastest a swing may take
    const p = start + (DT * (1 - D)) / MIN_SWING_TIME;
    expect(leg.p).toBe(p);
    const target = new THREE.Vector3(), now = new THREE.Vector3();
    gait.landingSpot(leg, end - p, S, D, target);
    gait.landingSpot(leg, 0, S, D, now);
    expect(target.distanceTo(now)).toBeGreaterThan(0.05);
    const want = lift.clone().lerp(target, swingAlong((p - start) / (end - start)));
    expect(leg.foot.x).toBeCloseTo(want.x, 9);
    expect(leg.foot.z).toBeCloseTo(want.z, 9);
  });

  test("comes down on its foothold the moment its swing ends", () => {
    const { g, gait, S, D } = still();
    const leg = legAt(g, 8, 1), start = leg.p - 0.2;
    // ending exactly where this frame's advance carries its phase
    const end = leg.p + (DT * (1 - D)) / MIN_SWING_TIME;
    leg.lift.copy(leg.foot);
    leg.step = { kind: "swinging", start, end };
    const stats = stepStill(gait, S, D), spot = new THREE.Vector3();
    expect(leg.p).toBe(end);
    expect(stepOf(leg)).toStrictEqual({ kind: "planted", cycle: Math.floor(end) });
    expect(stats.missedFootholds).toBe(0);
    gait.landingSpot(leg, 0, S, D, spot);
    expect(leg.foot.toArray()).toStrictEqual(spot.toArray());
  });

  test("whose swing ends exactly where no foothold is swings again from where the foot is, held up", () => {
    const { g, gait, S, D } = still();
    const leg = legAt(g, 8, 1), open = new THREE.Vector3();
    gait.landingSpot(leg, 0, S, D, open);
    // a boulder so wide no spot along the body is a foothold
    boulderBeside(g, leg, open, 0.02, 6, 1.2);
    expect(gait.landingSpot(leg, 0, S, D, new THREE.Vector3())).toBe(false);
    const end = leg.p + (DT * (1 - D)) / MIN_SWING_TIME, foot = leg.foot.clone();
    // lifted somewhere else, so taking its lift point afresh shows
    leg.lift.set(foot.x + 0.3, foot.y, foot.z);
    leg.step = { kind: "swinging", start: leg.p - 0.2, end };
    const stats = stepStill(gait, S, D);
    expect(leg.p).toBe(end);
    expect(stats.missedFootholds).toBe(1);
    expect(stepOf(leg)).toStrictEqual({ kind: "swinging", start: end, end: end + RESWING * (1 - D) });
    expect(leg.lift.toArray()).toStrictEqual(foot.toArray());
  });

  test("lifted from out of its reach is drawn straight back toward the hip to its whole reach", () => {
    const { g, gait, S, D } = still();
    const leg = legAt(g, 8, 1), { hip, u } = outward(g, leg), start = leg.p, end = leg.p + 0.34;
    // lifted three units out along the leg, far past anything femur and tibia reach
    leg.lift.copy(along(g, hip, u, 3));
    leg.step = { kind: "swinging", start, end };
    stepStill(gait, S, D);
    // where the swing's path put the foot before any pull: a tenth of the way to its landing, still past reach
    const p = start + (DT * (1 - D)) / MIN_SWING_TIME, target = new THREE.Vector3();
    expect(leg.p).toBe(p);
    gait.landingSpot(leg, end - p, S, D, target);
    const path = leg.lift.clone().lerp(target, swingAlong((p - start) / (end - start)));
    expect(Math.hypot(path.x - hip.x, path.z - hip.z)).toBeGreaterThan(2);
    expect(stepOf(leg).kind).toBe("swinging");
    expect(gait.reach(leg, leg.foot)).toBeCloseTo(1, 9);
    // drawn in along the line from the hip to that point, so the foot keeps its bearing from the hip
    const want = Math.atan2(path.z - hip.z, path.x - hip.x), got = Math.atan2(leg.foot.z - hip.z, leg.foot.x - hip.x);
    expect(got).toBeCloseTo(want, 9);
  });
});

describe("a raised leg", () => {
  /** A game reared up for a second and a half, and its raised leg farthest back (the longest of them). */
  function reared(): { g: Game; leg: Leg; aerial: Leg[] } {
    const g = makeGame();
    g.press.rear = true;
    run(g, 1.5);
    const aerial = g.bug.gait.legs.filter(l => l.step.kind === "aerial");
    const leg = aerial.reduce<Leg | undefined>((m, l) => (m === undefined || l.i > m.i ? l : m), undefined);
    if (leg === undefined) throw new Error("rearing raised no leg");
    return { g, leg, aerial };
  }

  /** The leg's hip and the ankle the tarsus puts on its foot. */
  function ankleOf(g: Game, leg: Leg): { hip: THREE.Vector3; ankle: THREE.Vector3 } {
    const hip = hipOf(g.bug.body, leg.i, leg.side, new THREE.Vector3());
    const t: LegPose = { knee: new THREE.Vector3(), ankle: new THREE.Vector3(), out: new THREE.Vector3(), tipEnd: new THREE.Vector3() };
    placeTarsus(leg.i, hip, leg.foot, t);
    return { hip, ankle: t.ankle };
  }

  const ankleReach = (g: Game, leg: Leg): number => { const { hip, ankle } = ankleOf(g, leg); return ankle.distanceTo(hip); };

  test("whose foot is flung out of reach is drawn toward the hip by as much as its ankle lies past 0.97 of femur plus tibia", () => {
    const { g, leg } = reared();
    const max = AERIAL_REACH * (LEG.femur + LEG.tibia) * legScale(leg.i);
    expect(legScale(leg.i)).toBeGreaterThan(1.1);
    leg.foot.set(leg.foot.x + Math.sign(leg.side) * 3, leg.foot.y + 1, leg.foot.z);
    // the pull worked by hand: along the line from that ankle to the hip, by its excess over the limit
    const { hip, ankle } = ankleOf(g, leg), d = ankle.distanceTo(hip);
    expect(d).toBeGreaterThan(max + 1);
    const want = leg.foot.clone().add(hip.clone().sub(ankle).multiplyScalar((d - max) / d));
    // a frame so short neither the body nor the held foot moves by a millionth before the pull
    g.tick(1e-9);
    expect(leg.step.kind).toBe("aerial");
    expect(leg.foot.distanceTo(want)).toBeLessThan(1e-6);
  });

  test("let down swings from where it was held to a foothold over 0.35 of a step cycle", () => {
    const { g, gait, S, D } = still();
    // a leg held up on a body that is no longer raised, as on the frame the front comes down
    const leg = legAt(g, 3, -1), p = leg.p, held = new THREE.Vector3(leg.foot.x, leg.foot.y + 0.2, leg.foot.z);
    leg.step = { kind: "aerial" };
    leg.foot.copy(held);
    leg.lift.set(0, 0, 0);
    stepStill(gait, S, D);
    expect(stepOf(leg)).toStrictEqual({ kind: "swinging", start: p, end: p + 0.35 });
    expect(leg.lift.toArray()).toStrictEqual(held.toArray());
  });

  test("within its reach is left where the body carried it, not drawn out to the limit", () => {
    const { g, aerial } = reared();
    const before = aerial.map(l => l.foot.clone());
    g.tick(DT);
    aerial.forEach((leg, k) => {
      const max = AERIAL_REACH * (LEG.femur + LEG.tibia) * legScale(leg.i), was = before[k];
      if (was === undefined) throw new Error("a foot for every raised leg");
      expect(leg.step.kind).toBe("aerial");
      expect(ankleReach(g, leg)).toBeLessThan(0.98 * max);
      // held a little out and forward from its segment, a frame moves the foot only by the body's sway
      expect(leg.foot.distanceTo(was)).toBeLessThan(0.1);
    });
  });
});
