/**
 * Fixtures the tests of what a leg must not pass through share (Body.under and its bounds, legInside,
 * poseLegJudged): a boulder, plateau stones scattered about the body's start, a leg's joints and the
 * points it is judged at, and the plain answer those tests hold the quicker ones to.
 */
import * as THREE from "three";
import type { Body } from "../src/body.js";
import type { Obstacle } from "../src/rocks.js";
import { stoneShape, type StoneField } from "../src/stones.js";
import { terrainHeight } from "../src/terrain.js";
import { R, plateau } from "./cast-fixtures.js";

/** A boulder 3 high and 1.5 wide stood 2 along x from the body's start. */
export const ROCK: Obstacle = { kind: "rock", x: 2, z: 0, y: terrainHeight(2, 0), r: 1.5, env: Float32Array.of(3, 3, 3) };

/** The point `up` over the soil at (x, z). */
export const over = (x: number, up: number, z: number): THREE.Vector3 => new THREE.Vector3(x, terrainHeight(x, z) + up, z);

/** Forty plateaus (tests/cast-fixtures.ts, 0.15 high and 0.4 wide) stood on the soil 3 about the body's start, two draws of rng each. */
export function scatter(stones: StoneField, rng: () => number): void {
  const shape = stoneShape(plateau, R);
  for (let n = 0; n < 40; n++) { const x = 6 * rng() - 3, z = 6 * rng() - 3; stones.add(shape, x, terrainHeight(x, z), z); }
}

/** How far along the femur and the tibia a leg is judged (leg-pose.ts ALONG), written out again. */
const TESTED = [0.35, 0.5, 0.7, 1];
/** A leg's three joints. */
export interface Joints { readonly hip: THREE.Vector3; readonly knee: THREE.Vector3; readonly ankle: THREE.Vector3 }
/** The points a leg is judged at. */
export const points = (l: Joints): THREE.Vector3[] => TESTED.flatMap(f => [new THREE.Vector3().lerpVectors(l.hip, l.knee, f), new THREE.Vector3().lerpVectors(l.knee, l.ankle, f)]);
/** The plain answer: under asked of each of the leg's points, the wood with it. */
export const plain = (on: Body, l: Joints): boolean => points(l).some(p => on.under(p));
