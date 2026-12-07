/**
 * Body.under, what a leg must not pass through (src/body.ts, read by leg-pose.ts for every article of
 * every leg): the soil, and the trees' wood above it, as well as a nearby boulder's top. The trunk is a
 * real box solid (tests/tree-fixtures.ts) stood at the game's scale in a real Ground, 200 units off the
 * body, so its sides stand 28 units from its axis and it rises 112 units over its foot. Beside under
 * stand the two questions a whole leg is judged by (board task 106f2db8): woodAbout, whether wood may
 * come near a ball, and underOffWood, under with the wood not asked.
 */
import * as THREE from "three";
import { expect, test } from "vitest";
import { Body } from "../src/body.js";
import { Ground } from "../src/ground.js";
import { ORIGIN_START } from "../src/start.js";
import { terrainHeight } from "../src/terrain.js";
import { TreeLayout } from "../src/tree-layout.js";
import { METRE, WOOD_REACH, standTree } from "../src/tree-shape.js";
import type { Obstacle } from "../src/rocks.js";
import { box, openTrees } from "./tree-fixtures.js";

const SCALE = 4.2, SIDE = 0.05 * SCALE * METRE, AT = 200;
const over = (x: number, up: number): THREE.Vector3 => new THREE.Vector3(x, terrainHeight(x, 0) + up, 0);
const boxAt = (): Ground => new Ground(new TreeLayout([{ i: 0, j: 0, x: AT, y: terrainHeight(AT, 0), z: 0, shape: standTree(box(), SCALE, 0) }]));

test("wood may be about a ball its bark reaches into, not one clear of it, and always one wider than the trees answer for", () => {
  const body = new Body(boxAt(), [], ORIGIN_START);
  // balls of radius 2 five over the soil: 1 off the box's side its wood is 1 away; 20 off it and 200
  // off it the nearest wood is 20 and 172 away
  expect([AT + SIDE + 1, AT + SIDE + 20, 0].map(x => body.woodAbout(over(x, 5), 2))).toStrictEqual([true, false, false]);
  // the trees answer for no ball wider than their reach, 0.1 of a scan unit, 56 units at this scale:
  // one of 55 round the far point is clear of the wood 172 away, one of 57 is not vouched for, and one
  // of 300 holds the box
  expect(WOOD_REACH * SCALE * METRE).toBeCloseTo(56, 9);
  expect([55, 57, 300].map(about => body.woodAbout(over(0, 5), about))).toStrictEqual([false, true, true]);
  // with no tree standing there is no wood, however wide the ball
  expect(new Body(new Ground(openTrees()), [], ORIGIN_START).woodAbout(over(0, 5), 1e9)).toBe(false);
});

test("under with the wood not asked is under by soil and boulder alone", () => {
  // a boulder 3 high and 1.5 wide stood 2 along x from the body's start
  const rock: Obstacle = { kind: "rock", x: 2, z: 0, y: terrainHeight(2, 0), r: 1.5, env: Float32Array.of(3, 3, 3) };
  const body = new Body(boxAt(), [rock], ORIGIN_START);
  // in the box's wood 50 over the soil; under the soil beside the box and far from it; over the bare
  // soil; under the boulder's top and over it
  const points = [over(AT + SIDE - 5, 50), over(AT + SIDE + 1, -0.5), over(0, -0.5), over(0, 0.5), over(2, 1), over(2, 3.5)];
  expect(points.map(p => body.under(p))).toStrictEqual([true, true, true, false, true, false]);
  expect(points.map(p => body.underOffWood(p))).toStrictEqual([false, true, true, false, true, false]);
});

test("is under a point in a trunk's wood high over the soil, and not under one just outside its side", () => {
  // the box's foot on the soil at (AT, 0)
  const body = new Body(boxAt(), [], ORIGIN_START);
  // 50 over the soil: in the wood 5 and 1 inside its +x side, its shell, where every leg meets wood (the
  // wood is read within HASH_CELL, some 11 units, of its bark: tree-layout.ts insideWood); clear 1
  // outside that side, and over bare soil far from any tree
  expect([over(AT + SIDE - 5, 50), over(AT + SIDE - 1, 50), over(AT + SIDE + 1, 50), over(0, 50)].map(p => body.under(p))).toStrictEqual([true, true, false, false]);
  // a point under the soil is under it, tree or no tree
  expect([over(AT + SIDE + 1, -0.5), over(0, -0.5)].map(p => body.under(p))).toStrictEqual([true, true]);

  // on the level floor clear of wood, Body.over and Body.liftOver read soil height directly
  const up = new THREE.Vector3(0, 1, 0);
  expect(body.over(over(0, 0.25), up, 1)).toBeCloseTo(0.25, 12);
  expect(body.over(over(0, -0.25), up, 1)).toBeCloseTo(-0.25, 12);
  expect(body.over(over(0, 1.5), up, 1)).toBe(Infinity);
  expect(body.liftOver(over(0, 0.02), up, 1, 0.05)).toBeCloseTo(0.03, 12);
  expect(body.liftOver(over(0, 0.25), up, 1, 0.05)).toBe(0);
  expect(body.liftOver(over(0, 1.5), up, 1, 0.05)).toBe(0);
  // tilted stance beside bark: inside ground delegates to over(), outside clear returns 0, outside close returns exact lift
  const sideUp = new THREE.Vector3(1, 0, 0);
  expect(body.liftOver(over(AT + SIDE - 0.1, 50), sideUp, 1, 0.05)).toBeCloseTo(0.15, 6);
  expect(body.liftOver(over(AT + SIDE + 0.02, 50), sideUp, 1, 0.05)).toBeCloseTo(0.03, 6);
  expect(body.liftOver(over(AT + SIDE + 0.5, 50), sideUp, 1, 0.05)).toBe(0);
});
