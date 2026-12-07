/**
 * poseLegJudged (src/leg-pose.ts): poseLeg, and whether the pose it wrote has femur or tibia in the
 * ground, which the gait asks of every foothold it weighs and every swinging foot (board task
 * 106f2db8). poseLeg judges the bend it keeps already, so the pose is judged again only where its
 * ankle was moved afterwards: drawn in to the leg's reach, or rounded in its last place. Its pose and
 * distance must be poseLeg's, its verdict the plain answer for the pose written (Body.under asked of
 * every point, tests/leg-fixtures.ts), and it must ask the ground nothing poseLeg does not ask
 * wherever the ankle stood. The legs stand among forty stones and a boulder on the soil, their feet
 * from half under it to 0.4 over it, every third reaching for a foot up to three of its spans away.
 */
import * as THREE from "three";
import { expect, test } from "vitest";
import { Body } from "../src/body.js";
import { WALKING } from "../src/dimensions.js";
import { Ground } from "../src/ground.js";
import { legInside, legReach, placeTarsus, poseLeg, poseLegJudged, type LegPose } from "../src/leg-pose.js";
import { ORIGIN_START } from "../src/start.js";
import { stoneShape } from "../src/stones.js";
import { terrainHeight } from "../src/terrain.js";
import { TreeLayout } from "../src/tree-layout.js";
import { seededRandom } from "../src/world/random.js";
import { R, plateau } from "./cast-fixtures.js";
import { ROCK, over, plain, scatter } from "./leg-fixtures.js";

/** A body that counts the points it is asked about one at a time (Body.underBy), each answered as Body answers it. */
class Counting extends Body {
  asked = 0;
  override underBy(p: THREE.Vector3, floor: number, wood: boolean): boolean {
    this.asked++;
    return super.underBy(p, floor, wood);
  }
}

const UP = new THREE.Vector3(0, 1, 0);
const ground = new Ground(new TreeLayout([]));
scatter(ground.stones, seededRandom(53));
/** Where a slab stands far from every generated leg: the plateau's square, 0.4 wide, with its top 0.45 over the soil. */
const SLAB_X = 21;
ground.stones.add(stoneShape(plateau.map((v, n) => (n % 3 === 1 ? 0.45 : v)), R), SLAB_X, terrainHeight(SLAB_X, 0), 0);
const stony = new Counting(ground, [ROCK], ORIGIN_START);
/** How many points the body is asked about while `run` runs. */
const asking = (run: () => void): number => { const from = stony.asked; run(); return stony.asked - from; };

/** A leg to pose: its segment, its hip and its foothold. */
interface Stand { readonly i: number; readonly hip: THREE.Vector3; readonly foot: THREE.Vector3 }
const newLeg = (): LegPose => ({ knee: new THREE.Vector3(), ankle: new THREE.Vector3(), out: new THREE.Vector3(), tipEnd: new THREE.Vector3() });
const pose = (s: Stand, into: LegPose): number => poseLeg(stony, s.i, s.hip, s.foot, UP, UP, into);
/** Where the tarsus puts a stand's ankle, which poseLeg judges its bends with before it draws the ankle in. */
const tarsusAnkle = (s: Stand): THREE.Vector3 => { const p = newLeg(); placeTarsus(s.i, s.hip, s.foot, UP, p); return p.ankle; };
const numbers = (dist: number, p: LegPose): number[] => [dist, ...p.knee.toArray(), ...p.ankle.toArray(), ...p.out.toArray(), ...p.tipEnd.toArray()];

/** Nine hundred stands drawn from a seed, a leg of every walking segment in turn. */
function stands(seed: number): Stand[] {
  const rng = seededRandom(seed), span = (lo: number, hi: number): number => lo + (hi - lo) * rng();
  return Array.from({ length: 900 }, (_, n) => {
    const i = n % WALKING, hip = over(span(-3, 4), span(0.2, 1.2), span(-3, 3));
    // two feet in three within nine tenths of the leg's span of its hip, the third up to three spans off
    const far = span(0.3, 1) * (n % 3 === 0 ? 3 : 0.9) * legReach(i), round = span(0, 2 * Math.PI);
    return { i, hip, foot: over(hip.x + far * Math.cos(round), span(-0.5, 0.4), hip.z + far * Math.sin(round)) };
  });
}
const LEGS = stands(59);

test("writes poseLeg's pose and distance, and its verdict is the plain answer for the pose written, over nine hundred legs", () => {
  const judged = LEGS.map((s, n) => {
    // the verdict starts as either answer, so one never written is caught
    const into = newLeg(), verdict = { inside: n % 2 === 0 }, dist = poseLegJudged(stony, s.i, s.hip, s.foot, UP, UP, into, verdict);
    return { s, into, dist, inside: verdict.inside };
  });
  expect(judged.map(j => numbers(j.dist, j.into))).toStrictEqual(LEGS.map(s => { const into = newLeg(); return numbers(pose(s, into), into); }));
  const wanted = judged.map(j => plain(stony, { hip: j.s.hip, knee: j.into.knee, ankle: j.into.ankle }));
  expect(judged.map(j => j.inside)).toStrictEqual(wanted);
  // what the nine hundred hold: legs in the ground and clear of it, and legs past their reach whose
  // drawing in changed the answer: the bend poseLeg judged, its ankle where the tarsus put it, is in
  // the ground, and the pose written is clear (the other way about is the last case below)
  expect(wanted.filter(w => w).length).toBeGreaterThan(150);
  expect(wanted.filter(w => !w).length).toBeGreaterThan(150);
  const asJudged = judged.map(j => plain(stony, { hip: j.s.hip, knee: j.into.knee, ankle: tarsusAnkle(j.s) }));
  expect(judged.filter((j, n) => j.dist > legReach(j.s.i) && asJudged[n] === true && wanted[n] === false).length).toBeGreaterThan(20);
});

test("asks the ground what poseLeg asks where the ankle stands as it was judged, and one judging more where it moved", () => {
  const verdict = { inside: false }, classes = { stood: 0, rounded: 0, drawn: 0 };
  for (const s of LEGS) {
    const into = newLeg(), posing = asking(() => pose(s, into));
    const once = asking(() => legInside(stony, s.hip, into.knee, into.ankle));
    const stood = into.ankle.equals(tarsusAnkle(s));
    expect(asking(() => poseLegJudged(stony, s.i, s.hip, s.foot, UP, UP, newLeg(), verdict))).toBe(stood ? posing : posing + once);
    if (stood) classes.stood++;
    else if (pose(s, into) > legReach(s.i)) classes.drawn++;
    else classes.rounded++;
  }
  // most ankles stand; some within reach are rewritten a last place off; the far third are drawn in
  expect(classes.stood).toBeGreaterThan(400);
  expect(classes.rounded).toBeGreaterThan(0);
  expect(classes.drawn).toBeGreaterThan(150);
});

test("a leg standing clear within its reach is judged once: four points along each bone", () => {
  // open soil 8 along x, clear of the stones (3 about the start) and the boulder: the hip 0.6 over it,
  // the foot on it 0.9 out, where the front leg spans 1.225
  const s: Stand = { i: 0, hip: over(8, 0.6, 0), foot: over(8.9, 0, 0) }, into = newLeg(), verdict = { inside: true };
  const asked = asking(() => poseLegJudged(stony, s.i, s.hip, s.foot, UP, UP, into, verdict));
  expect(into.ankle.toArray()).toStrictEqual(tarsusAnkle(s).toArray());
  expect([verdict.inside, asked]).toStrictEqual([false, 8]);
});

test("a leg stretched toward a foot under the soil is judged by the ankle drawn in, not the one its bends were tried with", () => {
  // the foot 0.6 under the soil three spans out puts the tarsus's ankle under it too, so every bend is
  // tried in the ground; the ankle drawn in to the leg's span, a third of the way there, is over it
  const s: Stand = { i: 0, hip: over(8, 0.6, 0), foot: over(8 + 3 * legReach(0), -0.6, 0) }, into = newLeg(), verdict = { inside: true };
  expect(poseLegJudged(stony, s.i, s.hip, s.foot, UP, UP, into, verdict)).toBeGreaterThan(legReach(0));
  expect(stony.under(tarsusAnkle(s))).toBe(true);
  expect(plain(stony, { hip: s.hip, knee: into.knee, ankle: into.ankle })).toBe(false);
  expect(verdict.inside).toBe(false);
});

test("a leg stretched out over a slab is judged in the ground where the ankle drawn in puts its tibia through it", () => {
  // the slab (SLAB_X) stands from 0.8 to 1.2 out from the hip, its top 0.45 over the soil. The hip is
  // 0.3 over the soil and the foot on it three spans out, so the leg lies straight at some 0.3 over
  // it: the femur ends 0.57 out, short of the slab, and as its bends were tried the tibia's points
  // stood 1.56 out and farther, past it, while drawn in to the span they stand 0.80 to 1.225 out
  const s: Stand = { i: 0, hip: over(SLAB_X - 1, 0.3, 0), foot: over(SLAB_X - 1 + 3 * legReach(0), 0, 0) }, into = newLeg(), verdict = { inside: false };
  poseLegJudged(stony, s.i, s.hip, s.foot, UP, UP, into, verdict);
  expect(plain(stony, { hip: s.hip, knee: into.knee, ankle: tarsusAnkle(s) })).toBe(false);
  expect(stony.under(new THREE.Vector3().lerpVectors(into.knee, into.ankle, 0.5))).toBe(true);
  expect(verdict.inside).toBe(true);
});
