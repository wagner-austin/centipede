/**
 * Body.drop's foothold for a spot in the solid (src/body.ts; board task 389b1076 A2): off the floor,
 * a spot itself in the wood, as the spot of a leg beside bark that stands out over what the body
 * stands on, is reached for along the line from the segment's centre to just inside the exposed
 * surface nearest it, so the foot goes out to that bark and not in under its own hip, an inside
 * corner included; a spot deeper in than the leg's reach has no foothold; and on the floor, where the
 * stance is straight up, the line runs to a reach under the spot as before. Against a real Surface
 * over the mushroom fixture (tests/tree-fixtures.ts) stood at SCALE, 560 units a scan metre: its
 * post's sides stand 28 from its axis up to 84, and its cap spans 56 either side from 84 to 112, so
 * the cap's underside at y 84 overhangs the post's -z face from z -28 out to -56; and over the ell,
 * whose inside corner is described in its case. The answers are worked by hand from those faces.
 *
 * Body.over, the height a swing lifts a raised foot by (Gait.swing, Gait.stepClearance), is read on
 * the point's own line along its stance, never off the foothold drop sets off that line (Codex's
 * message 6351 on board task 389b1076: a spot 0.3 in the cap read as on its underside, +3.55e-15).
 * A spot in the soil beside a stone and the post, its stance into the soil, is held to the ground's
 * own soil, not the stones' smoothed body field Surface.nearest reads, by over and by drop alike.
 */
import * as THREE from "three";
import { describe, expect, test } from "vitest";
import { Body, NEAR_ENTRY } from "../src/body.js";
import { Ground } from "../src/ground.js";
import { stoneShape } from "../src/stones.js";
import { Surface, SurfaceKind, newSurfaceHit } from "../src/surface.js";
import { terrainHeight } from "../src/terrain.js";
import { TreeLayout } from "../src/tree-layout.js";
import { standTree } from "../src/tree-shape.js";
import { R, plateau } from "./cast-fixtures.js";
import { MESH, SCALE, ell, mushroom, tree } from "./tree-fixtures.js";

/** A body far off the mushroom at the origin, so its own trail stays clear of it. */
function rig(): { body: Body; ground: Ground } {
  const ground = new Ground(new TreeLayout([tree(standTree(mushroom(), SCALE, 0))]));
  return { body: new Body(ground, [], { x: 300, z: 0, heading: 0 }), ground };
}

/** The stance of a leg on the post's -z face, the way out of it. */
const FACE_UP = new THREE.Vector3(0, 0, -1);
/** A segment centre 0.35 out from the post's -z face, just under the cap. */
const CENTRE = { x: 0, y: 83.5, z: -28.35 };

test("off the floor, a spot just inside the cap's underside is reached for along the line to that underside, not to a reach under the spot", () => {
  const { body, ground } = rig(), p = new THREE.Vector3(0, 84.3, -29), out = new THREE.Vector3();
  // the drop's start, a reach out along the stance, is in the cap too: the case the rule is for
  expect([ground.inside(p, 0), ground.inside(p.clone().addScaledVector(FACE_UP, 1), 0)]).toStrictEqual([true, true]);
  const hit = body.drop(p, FACE_UP, CENTRE, 1, out);
  if (hit === null) throw new Error("TEST_NO_FOOTHOLD");
  // the underside nearest the spot is (0, 84, -29), 0.3 under it, so the line runs from the centre
  // (0, 83.5, -28.35) to NEAR_ENTRY inside it, (0, 84.05, -29), along (0, 0.55, -0.65), and enters
  // the underside y 84 at t 0.5 / 0.55, where z is -28.35 - 0.65 t; the post's face z -28 it never
  // reaches. The underside is the float32 of 0.15 m, within MESH of 84, which moves t by MESH / 0.55
  // and z by 0.65 of that
  const t = 0.5 / (0.5 + NEAR_ENTRY);
  expect(Math.abs(out.z - (-28.35 - 0.65 * t))).toBeLessThan(0.65 * MESH / 0.55);
  expect(Math.abs(hit.t - t)).toBeLessThan(MESH / 0.55);
  expect(out.x).toBeCloseTo(0, 6);
  expect(Math.abs(out.y - 84)).toBeLessThan(MESH);
  expect([hit.nx, hit.ny, hit.nz].map(v => Math.round(v * 1e6) / 1e6 + 0)).toStrictEqual([0, -1, 0]);
  expect(hit.kind).toBe(SurfaceKind.Bark);
  // the line from the centre to a reach under the spot, (0, 84.3, -28), meets the underside at
  // 0.5 / 0.8 of the way, z -28.35 + 0.625 x 0.35: back under the hip, which the rule moves off
  expect(Math.abs(out.z - (-28.35 + 0.625 * 0.35))).toBeGreaterThan(0.75);
});

test("off the floor, a spot deeper in the cap than the leg's reach has no foothold, and is left where it was", () => {
  const { body } = rig(), p = new THREE.Vector3(0, 86, -40), out = new THREE.Vector3(7, 7, 7);
  // 2 over the underside, 16 in from the cap's side and 26 under its top: 2 from the nearest bark
  expect(body.drop(p, FACE_UP, CENTRE, 1, out)).toBeNull();
  expect(out.toArray()).toStrictEqual([7, 7, 7]);
  // within reach, the line from the centre to (0, 84.05, -40), along (0, 0.55, -11.65), enters the
  // underside at t 0.5 / 0.55, within MESH / 0.55 of it for the float32 underside
  expect(body.drop(p, FACE_UP, CENTRE, 2.5, out)).not.toBeNull();
  expect(Math.abs(out.y - 84)).toBeLessThan(MESH);
  expect(Math.abs(out.z - (-28.35 - 11.65 * (0.5 / (0.5 + NEAR_ENTRY))))).toBeLessThan(11.65 * MESH / 0.55);
});

test("off the floor, a spot just inside an inside corner is set on the corner's faces within reach of the corner, entered from the segment's side", () => {
  // the ell: the box's +x face x 28 and its arm's +z face z -11.2 meet in an inside corner running
  // straight up at (28, -11.2); the segment stands 0.4 out from both faces, 50 up, on the box's face
  const ground = new Ground(new TreeLayout([tree(standTree(ell(), SCALE, 0))]));
  const body = new Body(ground, [], { x: 300, z: 0, heading: 0 }), out = new THREE.Vector3();
  const up = new THREE.Vector3(1, 0, 0), centre = { x: 28.4, y: 50, z: -10.8 };
  // the spot 0.01 inside both faces' planes, in the box, and its drop's start a reach out in the arm
  const p = new THREE.Vector3(27.99, 50, -11.21);
  expect([ground.inside(p, 0), ground.inside(p.clone().addScaledVector(up, 1), 0), ground.inside(new THREE.Vector3(centre.x, centre.y, centre.z), 0)]).toStrictEqual([true, true, false]);
  const hit = body.drop(p, up, centre, 1, out);
  if (hit === null) throw new Error("TEST_NO_FOOTHOLD");
  // the nearest exposed surface is the corner's edge, 0.014 off, so the line ends within NEAR_ENTRY
  // of it, at (ex, ez) from the corner, and runs from (0.4, 0.4): it leaves the open quarter where x
  // or z first reaches 0, at most 0.4 (0.1 / 0.35) = 0.115 from the corner; the line to a reach
  // under the spot, to (26.99, -11.21), meets the box's face 0.284 from it instead
  expect(hit.kind).toBe(SurfaceKind.Bark);
  expect(out.y).toBeCloseTo(50, 6);
  expect(Math.hypot(out.x - 28, out.z + 11.2)).toBeLessThan(0.4 * 0.1 / 0.35);
  // on an exposed face: neither in the box's open side nor in the arm's
  expect(Math.min(out.x - 28, out.z + 11.2)).toBeGreaterThan(-MESH);
});

test("on the floor, a spot in a trunk keeps the line from the segment's centre to a reach under it", () => {
  const { body, ground } = rig(), up = new THREE.Vector3(0, 1, 0), out = new THREE.Vector3();
  // a spot 0.3 inside the post's -z face, 3 over its foot, the segment 0.5 out from that face
  const p = new THREE.Vector3(0, 3, -27.7), centre = { x: 0, y: 3, z: -28.5 };
  expect([ground.inside(p, 0), ground.inside(p.clone().addScaledVector(up, 1), 0)]).toStrictEqual([true, true]);
  const hit = body.drop(p, up, centre, 1, out);
  if (hit === null) throw new Error("TEST_NO_FOOTHOLD");
  // the line from (0, 3, -28.5) to (0, 2, -27.7) meets the face z -28 at 0.5 / 0.8 of the way down it
  expect(out.z).toBeCloseTo(-28, 5);
  expect(out.y).toBeCloseTo(3 - 0.625, 5);
  expect([hit.nx, hit.ny, hit.nz].map(v => Math.round(v * 1e6) / 1e6 + 0)).toStrictEqual([0, 0, -1]);
});

describe("Body.over", () => {
  const DOWN = new THREE.Vector3(0, -1, 0), UP = new THREE.Vector3(0, 1, 0);

  test("a spot 0.3 in the cap, its stance along the post's face and its line out along it buried, is 0.3 under the underside, moved along that stance or not", () => {
    const { body, ground } = rig(), p = new THREE.Vector3(0, 84.3, -29), out = new THREE.Vector3();
    expect([ground.inside(p, 0), ground.inside(p.clone().addScaledVector(FACE_UP, 1), 0)]).toStrictEqual([true, true]);
    // drop's foothold for it lies on the underside off p's line, and p stands over it along the stance
    if (body.drop(p, FACE_UP, CENTRE, 1, out) === null) throw new Error("TEST_NO_FOOTHOLD");
    expect(p.dot(FACE_UP) - out.dot(FACE_UP)).toBeGreaterThan(0);
    // the underside at y 84, the float32 of 0.15 m, is the exposed surface nearest it: 1.04 to the
    // post's face under the cap, 27 to the cap's side; 0.05 on along the stance it is still 0.3
    expect(Math.abs(body.over(p, FACE_UP, 1) + 0.3)).toBeLessThan(MESH);
    expect(Math.abs(body.over(p.clone().addScaledVector(FACE_UP, 0.05), FACE_UP, 1) + 0.3)).toBeLessThan(MESH);
  });

  test("under the cap with the stance turned over, a spot 0.5 under the underside stands 0.5 out, and one 0.2 into it is 0.2 in", () => {
    const { body, ground } = rig();
    // 12 out past the post's -z face, under the cap that overhangs it to z -56
    const below = new THREE.Vector3(0, 83.5, -40), into = new THREE.Vector3(0, 84.2, -40);
    expect([ground.inside(below, 0), ground.inside(into, 0), ground.inside(into.clone().addScaledVector(DOWN, 1), 0)]).toStrictEqual([false, true, false]);
    expect(Math.abs(body.over(below, DOWN, 1) - 0.5)).toBeLessThan(MESH);
    // the line down the stance from 1 under the cap enters it at 0.8
    expect(Math.abs(body.over(into, DOWN, 1) + 0.2)).toBeLessThan(MESH);
    // the same spot under the cap, its stance up: the soil 83 under it is past the reach
    expect(body.over(below, UP, 1)).toBe(Infinity);
  });

  test("on the open floor, a spot 0.1 over the soil stands 0.1 out and one 0.1 under it is 0.1 in", () => {
    const { body } = rig(), soil = terrainHeight(300, 0);
    // the soil met within CAST_TOLERANCE, 1e-9
    expect(body.over(new THREE.Vector3(300, soil + 0.1, 0), UP, 1)).toBeCloseTo(0.1, 8);
    expect(body.over(new THREE.Vector3(300, soil - 0.1, 0), UP, 1)).toBeCloseTo(-0.1, 8);
  });
});

describe("a spot in the soil beside a stone and the post, the stance out of the post's +x face", () => {
  // the plateau (tests/cast-fixtures.ts) stands from x 28.3 to 28.7 beside the post's +x face at x 28,
  // and the stones' smoothed body field, never under their tops, stands 0.17 over the soil at x 28.1.
  // A spot 0.01 under that soil, 0.1 out from the post: the stance +x, a leg on the post's face, and
  // the soil a reach out along it, at x 29.1, still over the spot's height
  const ground = (): Ground => {
    const g = new Ground(new TreeLayout([tree(standTree(mushroom(), SCALE, 0))]));
    g.stones.add(stoneShape(plateau, R), 28.5, terrainHeight(28.5, 0), 0);
    return g;
  };
  const SIDEWAYS = new THREE.Vector3(1, 0, 0), spot = (): THREE.Vector3 => new THREE.Vector3(28.1, terrainHeight(28.1, 0) - 0.01, 0);

  test("is as deep as it lies under the soil over it, 0.01, where the exposed surface Surface.nearest reads is the smoothed field's", () => {
    const g = ground(), body = new Body(g, [], { x: 300, z: 0, heading: 0 }), p = spot();
    expect([g.inside(p, 0), g.trees.insideWood(p.x, p.y, p.z, 0), g.inside(p.clone().addScaledVector(SIDEWAYS, 1), 0)]).toStrictEqual([true, false, true]);
    expect(g.stones.body(p.x, p.z) - p.y).toBeGreaterThan(0.17);
    expect(body.over(p, SIDEWAYS, 1)).toBeCloseTo(-0.01, 12);
    // the smoothed field's nearest exposed point, or the post's side where that field meets it, is
    // farther: the post's face 0.1 off is buried under the field to y 0.22 there
    expect(new Surface(g).nearest(p.x, p.y, p.z, Infinity, newSurfaceHit()).gap).toBeLessThan(-0.1);
  });

  test("off the floor, is reached for along the line from the segment to a reach under it, not to the smoothed field", () => {
    const g = ground(), body = new Body(g, [], { x: 300, z: 0, heading: 0 }), p = spot(), out = new THREE.Vector3();
    // the segment over the stone, outside it: its top is 0.27 there
    const from = { x: 28.4, y: 0.4, z: 0 };
    expect(g.inside(new THREE.Vector3(from.x, from.y, from.z), 0)).toBe(false);
    const hit = body.drop(p, SIDEWAYS, from, 1, out);
    if (hit === null) throw new Error("TEST_NO_FOOTHOLD");
    // the line from (28.4, 0.4) to (27.1, p.y) passes over the stone's top (0.37 at its edge x 28.3)
    // and the soil, and meets the post's +x face x 28 at s 0.4 / 1.3 of the way; the face is float32
    expect(hit.kind).toBe(SurfaceKind.Bark);
    expect(Math.abs(out.x - 28)).toBeLessThan(MESH);
    expect(Math.abs(out.y - (0.4 + (0.4 / 1.3) * (p.y - 0.4)))).toBeLessThan(MESH);
    expect(out.z).toBeCloseTo(0, 9);
    expect([hit.nx, hit.ny, hit.nz].map(v => Math.round(v * 1e6) / 1e6 + 0)).toStrictEqual([1, 0, 0]);
  });
});
