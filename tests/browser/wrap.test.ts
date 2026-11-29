/**
 * The world wraps: walk off one edge and you come in at the other, and since every chunk is the twin
 * of the one a whole world away, nothing anyone could see changes. Checked against a twin game that
 * never wrapped: one game is carried a whole world past an edge, everything in it (centipede,
 * butterflies, camera, chunks) together, and from its next tick on it must play exactly as its twin.
 */
import { describe, expect, test } from "vitest";
import { wrapOffset, type Game } from "../../src/game.js";
import { WORLD_HALF, WORLD_SIZE } from "../../src/terrain.js";
import { held } from "../../src/util.js";
import { makeGame } from "./page.js";

const DT = 1 / 60;
const run = (g: Game, seconds: number): void => { for (let k = 0; k < Math.round(seconds / DT); k++) g.tick(DT); };

/** Everything that moves in a game, as numbers: the head, every segment, every butterfly, the camera's target. */
function snapshot(g: Game): number[] {
  const tr = g.bug.trail;
  return [
    tr.head.x, tr.head.z, tr.heading,
    ...g.bug.segPoses.flatMap(p => [p.x, p.y, p.z, p.yaw]),
    ...g.bug.gait.legs.flatMap(l => [l.foot.x, l.foot.y, l.foot.z]),
    ...g.flock.all.flatMap(b => [b.pos.x, b.pos.y, b.pos.z]),
    g.cam.target.x, g.cam.target.z,
  ];
}

function expectSame(a: number[], b: number[]): void {
  expect(b.length).toBe(a.length);
  const worst = Math.max(...a.map((v, k) => Math.abs(v - held(b[k], k, b.length))));
  expect(worst).toBeLessThan(1e-6);
}

describe("wrapOffset", () => {
  test("moves a coordinate a whole world back from the far edge, forward from the near one, else not at all", () => {
    expect(wrapOffset(WORLD_HALF)).toBe(-WORLD_SIZE);
    expect(wrapOffset(WORLD_HALF + 3)).toBe(-WORLD_SIZE);
    expect(wrapOffset(WORLD_HALF - 1e-9)).toBe(0);
    expect(wrapOffset(-WORLD_HALF)).toBe(0);
    expect(wrapOffset(-WORLD_HALF - 1e-9)).toBe(WORLD_SIZE);
    expect(wrapOffset(0)).toBe(0);
  });
});

describe("the world wrapping round", () => {
  test.each([
    ["past the near x edge", -WORLD_SIZE, 0],
    ["past the far corner", WORLD_SIZE, WORLD_SIZE],
  ])("a game carried a whole world %s wraps back on its next tick and plays on as its twin", (_, dx, dz) => {
    const twin = makeGame(), g = makeGame();
    g.idle = twin.idle = 10;
    run(twin, 2); run(g, 2);
    expectSame(snapshot(twin), snapshot(g));

    g.carry(dx, dz);
    g.world.chunks.shift(dx, dz);
    expect(Math.abs(g.bug.trail.head.x) >= WORLD_HALF || Math.abs(g.bug.trail.head.z) >= WORLD_HALF).toBe(true);
    twin.tick(DT); g.tick(DT);
    expect(g.wraps).toBe(1);
    expect(twin.wraps).toBe(0);
    expectSame(snapshot(twin), snapshot(g));

    run(twin, 6); run(g, 6);
    expectSame(snapshot(twin), snapshot(g));
    expect(g.wraps).toBe(1);
    const s = g.bug.stats;
    expect([s.nonFinite, s.legInSurface, s.bellyClip]).toStrictEqual([0, 0, 0]);
    expect(g.world.chunks.stats.shifts).toBe(2);
  });
});
