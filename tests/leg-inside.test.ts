/**
 * legInside (src/leg-pose.ts), whether a leg's femur or tibia dips into the ground: it asks once, round
 * the knee, whether any wood may be near the leg, and where none may it judges the leg's points by soil,
 * stone and boulder alone (board task 106f2db8). Its answer must be the plain one, Body.under asked of
 * every point, for every leg: beside a real box trunk (tests/tree-fixtures.ts, its sides 28 units from
 * its axis, 200 units from the body), over and under the soil, and under a boulder.
 */
import * as THREE from "three";
import { expect, test } from "vitest";
import { Body } from "../src/body.js";
import { Ground } from "../src/ground.js";
import { legInside } from "../src/leg-pose.js";
import type { Obstacle } from "../src/rocks.js";
import { ORIGIN_START } from "../src/start.js";
import { terrainHeight } from "../src/terrain.js";
import { TreeLayout } from "../src/tree-layout.js";
import { METRE, standTree } from "../src/tree-shape.js";
import { seededRandom } from "../src/world/random.js";
import { box } from "./tree-fixtures.js";

const SCALE = 4.2, SIDE = 0.05 * SCALE * METRE, AT = 200;
/** A boulder 3 high and 1.5 wide stood 2 along x from the body's start. */
const ROCK: Obstacle = { kind: "rock", x: 2, z: 0, y: terrainHeight(2, 0), r: 1.5, env: Float32Array.of(3, 3, 3) };
const body = new Body(new Ground(new TreeLayout([{ i: 0, j: 0, x: AT, y: terrainHeight(AT, 0), z: 0, shape: standTree(box(), SCALE, 0) }])), [ROCK], ORIGIN_START);
const over = (x: number, up: number, z: number): THREE.Vector3 => new THREE.Vector3(x, terrainHeight(x, z) + up, z);
const _v = new THREE.Vector3();
/** How far along the femur and the tibia a leg is judged (leg-pose.ts ALONG), written out again. */
const TESTED = [0.35, 0.5, 0.7, 1];
/** The plain answer: under asked of each of the leg's points, the wood with it. */
const plain = (hip: THREE.Vector3, knee: THREE.Vector3, ankle: THREE.Vector3): boolean =>
  TESTED.some(f => body.under(_v.lerpVectors(hip, knee, f)) || body.under(_v.lerpVectors(knee, ankle, f)));
/** The same with the wood left out: what a leg clear of every tree is judged by. */
const offWood = (hip: THREE.Vector3, knee: THREE.Vector3, ankle: THREE.Vector3): boolean =>
  TESTED.some(f => body.underOffWood(_v.lerpVectors(hip, knee, f)) || body.underOffWood(_v.lerpVectors(knee, ankle, f)));

test("is the plain answer for six hundred legs about a trunk, in its wood, beside it, clear of it and under the soil", () => {
  const rng = seededRandom(29), span = (lo: number, hi: number): number => lo + (hi - lo) * rng();
  const legs: { hip: THREE.Vector3; knee: THREE.Vector3; ankle: THREE.Vector3 }[] = [];
  for (let n = 0; n < 600; n++) {
    // hips from 4 inside the box's +x side to 30 off it, from 1 under the soil to 20 over it; every
    // other leg's bones up to 8 a side long, so a knee clear of the wood has an ankle in it
    const hip = over(AT + SIDE + span(-4, 30), span(-1, 20), span(-10, 10)), len = n % 2 === 0 ? 1.5 : 8;
    const knee = hip.clone().add(new THREE.Vector3(span(-len, len), span(-len, len), span(-len, len)));
    legs.push({ hip, knee, ankle: knee.clone().add(new THREE.Vector3(span(-len, len), span(-len, len), span(-len, len))) });
  }
  const wanted = legs.map(l => plain(l.hip, l.knee, l.ankle));
  expect(legs.map(l => legInside(body, l.hip, l.knee, l.ankle))).toStrictEqual(wanted);
  // what the six hundred hold: legs with no wood about them, in the ground and out of it; legs with wood
  // about, likewise; and legs in the ground by the wood alone
  const about = legs.map(l => body.woodAbout(l.knee, Math.max(l.knee.distanceTo(l.hip), l.knee.distanceTo(l.ankle))));
  const count = (wood: boolean, inside: boolean): number => legs.filter((_, n) => about[n] === wood && wanted[n] === inside).length;
  for (const n of [count(false, true), count(false, false), count(true, true), count(true, false)]) expect(n).toBeGreaterThan(20);
  expect(legs.filter((l, n) => wanted[n] === true && !offWood(l.hip, l.knee, l.ankle)).length).toBeGreaterThan(50);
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
