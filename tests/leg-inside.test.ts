/**
 * legInside (src/leg-pose.ts), whether a leg's femur or tibia dips into the ground: it asks once, round
 * the knee, whether any wood may be near the leg and how high the floor stands about it, and judges
 * each of the leg's points only as far as those leave open (board task 106f2db8). Its answer must be
 * the plain one, Body.under asked of every point, for every leg: beside a real box trunk
 * (tests/tree-fixtures.ts, its sides 28 units from its axis, 200 units from the body), over and under
 * the soil, among stones and under a boulder.
 */
import * as THREE from "three";
import { expect, test } from "vitest";
import { Body } from "../src/body.js";
import { Ground } from "../src/ground.js";
import { legInside } from "../src/leg-pose.js";
import type { Obstacle } from "../src/rocks.js";
import { ORIGIN_START } from "../src/start.js";
import { stoneShape } from "../src/stones.js";
import { terrainHeight } from "../src/terrain.js";
import { TreeLayout } from "../src/tree-layout.js";
import { METRE, standTree } from "../src/tree-shape.js";
import { seededRandom } from "../src/world/random.js";
import { R, plateau } from "./cast-fixtures.js";
import { box } from "./tree-fixtures.js";

const SCALE = 4.2, SIDE = 0.05 * SCALE * METRE, AT = 200;
/** A boulder 3 high and 1.5 wide stood 2 along x from the body's start. */
const ROCK: Obstacle = { kind: "rock", x: 2, z: 0, y: terrainHeight(2, 0), r: 1.5, env: Float32Array.of(3, 3, 3) };
const body = new Body(new Ground(new TreeLayout([{ i: 0, j: 0, x: AT, y: terrainHeight(AT, 0), z: 0, shape: standTree(box(), SCALE, 0) }])), [ROCK], ORIGIN_START);
const over = (x: number, up: number, z: number): THREE.Vector3 => new THREE.Vector3(x, terrainHeight(x, z) + up, z);
/** How far along the femur and the tibia a leg is judged (leg-pose.ts ALONG), written out again. */
const TESTED = [0.35, 0.5, 0.7, 1];
/** A leg's three joints. */
interface Joints { readonly hip: THREE.Vector3; readonly knee: THREE.Vector3; readonly ankle: THREE.Vector3 }
/** The points a leg is judged at. */
const points = (l: Joints): THREE.Vector3[] => TESTED.flatMap(f => [new THREE.Vector3().lerpVectors(l.hip, l.knee, f), new THREE.Vector3().lerpVectors(l.knee, l.ankle, f)]);
/** The plain answer: under asked of each of the leg's points, the wood with it. */
const plain = (on: Body, l: Joints): boolean => points(l).some(p => on.under(p));
/** The same with the wood left out: what a leg clear of every tree is judged by. */
const offWood = (on: Body, l: Joints): boolean => points(l).some(p => on.underBy(p, Infinity, false));
/** How far from its knee a leg's points may lie: the longer of its femur and its tibia. */
const reach = (l: Joints): number => Math.max(l.knee.distanceTo(l.hip), l.knee.distanceTo(l.ankle));
/** Legs drawn from a seed: hips from `hip`, and each bone up to bone(n) a side long from the joint before. */
function drawn(seed: number, count: number, hip: (span: (lo: number, hi: number) => number) => THREE.Vector3, bone: (n: number) => number): Joints[] {
  const rng = seededRandom(seed), span = (lo: number, hi: number): number => lo + (hi - lo) * rng();
  return Array.from({ length: count }, (_, n) => {
    const h = hip(span), len = bone(n), step = (): THREE.Vector3 => new THREE.Vector3(span(-len, len), span(-len, len), span(-len, len));
    const knee = h.clone().add(step());
    return { hip: h, knee, ankle: knee.clone().add(step()) };
  });
}

test("is the plain answer for six hundred legs about a trunk, in its wood, beside it, clear of it and under the soil", () => {
  // hips from 4 inside the box's +x side to 30 off it, from 1 under the soil to 20 over it; every
  // other leg's bones up to 8 a side long, so a knee clear of the wood has an ankle in it
  const legs = drawn(29, 600, span => over(AT + SIDE + span(-4, 30), span(-1, 20), span(-10, 10)), n => (n % 2 === 0 ? 1.5 : 8));
  const wanted = legs.map(l => plain(body, l));
  expect(legs.map(l => legInside(body, l.hip, l.knee, l.ankle))).toStrictEqual(wanted);
  // what the six hundred hold: legs with no wood about them, in the ground and out of it; legs with wood
  // about, likewise; legs in the ground by the wood alone; and legs in it by a point over the floor about
  // them, which only the wood is asked of
  const about = legs.map(l => body.woodAbout(l.knee, reach(l)));
  const count = (wood: boolean, inside: boolean): number => legs.filter((_, n) => about[n] === wood && wanted[n] === inside).length;
  for (const n of [count(false, true), count(false, false), count(true, true), count(true, false)]) expect(n).toBeGreaterThan(20);
  expect(legs.filter((l, n) => wanted[n] === true && !offWood(body, l)).length).toBeGreaterThan(50);
  expect(legs.filter(l => points(l).some(p => p.y >= body.floorAbout(l.knee, reach(l)) && body.under(p))).length).toBeGreaterThan(50);
});

test("is the plain answer for six hundred legs among stones and a boulder, most of their points over the floor about them", () => {
  // no tree stands: forty plateaus 0.15 high and 0.4 wide on the soil 3 about the body's start, and
  // the boulder; hips from 0.3 under the soil to 1.2 over it, bones up to 0.5 a side
  const ground = new Ground(new TreeLayout([])), rng = seededRandom(43), shape = stoneShape(plateau, R);
  for (let n = 0; n < 40; n++) { const x = 6 * rng() - 3, z = 6 * rng() - 3; ground.stones.add(shape, x, terrainHeight(x, z), z); }
  const stony = new Body(ground, [ROCK], ORIGIN_START);
  const legs = drawn(47, 600, span => over(span(-3, 4), span(-0.3, 1.2), span(-3, 3)), () => 0.5);
  const wanted = legs.map(l => plain(stony, l));
  expect(legs.map(l => legInside(stony, l.hip, l.knee, l.ankle))).toStrictEqual(wanted);
  // what they hold: legs in the ground and out of it; legs in it over the soil, so by a stone or the
  // boulder alone; and points at or over their leg's floor, which nothing is asked of
  expect(wanted.filter(w => w).length).toBeGreaterThan(100);
  expect(wanted.filter(w => !w).length).toBeGreaterThan(100);
  expect(legs.filter((l, n) => wanted[n] === true && points(l).every(p => p.y >= terrainHeight(p.x, p.z) + 0.006)).length).toBeGreaterThan(20);
  expect(legs.flatMap(l => points(l).filter(p => p.y >= stony.floorAbout(l.knee, reach(l)))).length).toBeGreaterThan(1000);
});

test("a long tibia reaching into the wood from a knee clear of it is in the ground", () => {
  // five over the soil: the knee 9 off the box's side, where a ball of 2 round it holds no wood
  // (tests/body.test.ts), the ankle 1 inside that side, so the tibia's end is in the wood 10 from the knee
  const hip = over(AT + SIDE + 10, 6, 0), knee = over(AT + SIDE + 9, 5, 0);
  expect(body.woodAbout(knee, 2)).toBe(false);
  expect(legInside(body, hip, knee, over(AT + SIDE - 1, 5, 0))).toBe(true);
  // and the same leg with its ankle 8 off the side is clear
  expect(legInside(body, hip, knee, over(AT + SIDE + 8, 5, 0))).toBe(false);
});

test("a leg far from every tree is in the ground under the soil or a boulder's top, and not over them", () => {
  const y = terrainHeight(2, 0), leg = (lift: number): boolean =>
    legInside(body, new THREE.Vector3(2, y + 4 + lift, 0), new THREE.Vector3(2, y + 3.5 + lift, 0), new THREE.Vector3(2, y + 2 + lift, 0));
  // straight down over the boulder's middle: its ankle 1 under the boulder's top, then the whole leg
  // lifted 3, its ankle 2 over it
  expect([leg(0), leg(3)]).toStrictEqual([true, false]);
  // off the boulder at x 6: an ankle half under the soil, and one half over it
  const ankle = (up: number): boolean => legInside(body, over(6, 2, 0), over(6.5, 1.5, 0), over(7, up, 0));
  expect([ankle(-0.5), ankle(0.5)]).toStrictEqual([true, false]);
});
