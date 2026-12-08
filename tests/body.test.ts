/**
 * Body.under, what a leg must not pass through (src/body.ts, read by leg-pose.ts for every article of
 * every leg): the soil, and the trees' wood above it, as well as a nearby boulder's top. The trunk is a
 * real box solid (tests/tree-fixtures.ts) stood at the game's scale in a real Ground, 200 units off the
 * body, so its sides stand 28 units from its axis and it rises 112 units over its foot. Beside under
 * stand the bounds a whole leg is judged by (board task 106f2db8): woodAbout, whether wood may come
 * near a ball; floorAbout, a height the floor stands under all about one; and underBy, under worked
 * only as far as those two leave it open.
 */
import * as THREE from "three";
import { expect, test } from "vitest";
import { Body } from "../src/body.js";
import { Ground } from "../src/ground.js";
import { ORIGIN_START } from "../src/start.js";
import { terrainHeight } from "../src/terrain.js";
import { TreeLayout } from "../src/tree-layout.js";
import { METRE, WOOD_REACH, standTree } from "../src/tree-shape.js";
import { seededRandom } from "../src/world/random.js";
import { ROCK, scatter } from "./leg-fixtures.js";
import { SOIL_SLOPE } from "./terrain-hand.js";
import { box, openTrees } from "./tree-fixtures.js";

const SCALE = 4.2, SIDE = 0.05 * SCALE * METRE, AT = 200;
const over = (x: number, up: number): THREE.Vector3 => new THREE.Vector3(x, terrainHeight(x, 0) + up, 0);
const boxAt = (): Ground => new Ground(new TreeLayout([{ i: 0, j: 0, x: AT, y: terrainHeight(AT, 0), z: 0, shape: standTree(box(), SCALE, 0) }]));

test("wood may be about a ball its bark reaches into, not one clear of it, and always one wider than the trees answer for", () => {
  const body = new Body(boxAt(), [], ORIGIN_START);
  // balls of radius 2 five over the soil: 1 off the box's side its wood is 1 away; 20 off it and 200
  // off it the nearest wood is 20 and 172 away
  expect([AT + SIDE + 1, AT + SIDE + 20, 0].map(x => body.woodAbout(over(x, 5), 2))).toStrictEqual([true, false, false]);
  // the trees answer for no ball wider than their reach, 0.12 of a scan unit, 67.2 units at this scale:
  // one of 66 round the far point is clear of the wood 172 away, one of 68 is not vouched for, and one
  // of 300 holds the box
  expect(WOOD_REACH * SCALE * METRE).toBeCloseTo(67.2, 9);
  expect([66, 68, 300].map(about => body.woodAbout(over(0, 5), about))).toStrictEqual([false, true, true]);
  // with no tree standing there is no wood, however wide the ball
  expect(new Body(new Ground(openTrees()), [], ORIGIN_START).woodAbout(over(0, 5), 1e9)).toBe(false);
});

test("under by a ball's bounds works only what they leave open, and is under where they leave it all", () => {
  const body = new Body(boxAt(), [ROCK], ORIGIN_START);
  // in the box's wood 50 over the soil; under the soil beside the box and far from it; over the bare
  // soil; under the boulder's top and over it
  const points = [over(AT + SIDE - 5, 50), over(AT + SIDE + 1, -0.5), over(0, -0.5), over(0, 0.5), over(2, 1), over(2, 3.5)];
  const under = [true, true, true, false, true, false];
  expect(points.map(p => body.under(p))).toStrictEqual(under);
  // nothing known, a floor no point is over (or one that is not a number) and wood that may be about:
  // the whole question
  expect(points.map(p => body.underBy(p, Infinity, true))).toStrictEqual(under);
  expect(points.map(p => body.underBy(p, Number.NaN, true))).toStrictEqual(under);
  // no wood about: the soil and the boulder alone, so the point in the wood is not found
  expect(points.map(p => body.underBy(p, Infinity, false))).toStrictEqual([false, true, true, false, true, false]);
  // every point at or over the floor given: the wood alone, and with no wood about nothing at all
  expect(points.map(p => body.underBy(p, -Infinity, true))).toStrictEqual([true, false, false, false, false, false]);
  expect(points.map(p => body.underBy(p, -Infinity, false))).toStrictEqual([false, false, false, false, false, false]);
  // a point exactly at the floor given is over it; one the least under it is asked about the soil
  const sunk = over(0, -0.5);
  expect([body.underBy(sunk, sunk.y, false), body.underBy(sunk, sunk.y + 2 ** -40, false)]).toStrictEqual([false, true]);
});

test("the floor about a ball is the soil at its middle risen by its steepest slope, or a boulder's top it reaches, and under's whisker", () => {
  const body = new Body(new Ground(openTrees()), [ROCK], ORIGIN_START);
  // 8 from the boulder, bare soil: the soil there, 0.1423 of the radius 0.5 and the whisker 0.006
  expect(body.floorAbout(over(10, 1), 0.5)).toBeCloseTo(terrainHeight(10, 0) + SOIL_SLOPE * 0.5 + 0.006, 8);
  // 0.5 off the boulder's footprint (its middle at 2, 1.5 wide): a ball of 1 reaches it and stands
  // under its top, 3 over its base, and one of 0.4 does not
  expect(body.floorAbout(over(4, 1), 1)).toBeCloseTo(terrainHeight(2, 0) + 3 + 0.006, 8);
  expect(body.floorAbout(over(4, 1), 0.4)).toBeCloseTo(terrainHeight(4, 0) + SOIL_SLOPE * 0.4 + 0.006, 8);
  // a radius that is not a number gives a floor that is not one, which no point is over
  expect(body.floorAbout(over(4, 1), Number.NaN)).toBeNaN();
});

test("no point of a ball at its floor is under soil, stone or boulder, over generated balls about forty stones and a boulder", () => {
  const ground = new Ground(openTrees()), rng = seededRandom(41);
  // plateaus 0.15 high and 0.4 wide scattered on the soil 3 about the body's start, the boulder among them
  scatter(ground.stones, rng);
  const body = new Body(ground, [ROCK], ORIGIN_START);
  let raised = 0;
  for (let n = 0; n < 3000; n++) {
    const p = new THREE.Vector3(7 * rng() - 3, 0, 6 * rng() - 3), about = 0.05 + 1.5 * rng(), floor = body.floorAbout(p, about);
    const far = about * Math.sqrt(rng()), round = 2 * Math.PI * rng();
    // a point of the ball at the floor's height is asked the whole of the floor, and is not under it
    expect(body.underBy(new THREE.Vector3(p.x + far * Math.cos(round), floor, p.z + far * Math.sin(round)), Infinity, false)).toBe(false);
    if (floor > terrainHeight(p.x, p.z) + SOIL_SLOPE * about + 0.01) raised++;
  }
  // not vacuous: a stone or the boulder raised the floor over the bare soil's often
  expect(raised).toBeGreaterThan(1000);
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

test("Body.wrap casts horizontally inward onto bark and returns null for inside origins, zero spans, or open air", () => {
  const body = new Body(boxAt(), [], ORIGIN_START);
  const up = new THREE.Vector3(0, 1, 0), out = new THREE.Vector3();
  const spine = over(AT + SIDE - 2, 50);
  // Outside the +x face looking inward toward spine: hits x = AT + SIDE.
  const hit = body.wrap(over(AT + SIDE + 1, 50), spine, up, 0.5, out);
  expect(hit).not.toBeNull();
  expect(out.x).toBeCloseTo(AT + SIDE, 4);
  // Origin inside solid wood returns null safely.
  expect(body.wrap(over(AT + SIDE - 1, 50), spine, up, 0.5, out)).toBeNull();
  // Zero horizontal span (from === spine) returns null.
  expect(body.wrap(over(0, 50), over(0, 50), up, 0.5, out)).toBeNull();
  // Open air far from any trunk returns null.
  expect(body.wrap(over(5, 50), over(0, 50), up, 0.5, out)).toBeNull();
});

test("Body.keepOut clamps beside bark even on level floor, skips bare floor, and guards inside segment origins", () => {
  const body = new Body(boxAt(), [], ORIGIN_START);
  const floorUp = new THREE.Vector3(0, 1, 0);
  // Bare floor far from wood: keepOut leaves p untouched.
  const openP = over(2, 0.5);
  body.keepOut(openP, floorUp, over(0, 0.5), 0.01);
  expect(openP.x).toBe(2);
  // Level floor right beside trunk: mayHoldWood is true, so keepOut stops p before entering bark.
  const nearBark = over(AT + SIDE - 0.5, 5);
  body.keepOut(nearBark, floorUp, over(AT + SIDE + 1, 5), 0.05);
  expect(nearBark.x).toBeGreaterThanOrEqual(AT + SIDE + 0.04);
  // Segment centre inside solid bark: returns safely without throwing SURFACE_CAST_INSIDE.
  const target = over(AT + SIDE + 2, 50);
  body.keepOut(target, new THREE.Vector3(1, 0, 0), over(AT + SIDE - 1, 50), 0.05);
  expect(target.x).toBeCloseTo(AT + SIDE + 2, 9);
});
