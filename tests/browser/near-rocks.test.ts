/**
 * The near-rock list is all the push-offs read (board task a77014ca): Body.offRocks and
 * Body.offRocksWithin loop over Body.nearRocks, the obstacles within 4.5 of the body's middle, not over
 * the world's every obstacle. That is safe only if no point the gait pushes ever lies in the footprint
 * of an obstacle outside that list, which this case checks against the world's whole obstacle list on
 * every push a real game makes, before the push and after it: walking under the autopilot, steered
 * hard round at a dash (the longest stride and the sharpest turns), and carried a whole world past an
 * edge so the world wraps round under it. The push-offs keep a foot this far outside a footprint, as
 * body.ts states it.
 */
import * as THREE from "three";
import { expect, test } from "vitest";
import type { Game } from "../../src/game.js";
import type { Obstacle } from "../../src/rocks.js";
import type { Point3 } from "../../src/trail.js";
import { WORLD_SIZE } from "../../src/terrain.js";
import { BERTH } from "./boulders.js";
import { makeGame } from "./page.js";

const DT = 1 / 60;
const run = (g: Game, seconds: number): void => { for (let k = 0; k < Math.round(seconds / DT); k++) g.tick(DT); };

test("no point the gait pushes off the rocks lies in an obstacle the near-rock list leaves out, walking, dashing round and wrapping", () => {
  const g = makeGame(), body = g.bug.body;
  const offRocks = body.offRocks.bind(body), offRocksWithin = body.offRocksWithin.bind(body);
  let pushes = 0;
  const missed: { x: number; z: number; rock: Obstacle }[] = [];
  const check = (p: THREE.Vector3): void => {
    for (const r of body.rocks) {
      if (Math.hypot(p.x - r.x, p.z - r.z) < r.r + BERTH && !body.nearRocks.includes(r)) missed.push({ x: p.x, z: p.z, rock: r });
    }
  };
  body.offRocks = (p: THREE.Vector3, from: Point3): void => { pushes++; check(p); offRocks(p, from); check(p); };
  body.offRocksWithin = (p: THREE.Vector3, hip: THREE.Vector3, reach: number): void => {
    pushes++; check(p); offRocksWithin(p, hip, reach); check(p);
  };
  g.idle = 10;
  run(g, 6);
  // steered hard round to the right at a dash
  g.stick.updatePosition(1, -0.3);
  g.press.dash = true;
  run(g, 5);
  g.press.dash = false;
  g.stick.updatePosition(0, 0);
  // carried a whole world past the near x edge, as tests/browser/wrap.test.ts carries a game
  g.carry(-WORLD_SIZE, 0);
  g.world.chunks.shift(-WORLD_SIZE, 0);
  g.idle = 10;
  run(g, 3);
  expect(missed).toStrictEqual([]);
  // the walk pushed this many points, every one checked against the whole list
  expect(pushes).toBeGreaterThan(50_000);
}, 600_000);
