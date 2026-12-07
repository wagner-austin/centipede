/**
 * The world wraps: walk off one edge and you come in at the other, and since every chunk is the twin
 * of the one a whole world away, nothing anyone could see changes. Checked against a twin game that
 * never wrapped: one game is carried a whole world past an edge, everything in it (centipede,
 * butterflies, camera, chunks) together, and from its next tick on it must play exactly as its twin.
 */
import * as THREE from "three";
import { describe, expect, test } from "vitest";
import { ANTENNA_ARTICLES, PLATES, ULTIMATE_ARTICLES, WALKING } from "../../src/dimensions.js";
import type { Game } from "../../src/game.js";
import { SurfaceKind } from "../../src/surface.js";
import { WORLD_HALF, WORLD_SIZE } from "../../src/terrain.js";
import { held } from "../../src/util.js";
import { makeGame, sceneObject } from "./page.js";

const DT = 1 / 60;
const run = (g: Game, seconds: number): void => { for (let k = 0; k < Math.round(seconds / DT); k++) g.tick(DT); };

/** Everything that moves in a game, as numbers: the head, every segment, every butterfly, the camera's target. */
function snapshot(g: Game): number[] {
  const tr = g.bug.trail;
  return [
    tr.head.x, tr.head.z, tr.heading,
    ...g.bug.segPoses.flatMap(p => [p.x, p.y, p.z, p.fwd.x, p.fwd.y, p.fwd.z, p.up.x, p.up.y, p.up.z]),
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

  test("a centipede climbing a trunk, carried a whole world, keeps every foot's contact as its twin's: tree, triangle, kind and way out", () => {
    // board task 389b1076, Codex's review of 03:00: a planted foot keeps what it stands on through the
    // wrap. Driven straight ahead from the start the head is on the trunk there by its 220th frame, so
    // by the 400th the front legs stand on its bark
    const twin = makeGame(), g = makeGame();
    for (const game of [twin, g]) game.stick.updatePosition(0, -1);
    for (let k = 0; k < 400; k++) { twin.tick(DT); g.tick(DT); }
    const onBark = twin.bug.gait.legs.filter(l => l.step.kind === "planted" && l.contact.kind === SurfaceKind.Bark);
    expect(onBark.length).toBeGreaterThanOrEqual(4);
    g.carry(-WORLD_SIZE, 0);
    g.world.chunks.shift(-WORLD_SIZE, 0);
    const plantedContacts = g.bug.gait.legs.map(l => ({ ...l.contact }));
    twin.tick(DT); g.tick(DT);
    expect(g.wraps).toBe(1);
    // a foot planted through the wrap's tick keeps its contact, the same tree object a world away
    g.bug.gait.legs.forEach((l, n) => {
      if (l.step.kind === "planted" && held(plantedContacts[n], n, plantedContacts.length).kind === SurfaceKind.Bark) expect(l.contact).toStrictEqual(held(plantedContacts[n], n, plantedContacts.length));
    });
    run(twin, 2); run(g, 2);
    const contacts = (game: Game): (string | number)[][] => game.bug.gait.legs.map(l => {
      const c = l.contact;
      return [c.kind, c.tri, c.tree === null ? "" : `${String(c.tree.i)},${String(c.tree.j)}`, c.stone === null ? 0 : 1];
    });
    expect(contacts(g)).toStrictEqual(contacts(twin));
    expectSame(twin.bug.gait.legs.flatMap(l => [l.contact.nx, l.contact.ny, l.contact.nz]), g.bug.gait.legs.flatMap(l => [l.contact.nx, l.contact.ny, l.contact.nz]));
    expectSame(snapshot(twin), snapshot(g));
  });

  test("on the wrapping tick itself, every centipede mesh is drawn at the wrapped pose and stats count the frame once", () => {
    const twin = makeGame(), g = makeGame();
    g.idle = twin.idle = 10;
    run(twin, 0.5); run(g, 0.5);

    const framesBefore = g.bug.stats.frames;
    const legFramesBefore = g.bug.stats.legFrames;
    g.carry(-WORLD_SIZE, 0);
    g.world.chunks.shift(-WORLD_SIZE, 0);
    twin.tick(DT);
    g.tick(DT);

    expect(g.wraps).toBe(1);
    expect(g.bug.stats.frames).toBe(framesBefore + 1);
    expect(g.bug.stats.legFrames).toBe(legFramesBefore + WALKING * 2);

    const matA = new THREE.Matrix4(), matB = new THREE.Matrix4();
    const posA = new THREE.Vector3(), posB = new THREE.Vector3();
    for (const [name, count] of [["tergites", PLATES], ["antennae", 2 * ANTENNA_ARTICLES], ["ultimate", 2 * ULTIMATE_ARTICLES]] as const) {
      const meshG = sceneObject(g, name, THREE.InstancedMesh);
      const meshT = sceneObject(twin, name, THREE.InstancedMesh);
      for (let i = 0; i < count; i++) {
        meshG.getMatrixAt(i, matA);
        meshT.getMatrixAt(i, matB);
        posA.setFromMatrixPosition(matA);
        posB.setFromMatrixPosition(matB);
        expect(Math.hypot(posA.x - g.cam.target.x, posA.z - g.cam.target.z)).toBeLessThan(25);
        expect(posA.distanceTo(posB)).toBeLessThan(1e-5);
      }
    }
    const heads = g.scene.children.filter((c): c is THREE.Group => c instanceof THREE.Group && !c.matrixAutoUpdate);
    expect(heads.length).toBe(1);
    const headPos = posA.setFromMatrixPosition(held(heads[0], 0, heads.length).matrix);
    expect(Math.hypot(headPos.x - g.cam.target.x, headPos.z - g.cam.target.z)).toBeLessThan(25);
    expect(Math.hypot(headPos.x - g.bug.headPose.x, headPos.z - g.bug.headPose.z)).toBeLessThan(1e-5);
  });
});
