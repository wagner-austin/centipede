/**
 * A leg's pose from hip to foothold, on a real game's centipede in Chromium: over generated footholds
 * near and far the femur keeps its length, the tibia meets the ankle wherever the two can, an ankle
 * past their reach is drawn in to it; the knee bends up and in on an ordinary leg and out and down on
 * a steep one, and where that steep leg's knee is in a boulder it bends the other way if the leg leans
 * enough for its stronger pull to turn it, and is turned about hip-to-ankle to the first turn clear of
 * it where neither pull does; and a femur dipping into a boulder only at its middle is caught.
 */
import * as THREE from "three";
import { describe, expect, test } from "vitest";
import { BUG_SCALE, LEG, legScale } from "../../src/dimensions.js";
import type { Game } from "../../src/game.js";
import { TARSUS_SLOPE, UP, hipOf, legInside, placeTarsus, poseLeg, type LegPose } from "../../src/leg-pose.js";
import { rockTopAt, type Obstacle } from "../../src/rocks.js";
import { seededRandom } from "../../src/world/random.js";
import { legAt, makeGame } from "./page.js";

// where along femur and tibia a leg is tested: measure.ts's third, two thirds and whole way, and the femur's middle
const ALONG = [0.35, 0.5, 0.7, 1];
// the ground's whisker: a point this close above the surface or a boulder's top counts as in it
const WHISKER = 0.006;

const newPose = (): LegPose => ({ knee: new THREE.Vector3(), ankle: new THREE.Vector3(), out: new THREE.Vector3(), tipEnd: new THREE.Vector3() });

/** The ankle the tarsus puts down on `foot`, before any drawing in, and its outward direction. */
function tarsusOn(i: number, hip: THREE.Vector3, foot: THREE.Vector3): LegPose {
  const p = newPose();
  placeTarsus(i, hip, foot, UP, p);
  return p;
}

/** Whether p is in the ground or a boulder, judged here from the surface and each boulder's top. */
function sunk(g: Game, p: THREE.Vector3): boolean {
  return p.y < g.world.ground.surface(p.x, p.z) + WHISKER || g.world.rocks.some(r => p.y < rockTopAt(r, p.x, p.z) + WHISKER);
}

/** The points of a leg posed hip, knee, ankle that are tested against the ground. */
function samples(hip: THREE.Vector3, knee: THREE.Vector3, ankle: THREE.Vector3): THREE.Vector3[] {
  return ALONG.flatMap(f => [new THREE.Vector3().lerpVectors(hip, knee, f), new THREE.Vector3().lerpVectors(knee, ankle, f)]);
}

/** A narrow flat-topped boulder standing under p, its top `above` over p. */
function postUnder(g: Game, p: THREE.Vector3, r: number, above: number): Obstacle {
  const y = g.world.ground.surface(p.x, p.z);
  const rock: Obstacle = { kind: "rock", x: p.x, z: p.z, y, r, env: new Float32Array(8).fill(p.y - y + above) };
  g.world.rocks.push(rock);
  g.bug.body.findNearRocks();
  return rock;
}

describe("a leg posed on a foothold", () => {
  test("over generated footholds keeps its femur's length, meets the ankle with its tibia where both reach, and draws a far ankle in", () => {
    const g = makeGame();
    g.bug.update(1e-6);
    const leg = legAt(g, 8, 1), hip = hipOf(g.bug.body, 8, 1, new THREE.Vector3());
    const ls = legScale(8), a = LEG.femur * ls, b = LEG.tibia * ls, rnd = seededRandom(7);
    let close = 0, between = 0, far = 0;
    for (let n = 0; n < 400; n++) {
      // footholds on the ground from right under the hip to well past the leg's reach, all round it
      const r = 0.02 + rnd() * 1.9 * BUG_SCALE, t = rnd() * Math.PI * 2;
      const foot = new THREE.Vector3(hip.x + r * Math.cos(t), 0, hip.z + r * Math.sin(t));
      foot.y = g.world.ground.surface(foot.x, foot.z) + 0.004;
      const free = tarsusOn(leg.i, hip, foot), want = free.ankle.distanceTo(hip);
      const pose = newPose(), dist = poseLeg(g.bug.body, leg.i, hip, foot, UP, UP, pose);
      expect(dist).toBeCloseTo(want, 12);
      expect(pose.knee.distanceTo(hip)).toBeCloseTo(a, 9);
      expect(pose.ankle.distanceTo(hip)).toBeCloseTo(Math.min(want, a + b), 9);
      expect(pose.ankle.clone().sub(hip).normalize().dot(free.ankle.clone().sub(hip).normalize())).toBeCloseTo(1, 12);
      if (want <= Math.abs(a - b)) close++;
      else if (want < a + b - 1e-3) { between++; expect(pose.knee.distanceTo(pose.ankle)).toBeCloseTo(b, 9); }
      else if (want >= a + b) far++;
    }
    // the generator reached all three: folded past the tibia's reach, between, and past both
    expect(close).toBeGreaterThan(0);
    expect(between).toBeGreaterThan(100);
    expect(far).toBeGreaterThan(0);
  });

  // A leg rising from its hip at angle th from upright, out along +x, lies in the upright plane of x;
  // the two ways its knee can bend, square to hip-to-ankle in that plane, are out-and-down (cos th,
  // -sin th) and up-and-in. A pull of k up plus out bends it out-and-down while k sin th < cos th,
  // so a pull of 1.2 bends it that way for tan th below 1/1.2 and 5 for tan th below 1/5.
  test.each([
    // tan th, whether the out-and-down knee is blocked by a post, the way it bends (1 out-and-down, -1 up-and-in)
    [1.5, false, -1],   // an ordinary leg leaning well out: up and in
    [0.6, false, 1],    // a steep leg in the open: out and down
    [0.6, true, -1],    // blocked there, and leaning past atan(1/5): bent up and in instead
  ] as const)("rising at atan(%f) from upright, blocked %s, bends its knee %i", (tan, blocked, way) => {
    const { g, hip, ankle, foot, kneeOf } = risingLeg(tan);
    if (blocked) {
      postUnder(g, kneeOf(1), 0.02, 0.01);
      // the post holds the out-and-down knee, and none of the leg bent the other way
      expect(samples(hip, kneeOf(1), ankle).some(p => sunk(g, p))).toBe(true);
      expect(samples(hip, kneeOf(-1), ankle).some(p => sunk(g, p))).toBe(false);
    }
    const p = newPose();
    poseLeg(g.bug.body, 8, hip, foot, UP, UP, p);
    expect(p.knee.distanceTo(kneeOf(way))).toBeLessThan(1e-9);
  });

  test("rising at atan(0.18) from upright, blocked, steeper than either pull can bend round: its knee turned about hip-to-ankle to the first turn clear of the post", () => {
    // claim cf088857, upheld: both pulls bend so steep a leg out and down, into the post; the knee turns
    // from there about hip-to-ankle, a twelfth of a half turn at a time, +1, -1, +2, -2 and on, to the
    // first turn the leg clears the post at, its femur and tibia keeping their lengths
    const { g, hip, ankle, foot, kneeOf, a, b } = risingLeg(0.18);
    postUnder(g, kneeOf(1), 0.02, 0.01);
    expect(samples(hip, kneeOf(1), ankle).some(q => sunk(g, q))).toBe(true);
    const axis = ankle.clone().sub(hip).normalize(), arm = kneeOf(1).sub(hip), turned = new THREE.Vector3(), q = new THREE.Quaternion();
    let want: THREE.Vector3 | null = null;
    for (let n = 0; n < 16 && want === null; n++) {
      turned.copy(arm).applyQuaternion(q.setFromAxisAngle(axis, (n % 2 === 0 ? 1 : -1) * Math.floor(n / 2 + 1) * (Math.PI / 12))).add(hip);
      if (!samples(hip, turned, ankle).some(s => sunk(g, s))) want = turned.clone();
    }
    if (want === null) throw new Error("no turn of the knee clears the post");
    const p = newPose();
    poseLeg(g.bug.body, 8, hip, foot, UP, UP, p);
    expect(p.knee.distanceTo(want)).toBeLessThan(1e-9);
    // checked apart from the turn: clear of the post and the ground, and the bones their own lengths
    expect(samples(hip, p.knee, p.ankle).some(s => sunk(g, s))).toBe(false);
    expect(p.knee.distanceTo(hip)).toBeCloseTo(a, 9);
    expect(p.knee.distanceTo(p.ankle)).toBeCloseTo(b, 9);
  });
});

/**
 * Leg 8 rising from a hip three units over the body's middle at angle atan(tan) from upright, out along
 * +x: the foot that puts its ankle 0.7 from the hip, and where the knee lies bent out and down (w = 1)
 * or up and in (w = -1), square to hip-to-ankle in the upright plane of x.
 */
function risingLeg(tan: number): {
  g: Game; hip: THREE.Vector3; ankle: THREE.Vector3; foot: THREE.Vector3; kneeOf: (w: number) => THREE.Vector3; a: number; b: number;
} {
  const g = makeGame();
  g.bug.update(1e-6);
  const ls = legScale(8), a = LEG.femur * ls, b = LEG.tibia * ls, T = LEG.tarsus * ls, L = 0.7 * BUG_SCALE;
  const th = Math.atan(tan), s = Math.hypot(TARSUS_SLOPE, 1);
  // the hip three units over the body's middle, clear of the ground, and the foot that puts the
  // ankle L from it at angle th: the tarsus runs up from the claw's end (0.02 up, 0.006 out, scaled)
  // along (-TARSUS_SLOPE out, 1 up) normalised, for its length T
  const mid = g.bug.body.seg(7), hip = new THREE.Vector3(mid.x, g.world.ground.surface(mid.x, mid.z) + 3 * BUG_SCALE, mid.z);
  const ankle = new THREE.Vector3(hip.x + L * Math.sin(th), hip.y + L * Math.cos(th), hip.z);
  const foot = new THREE.Vector3(ankle.x - 0.006 * BUG_SCALE + TARSUS_SLOPE * T / s, ankle.y - 0.02 * BUG_SCALE - T / s, hip.z);
  expect(tarsusOn(8, hip, foot).ankle.distanceTo(ankle)).toBeLessThan(1e-12);
  const outDown = new THREE.Vector3(Math.cos(th), -Math.sin(th), 0);
  const kneeOf = (w: number): THREE.Vector3 => {
    const along = (a * a - b * b + L * L) / (2 * L), off = Math.sqrt(a * a - along * along);
    return hip.clone().addScaledVector(ankle.clone().sub(hip).normalize(), along).addScaledVector(outDown, w * off);
  };
  return { g, hip, ankle, foot, kneeOf, a, b };
}

describe("a leg dipping into a boulder", () => {
  test("only at its femur's middle is caught", () => {
    const g = makeGame();
    g.bug.update(1e-6);
    const leg = legAt(g, 8, 1), hip = hipOf(g.bug.body, 8, 1, new THREE.Vector3());
    // far out, so the femur slopes and its tested points stand apart: square under the hip it would be near upright
    const foot = new THREE.Vector3(hip.x + 1.4 * BUG_SCALE, 0, hip.z);
    foot.y = g.world.ground.surface(foot.x, foot.z) + 0.004;
    const p = newPose();
    poseLeg(g.bug.body, leg.i, hip, foot, UP, UP, p);
    expect(legInside(g.bug.body, hip, p.knee, p.ankle)).toBe(false);
    const mid = new THREE.Vector3().lerpVectors(hip, p.knee, 0.5);
    const rock = postUnder(g, mid, 0.01, 0.005);
    // the post holds the femur's middle and no other point the leg is tested at
    const pts = samples(hip, p.knee, p.ankle), inPost = pts.filter(q => q.y < rockTopAt(rock, q.x, q.z) + WHISKER);
    expect(inPost).toHaveLength(1);
    expect(inPost[0]?.distanceTo(mid)).toBe(0);
    expect(legInside(g.bug.body, hip, p.knee, p.ankle)).toBe(true);
  });
});
