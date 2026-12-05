/**
 * Game start pose, chunk/tree preload, tree streaming and wrap shifting (src/game.ts): starting at
 * a non-origin heading fills chunks round the body's middle (start - 4 along heading), sets camera
 * azimuth to START.az + heading, preloads trees in range, streams new trees on tick, and shifts
 * trees on world wrap.
 */
import { describe, expect, test } from "vitest";
import { START } from "../../src/camera.js";
import { CHUNK } from "../../src/chunks.js";
import { ORIGIN_START, type StartPose } from "../../src/start.js";
import { WORLD_SIZE } from "../../src/terrain.js";
import { makeGame, releaseGame } from "./page.js";

describe("game start pose and tree streaming", () => {
  test("simulates without baking GPU textures and reuses the environment after its first rendered frame", () => {
    const g = makeGame();
    g.tick(1 / 60);
    expect(g.scene.environment).toBeNull();
    expect(g.renderer.info.memory.textures).toBe(0);
    g.render(1 / 60);
    const environment = g.scene.environment;
    expect(environment).not.toBeNull();
    expect(g.renderer.info.memory.textures).toBeGreaterThan(0);
    g.render(1 / 60);
    expect(g.scene.environment).toBe(environment);
  });

  test("preloads trees at origin and centres chunks and camera azimuth on an oblique start pose", () => {
    const atOrigin = makeGame(undefined, ORIGIN_START);
    // start tree at (0, 165) lies inside LOAD_MARGIN, so constructor fills its meshes before any tick
    expect(atOrigin.world.trees.stats.built).toBeGreaterThan(0);
    expect(atOrigin.world.trees.stats.parts).toBeGreaterThan(0);
    // carrying a whole world triggers wrapRound on the next tick and shifts world.trees
    atOrigin.carry(WORLD_SIZE, 0);
    atOrigin.world.chunks.shift(WORLD_SIZE, 0);
    atOrigin.world.trees.shift(WORLD_SIZE, 0);
    const shiftsBefore = atOrigin.world.trees.stats.shifts;
    atOrigin.tick(1 / 60);
    expect(atOrigin.wraps).toBe(1);
    expect(atOrigin.world.trees.stats.shifts).toBe(shiftsBefore + 1);
    releaseGame(atOrigin);

    // open-floor start right across the x = 250 (ci = 10) and z = -250 (cj = -10) chunk edges so
    // mid = start - (sin h, cos h) * 4 lands in chunk (9, -11), whereas + or /4 shifts ci or cj
    const start: StartPose = { x: 250.5, z: -249.5, heading: 0.7 };
    const midX = start.x - Math.sin(start.heading) * 4;
    const midZ = start.z - Math.cos(start.heading) * 4;
    const ci = Math.floor(midX / CHUNK), cj = Math.floor(midZ / CHUNK);
    expect([ci, cj]).toStrictEqual([9, -11]);

    const g = makeGame(undefined, start);
    expect(g.cam.az).toBeCloseTo(START.az + start.heading, 12);
    // VIEW = 2 => chunks [ci-2..ci+2] x [cj-2..cj+2] exist; (7, -13) exists only when centred on (9, -11)
    expect(g.world.chunks.chunks.has(`${ci - 2},${cj - 2}`)).toBe(true);
    expect(g.world.chunks.chunks.has(`${ci + 3},${cj}`)).toBe(false);
    expect(g.world.chunks.chunks.has(`${ci},${cj + 3}`)).toBe(false);
    // open floor is > 330 units from every tree (beyond LOAD_MARGIN): no tree built at start
    expect(g.world.trees.stats.built).toBe(0);
    expect(g.world.trees.stats.parts).toBe(0);

    // carry the centipede to the origin (inside LOAD_MARGIN of the start tree): tick queues & builds a part
    g.carry(-start.x, -start.z);
    g.tick(1 / 60);
    expect(g.world.trees.stats.built).toBeGreaterThan(0);
    expect(g.world.trees.stats.parts).toBeGreaterThan(0);
    releaseGame(g);
  });
});
