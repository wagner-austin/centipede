/**
 * Body.under, what a leg must not pass through (src/body.ts, read by leg-pose.ts for every article of
 * every leg): the soil, and the trees' wood above it, as well as a nearby boulder's top. The trunk is a
 * real box solid (tests/tree-fixtures.ts) stood at the game's scale in a real Ground, 200 units off the
 * body, so its sides stand 28 units from its axis and it rises 112 units over its foot.
 */
import * as THREE from "three";
import { expect, test } from "vitest";
import { Body } from "../src/body.js";
import { Ground } from "../src/ground.js";
import { ORIGIN_START } from "../src/start.js";
import { terrainHeight } from "../src/terrain.js";
import { TreeLayout } from "../src/tree-layout.js";
import { METRE, standTree } from "../src/tree-shape.js";
import { box } from "./tree-fixtures.js";

const SCALE = 4.2, SIDE = 0.05 * SCALE * METRE, AT = 200;

test("is under a point in a trunk's wood high over the soil, and not under one just outside its side", () => {
  // the box's foot on the soil at (AT, 0)
  const ground = new Ground(new TreeLayout([{ i: 0, j: 0, x: AT, y: terrainHeight(AT, 0), z: 0, shape: standTree(box(), SCALE, 0) }]));
  const body = new Body(ground, [], ORIGIN_START);
  const over = (x: number, up: number): THREE.Vector3 => new THREE.Vector3(x, terrainHeight(x, 0) + up, 0);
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
