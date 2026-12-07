/**
 * Swinging-leg bark-ridge lift in Gait.update (src/gait.ts): on a steep climbed face (up.y < 1),
 * if a swinging leg's posed knee or ankle dips into adjacent bark, Gait lifts the foot outward
 * along `up` in 0.08 steps and keeps it reachable until the posed leg clears bark.
 */
import * as THREE from "three";
import { describe, expect, test } from "vitest";
import { Body } from "../src/body.js";
import { BUG_SCALE } from "../src/dimensions.js";
import { Gait, duty, stride } from "../src/gait.js";
import { Ground } from "../src/ground.js";
import { footUp, hipOf, legInside, poseLeg, type LegPose } from "../src/leg-pose.js";
import { newStats } from "../src/stats.js";
import { SurfaceKind } from "../src/surface.js";
import { TreeLayout } from "../src/tree-layout.js";
import { buildScan, METRE, standTree } from "../src/tree-shape.js";
import { boxMesh, mergeMeshes, SCALE, tree } from "./tree-fixtures.js";

/** Box +x face at x = 28 (0.05 m * SCALE * METRE). */
const FACE_X = 28;
const TO_SCAN = 1 / (SCALE * METRE);

function climbWall(layout: TreeLayout): { body: Body; gait: Gait } {
  const ground = new Ground(layout);
  const body = new Body(ground, [], { x: FACE_X + 12, z: 0, heading: -Math.PI / 2 });
  const tr = body.trail;
  for (let s = 11.5; s >= 0.5; s -= 0.25) tr.advance({ x: FACE_X + s, y: ground.body(FACE_X + s, 0), z: 0 });
  for (let y = 0.25; y <= 26; y += 0.25) tr.advance({ x: FACE_X, y, z: 0 });
  body.refreshPoses();
  return { body, gait: new Gait(body) };
}

describe("Gait steep-bark swing lift", () => {
  test("lifts a swinging foot outward along up when its posed knee dips into a bark ridge", () => {
    const plainLayout = new TreeLayout([tree(standTree(buildScan("plain", boxMesh(-0.05, 0.05, -0.01, 0.2, -0.05, 0.05)), SCALE, 0))]);
    const plain = climbWall(plainLayout);
    const plainLeg = plain.gait.legs.find(l => l.i === 8 && l.side === 1);
    if (plainLeg === undefined) throw new Error("missing leg 8 side 1");

    const plainSeg = plain.body.seg(plainLeg.i);
    expect(plainSeg.ground.y).toBeLessThan(0.5);
    const plainHip = hipOf(plain.body, plainLeg.i, plainLeg.side, new THREE.Vector3());
    const startP = plainLeg.p - 0.005, endP = plainLeg.p + 0.5;
    plainLeg.lift.set(FACE_X + 0.01, plainHip.y - 1.6, plainHip.z + 1.0);
    plainLeg.foot.copy(plainLeg.lift);
    plainLeg.contact.kind = SurfaceKind.Bark;
    plainLeg.contact.nx = 1; plainLeg.contact.ny = 0; plainLeg.contact.nz = 0;
    plainLeg.step = { kind: "swinging", start: startP, end: endP };

    const S = stride(1), D = duty(1);
    plain.gait.update(1 / 60, 0, 0.02, 1, S, D, newStats());
    const plainPose: LegPose = {
      knee: new THREE.Vector3(), ankle: new THREE.Vector3(),
      out: new THREE.Vector3(), tipEnd: new THREE.Vector3(),
    };
    poseLeg(plain.body, plainLeg.i, plainHip, plainLeg.foot, plainSeg.ground, plainSeg.ground, plainPose);

    // Place a small bark bump strictly around the plain swing's posed ankle, staying clear of
    // plainLeg.foot so liftOver/keepOut cannot see it; only the steep-bark legInside loop (0.08
    // outward lift) sees the ankle in bark and pushes the swinging foot outward along `up`.
    const a = plainPose.ankle, f = plainLeg.foot;
    const post = boxMesh(
      (a.x - 0.04) * TO_SCAN, (a.x + 0.04) * TO_SCAN,
      (a.y - 0.08) * TO_SCAN, (a.y + 0.08) * TO_SCAN,
      (a.z - 0.08) * TO_SCAN, (a.z + 0.08) * TO_SCAN,
    );
    const ridgedLayout = new TreeLayout([
      tree(standTree(buildScan("ridged", mergeMeshes(boxMesh(-0.05, 0.05, -0.01, 0.2, -0.05, 0.05), post)), SCALE, 0)),
    ]);
    const ridged = climbWall(ridgedLayout);
    const leg = ridged.gait.legs.find(l => l.i === 8 && l.side === 1);
    if (leg === undefined) throw new Error("missing leg 8 side 1");
    const seg = ridged.body.seg(leg.i);
    const hip = hipOf(ridged.body, leg.i, leg.side, new THREE.Vector3());
    // Confirm plainLeg.foot itself is clear of the bump (so liftOver/keepOut do not move it),
    // while its posed ankle is inside the bump (so Gait's steep-bark lift loop must fire).
    expect(ridged.body.ground.trees.woodGap(f.x, f.y, f.z)).toBeGreaterThan(0.01);
    expect(legInside(ridged.body, hip, plainPose.knee, plainPose.ankle)).toBe(true);

    leg.lift.copy(plainLeg.lift);
    leg.foot.copy(plainLeg.lift);
    leg.contact.kind = SurfaceKind.Bark;
    leg.contact.nx = 1; leg.contact.ny = 0; leg.contact.nz = 0;
    leg.step = { kind: "swinging", start: startP, end: endP };

    ridged.gait.update(1 / 60, 0, 0.02, 1, S, D, newStats());
    const pose: LegPose = {
      knee: new THREE.Vector3(), ankle: new THREE.Vector3(),
      out: new THREE.Vector3(), tipEnd: new THREE.Vector3(),
    };
    poseLeg(ridged.body, leg.i, hip, leg.foot, seg.ground, seg.ground, pose);
    expect(leg.foot.y).toBeCloseTo(plainLeg.foot.y, 6);
    expect(leg.foot.z).toBeCloseTo(plainLeg.foot.z, 6);
    expect(leg.foot.clone().sub(plainLeg.foot).dot(seg.ground)).toBeCloseTo(0.08 * BUG_SCALE, 6);
    expect(legInside(ridged.body, hip, pose.knee, pose.ankle)).toBe(false);
  });

  test("lifts a swinging foot past 4 steps when its posed ankle lies deep inside an overhanging bark ridge", () => {
    const plainLayout = new TreeLayout([tree(standTree(buildScan("plain", boxMesh(-0.05, 0.05, -0.01, 0.2, -0.05, 0.05)), SCALE, 0))]);
    const plain = climbWall(plainLayout);
    const plainLeg = plain.gait.legs.find(l => l.i === 8 && l.side === 1);
    if (plainLeg === undefined) throw new Error("missing leg 8 side 1");

    const plainSeg = plain.body.seg(plainLeg.i);
    const plainHip = hipOf(plain.body, plainLeg.i, plainLeg.side, new THREE.Vector3());
    const startP = plainLeg.p - 0.005, endP = plainLeg.p + 0.5;
    plainLeg.lift.set(FACE_X + 0.01, plainHip.y - 1.6, plainHip.z + 1.0);
    plainLeg.foot.copy(plainLeg.lift);
    plainLeg.contact.kind = SurfaceKind.Bark;
    plainLeg.contact.nx = 1; plainLeg.contact.ny = 0; plainLeg.contact.nz = 0;
    plainLeg.step = { kind: "swinging", start: startP, end: endP };

    const S = stride(1), D = duty(1);
    plain.gait.update(1 / 60, 0, 0.02, 1, S, D, newStats());
    const plainPose: LegPose = {
      knee: new THREE.Vector3(), ankle: new THREE.Vector3(),
      out: new THREE.Vector3(), tipEnd: new THREE.Vector3(),
    };
    poseLeg(plain.body, plainLeg.i, plainHip, plainLeg.foot, plainSeg.ground, plainSeg.ground, plainPose);

    // Ridge extending 0.45 units outward past plainPose.ankle along +x (strictly clear of foot)
    // requires 5 lift steps (5 * 0.08 * BUG_SCALE = 0.50 > 0.45), more than the former 4-step cap.
    const a = plainPose.ankle, f = plainLeg.foot;
    const ridge = boxMesh(
      (a.x - 0.04) * TO_SCAN, (a.x + 0.45) * TO_SCAN,
      (a.y - 0.08) * TO_SCAN, (a.y + 0.08) * TO_SCAN,
      (a.z - 0.08) * TO_SCAN, (a.z + 0.08) * TO_SCAN,
    );
    const ridgedLayout = new TreeLayout([
      tree(standTree(buildScan("deep-ridge", mergeMeshes(boxMesh(-0.05, 0.05, -0.01, 0.2, -0.05, 0.05), ridge)), SCALE, 0)),
    ]);
    const ridged = climbWall(ridgedLayout);
    const leg = ridged.gait.legs.find(l => l.i === 8 && l.side === 1);
    if (leg === undefined) throw new Error("missing leg 8 side 1");
    const seg = ridged.body.seg(leg.i);
    const hip = hipOf(ridged.body, leg.i, leg.side, new THREE.Vector3());
    expect(ridged.body.ground.trees.woodGap(f.x, f.y, f.z)).toBeGreaterThan(0.01);
    expect(legInside(ridged.body, hip, plainPose.knee, plainPose.ankle)).toBe(true);

    leg.lift.copy(plainLeg.lift);
    leg.foot.copy(plainLeg.lift);
    leg.contact.kind = SurfaceKind.Bark;
    leg.contact.nx = 1; leg.contact.ny = 0; leg.contact.nz = 0;
    leg.step = { kind: "swinging", start: startP, end: endP };

    ridged.gait.update(1 / 60, 0, 0.02, 1, S, D, newStats());
    const stand = footUp(leg.contact, seg.ground, new THREE.Vector3());
    const pose: LegPose = {
      knee: new THREE.Vector3(), ankle: new THREE.Vector3(),
      out: new THREE.Vector3(), tipEnd: new THREE.Vector3(),
    };
    poseLeg(ridged.body, leg.i, hip, leg.foot, seg.ground, stand, pose);
    expect(leg.foot.clone().sub(plainLeg.foot).dot(seg.ground)).toBeGreaterThan(4 * 0.08 * BUG_SCALE);
    expect(legInside(ridged.body, hip, pose.knee, pose.ankle)).toBe(false);
  });
});
