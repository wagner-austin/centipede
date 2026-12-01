/**
 * The stepping rules at their limits, on real games' centipedes in Chromium: a planted foot in its
 * stance steps early exactly when its leg can no longer stand on it, however far its neutral spot
 * lies, and stands at exactly 0.995 of its reach and steps stretched past it; a foothold is judged at exactly the strain reach and exactly a tenth of the way from folded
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
import { UP, hipOf, hipOn, legInside, placeTarsus, poseLeg, type LegPose } from "../../src/leg-pose.js";
import { newPose, poseMatrix } from "../../src/trail.js";
import type { Obstacle } from "../../src/rocks.js";
import { newStats, type BugStats } from "../../src/stats.js";
import { seededRandom } from "../../src/world/random.js";
import { BERTH, boulderBeside } from "./boulders.js";
import { exactlyAcross } from "./doubles.js";
import { legAt, makeGame } from "./page.js";

const DT = 1 / 60;
// the rules gait.ts states: a step lands within 0.96 of its reach and a planted foot past 0.995 steps;
// a foothold folds its leg no tighter than a tenth of the way from folded to straight; a swing takes
// at least 0.22 s; a step lands ahead of the neutral spot by 0.5 + 0.14 of the stance's travel; a
// foot's whole reach, and a raised leg's limit, put its ankle 0.97 of femur plus tibia from its hip;
// and a foot finding no foothold swings again over half a swing
const LAND = 0.96, STRAIN = 0.995, FOLD = 0.1, MIN_SWING_TIME = 0.22, REACH_BIAS = 0.14, AERIAL_REACH = 0.97, RESWING = 0.5;
/** How far from its neutral spot gait.ts's left-behind rule, since removed, let a planted foot lie before stepping it early. */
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

/** The foot d from the hip along the horizontal unit direction u and w across it (to u's left), stood on the ground. */
function along(g: Game, hip: THREE.Vector3, u: THREE.Vector3, d: number, w: number): THREE.Vector3 {
  return onGround(g, hip.x + u.x * d - u.z * w, hip.z + u.z * d + u.x * w);
}

/** A leg's reach at a foot d out from its hip along u, on the line w across it: exactlyAcross's quantity. */
const reachAlong = (g: Game, gait: Gait, leg: Leg, hip: THREE.Vector3, u: THREE.Vector3) =>
  (w: number) => (d: number): number => gait.reach(leg, along(g, hip, u, d, w));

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
  test("in its stance steps early exactly when its leg can no longer stand on it, however far from its neutral spot, beside boulders or not", () => {
    const { g, gait, S, D } = still();
    const leg = legAt(g, 8, 1), { hip, u } = outward(g, leg), rnd = seededRandom(23);
    // boulders round the leg, near enough that the neutral spot is pushed about their edges, one of
    // them over the neutral spot itself
    boulderBeside(g, leg, along(g, hip, u, 1, 0), 0.55, 0.35, 0.3);
    for (const turn of [0.9, -0.8]) {
      const c = Math.cos(turn), s = Math.sin(turn);
      boulderBeside(g, leg, along(g, hip, new THREE.Vector3(u.x * c - u.z * s, 0, u.x * s + u.z * c), 1, 0), 0.4 + rnd() * 0.4, 0.15 + rnd() * 0.2, 0.3);
    }
    const n = gait.neutralFoot(leg.i, leg.side, segS(leg.i), new THREE.Vector3());
    let standing = 0, farStanding = 0, stepping = 0;
    for (let k = 0; k < 300; k++) {
      // a foot anywhere from under the hip to past its reach, all round it
      const a = rnd() * 2 * Math.PI, d = 0.05 + rnd() * 2.4;
      const foot = onGround(g, hip.x + Math.cos(a) * d, hip.z + Math.sin(a) * d);
      leg.step = { kind: "planted", cycle: 0 };
      leg.p = rnd() * D * 0.99;
      const p = leg.p, stands = gait.standable(leg, foot);
      expect(stepsFrom(gait, leg, foot, S, D)).toStrictEqual({ steps: !stands, forced: stands ? 0 : 1 });
      if (stands) {
        standing++;
        // the old rule stepped any foot this far from its neutral spot early
        if (Math.hypot(foot.x - n.x, foot.z - n.z) > leftLimit(S)) farStanding++;
      } else {
        stepping++;
        // it swings from where it stood over what was left of a swing's share of the cycle
        expect(stepOf(leg)).toStrictEqual({ kind: "swinging", start: p, end: p + (1 - D) });
        expect(leg.lift.toArray()).toStrictEqual(foot.toArray());
      }
    }
    expect(Math.min(standing, farStanding, stepping)).toBeGreaterThan(20);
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

  test("with its phase at the duty factor itself lifts, unforced, since its stance is the first D of each cycle and the swing the rest", () => {
    const { g, gait, S, D } = still();
    const leg = legAt(g, 8, 1), foot = leg.foot.clone();
    expect(stepOf(leg)).toStrictEqual({ kind: "planted", cycle: 0 });
    expect(gait.standable(leg, leg.foot)).toBe(true);
    // standing, D is 0.66 exactly, which is its own fractional part
    leg.p = D;
    const stats = stepStill(gait, S, D);
    expect(stats.forcedSteps).toBe(0);
    expect(stepOf(leg)).toStrictEqual({ kind: "swinging", start: D, end: 1 });
    expect(leg.lift.toArray()).toStrictEqual(foot.toArray());
  });

  test("at exactly 0.995 of its reach stands, and stretched past it steps early", () => {
    const { g, gait, S, D } = still();
    const leg = legAt(g, 8, 1), { hip, u } = outward(g, leg);
    // straight out along the leg, or on the first line beside it where a double meets the strain exactly
    const { w, c: edge } = exactlyAcross(reachAlong(g, gait, leg, hip, u), 0.3, 4, STRAIN);
    // out along the leg its foot is not left behind, so the reach alone decides
    const n = gait.neutralFoot(leg.i, leg.side, segS(leg.i), new THREE.Vector3()), foot = along(g, hip, u, edge, w);
    expect(Math.hypot(foot.x - n.x, foot.z - n.z)).toBeLessThan(leftLimit(S) - 0.02);
    expect(stepsFrom(gait, leg, foot, S, D)).toStrictEqual({ steps: false, forced: 0 });
    expect(stepsFrom(gait, leg, along(g, hip, u, edge * (1 + 1e-6), w), S, D)).toStrictEqual({ steps: true, forced: 1 });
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
      const { w, c: whole } = exactlyAcross(reachAlong(g, gait, leg, hip, u), 0.3, 4, 1);
      const t: LegPose = { knee: new THREE.Vector3(), ankle: new THREE.Vector3(), out: new THREE.Vector3(), tipEnd: new THREE.Vector3() };
      placeTarsus(leg.i, hip, along(g, hip, u, whole, w), UP, t);
      expect(t.ankle.distanceTo(hip) / (AERIAL_REACH * (LEG.femur + LEG.tibia) * legScale(leg.i))).toBeCloseTo(1, 12);
    }
  });
});

describe("a foothold", () => {
  test("is one at exactly the strain reach and none past it", () => {
    const { g, gait } = still();
    const leg = legAt(g, 8, 1), { hip, u } = outward(g, leg);
    const { w, c: edge } = exactlyAcross(reachAlong(g, gait, leg, hip, u), 0.3, 4, STRAIN);
    expect(gait.standable(leg, along(g, hip, u, edge * 0.99, w))).toBe(true);
    expect(gait.standable(leg, along(g, hip, u, edge, w))).toBe(true);
    const past = along(g, hip, u, edge * (1 + 1e-6), w);
    expect(gait.reach(leg, past)).toBeGreaterThan(STRAIN);
    expect(gait.standable(leg, past)).toBe(false);
  });

  test("is one folded exactly a tenth of the way from folded to straight and none folded tighter", () => {
    const { g, gait } = still();
    const leg = legAt(g, 8, 1), { hip, u } = outward(g, leg), ls = legScale(leg.i);
    const a = LEG.femur * ls, b = LEG.tibia * ls, folded = Math.abs(a - b);
    const pose: LegPose = { knee: new THREE.Vector3(), ankle: new THREE.Vector3(), out: new THREE.Vector3(), tipEnd: new THREE.Vector3() };
    const foldAt = (w: number) => (d: number): number => (poseLeg(g.bug.body, leg.i, hip, along(g, hip, u, d, w), UP, UP, pose) - folded) / (a + b - folded);
    // out along the leg the fold tightens to nothing about a third of the way out, then opens again:
    // the limit is where it opens past a tenth. A step of one double along a line moves the fold by
    // several doubles of a tenth, so neighbouring lines are tried until one meets it exactly
    const { w, c: edge } = exactlyAcross(foldAt, 0.35, 1.2, FOLD);
    // two thousandths of a unit either side of the fold limit, which open and tighten the fold by about
    // a thousandth of the way, and at it
    const loosen = edge + 2e-3, tighten = edge - 2e-3;
    expect(foldAt(w)(loosen) - FOLD).toBeGreaterThan(5e-4);
    expect(FOLD - foldAt(w)(tighten)).toBeGreaterThan(5e-4);
    expect(gait.standable(leg, along(g, hip, u, loosen, w))).toBe(true);
    expect(gait.standable(leg, along(g, hip, u, edge, w))).toBe(true);
    expect(gait.standable(leg, along(g, hip, u, tighten, w))).toBe(false);
  });
});

/**
 * A leg whose foot is set down at `foot` now, as its segment goes on along its path: where its hip will
 * be once the segment has gone `ahead`, worked from the trail; whether the leg drawn from there to the
 * foot is inside anything; how far its hip is from its ankle there, as a share of femur and tibia laid
 * straight; and a stem, taller than the leg, that the leg meets there however its knee is turned.
 */
function riding(g: Game, leg: Leg, foot: THREE.Vector3): {
  inside: (ahead: number) => boolean; stretch: (ahead: number) => number; stemUnder: (ahead: number) => void;
} {
  const body = g.bug.body;
  const hipAt = (ahead: number): THREE.Vector3 =>
    hipOn(poseMatrix(body.trail.pose(segS(leg.i) - ahead, newPose()), new THREE.Matrix4(), new THREE.Quaternion()), leg.i, leg.side, new THREE.Vector3());
  const posed = (hip: THREE.Vector3): LegPose => {
    const pose: LegPose = { knee: new THREE.Vector3(), ankle: new THREE.Vector3(), out: new THREE.Vector3(), tipEnd: new THREE.Vector3() };
    poseLeg(body, leg.i, hip, foot, UP, UP, pose);
    return pose;
  };
  const inside = (ahead: number): boolean => {
    const hip = hipAt(ahead), p = posed(hip);
    return legInside(body, hip, p.knee, p.ankle);
  };
  const stretch = (ahead: number): number => {
    const hip = hipAt(ahead), p = posed(hip);
    return hip.distanceTo(p.ankle) / ((LEG.femur + LEG.tibia) * legScale(leg.i));
  };
  const stemUnder = (ahead: number): void => {
    // claims 0551274c and 2479b951, upheld: a knee turned about hip-to-ankle passes round a thin stem,
    // but every turn carries the femur's 0.35 sample round one circle about that line; the stem stands
    // on the line there, half again as wide as the circle
    const hip = hipAt(ahead), m = posed(hip), d = new THREE.Vector3().subVectors(m.ankle, hip).normalize(), femur = new THREE.Vector3().subVectors(m.knee, hip);
    const along = femur.dot(d), round = femur.addScaledVector(d, -along).length(), at = hip.clone().addScaledVector(d, 0.35 * along);
    const ground = g.world.ground.surface(at.x, at.z);
    const stem: Obstacle = { kind: "stem", x: at.x, z: at.z, y: ground, r: 1.5 * 0.35 * round, env: new Float32Array(8).fill(hip.y - ground + 1) };
    g.world.rocks.push(stem);
    body.findNearRocks();
  };
  return { inside, stretch, stemUnder };
}

describe("a landing spot", () => {
  test("is refused where the leg would sweep through a stem midway through its stance, though clear of it at touchdown and at lift-off", () => {
    const { g, gait, S, D } = still();
    const leg = legAt(g, 8, 1), own = new THREE.Vector3();
    expect(gait.landingSpot(leg, 0, S, D, own)).toBe(true);
    const ride = riding(g, leg, own);
    ride.stemUnder((S * D) / 2);
    // the leg is clear of it as it comes down and as it lifts, and crosses it between
    expect(ride.inside(0)).toBe(false);
    expect(ride.inside(S * D)).toBe(false);
    expect(ride.inside((S * D) / 2)).toBe(true);
    // the hip's own path passes it, so no spot along the body is a foothold either
    expect(gait.landingSpot(leg, 0, S, D, new THREE.Vector3())).toBe(false);
  });

  test("is kept where the leg would sweep through a stem only after its lift-off, its whole stance clear and within reach", () => {
    const { g, gait, S, D } = still();
    const leg = legAt(g, 8, 1), own = new THREE.Vector3();
    expect(gait.landingSpot(leg, 0, S, D, own)).toBe(true);
    // the stance runs S·D along the path; the stem stands under the tibia a third of a stride past it
    const stance = S * D, after = stance + S / 3, ride = riding(g, leg, own);
    ride.stemUnder(after);
    expect(ride.inside(after)).toBe(true);
    // judged here every hundredth of the stance, independently of the gait's own spacing
    for (let k = 0; k <= 100; k++) {
      const ahead = (stance * k) / 100;
      expect(ride.inside(ahead)).toBe(false);
      expect(ride.stretch(ahead)).toBeLessThan(STRAIN);
    }
    const got = new THREE.Vector3();
    expect(gait.landingSpot(leg, 0, S, D, got)).toBe(true);
    expect(got.distanceTo(own)).toBe(0);
  });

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
    // a boulder twice the leg's height standing halfway from where the hip will be at touchdown, three
    // strides ahead (worked from the trail), to where the foot would land in the open, so the leg drawn
    // on every spot from every hip of the stance crosses it
    const open = new THREE.Vector3();
    expect(gait.landingSpot(leg, remaining, S, D, open)).toBe(true);
    const touchdown = hipOn(poseMatrix(g.bug.body.trail.pose(segS(leg.i) - S * remaining, newPose()), new THREE.Matrix4(), new THREE.Quaternion()),
      leg.i, leg.side, new THREE.Vector3());
    const middle = touchdown.lerp(open, 0.5);
    g.world.rocks.push({ kind: "rock", x: middle.x, z: middle.z, y: g.world.ground.surface(middle.x, middle.z), r: 0.5, env: new Float32Array(8).fill(2) });
    g.bug.body.findNearRocks();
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
    leg.lift.copy(along(g, hip, u, 3, 0));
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

  test("drawn in to its reach where a boulder stands is kept off the boulder and still within its reach", () => {
    const { g, gait, S, D } = still();
    const leg = legAt(g, 8, 1), { hip, u } = outward(g, leg), start = leg.p, end = leg.p + 0.34;
    // lifted three units out, sixty degrees forward of straight out, away from where it will land
    const c = Math.cos(Math.PI / 3), s = Math.sin(Math.PI / 3) * -leg.side;
    const far = new THREE.Vector3(u.x * c - u.z * s, 0, u.x * s + u.z * c);
    const swingFrom = (): void => {
      leg.p = start;
      leg.lift.copy(along(g, hip, far, 3, 0));
      leg.foot.copy(leg.lift);
      leg.step = { kind: "swinging", start, end };
      stepStill(gait, S, D);
    };
    swingFrom();
    const open = leg.foot.clone();
    expect(gait.reach(leg, open)).toBeCloseTo(1, 9);
    // a low boulder round that spot, its centre a little in toward the hip and to one side, so a push
    // straight out from its centre would carry the foot farther out than the leg reaches
    const w = new THREE.Vector3(open.x - hip.x, 0, open.z - hip.z).normalize();
    const centre = open.clone().addScaledVector(w, -0.15).add(new THREE.Vector3(-w.z, 0, w.x).multiplyScalar(0.05));
    const rock: Obstacle = { kind: "rock", x: centre.x, z: centre.z, y: g.world.ground.surface(centre.x, centre.z), r: 0.25 - BERTH, env: new Float32Array(8).fill(0.01) };
    g.world.rocks.push(rock);
    g.bug.body.findNearRocks();
    const pushed = centre.clone().add(open.clone().sub(centre).setY(0).normalize().multiplyScalar(0.25));
    expect(Math.hypot(pushed.x - hip.x, pushed.z - hip.z)).toBeGreaterThan(Math.hypot(open.x - hip.x, open.z - hip.z) + 0.05);
    swingFrom();
    expect(stepOf(leg).kind).toBe("swinging");
    expect(Math.hypot(leg.foot.x - rock.x, leg.foot.z - rock.z)).toBeCloseTo(0.25, 9);
    expect(gait.reach(leg, leg.foot)).toBeLessThanOrEqual(1 + 1e-9);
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
    placeTarsus(leg.i, hip, leg.foot, UP, t);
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
