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
import { across, ankleInboard, footUp, hipOf, legInside, poseLeg, type LegPose } from "../src/leg-pose.js";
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

  test("falls back to segment stance when an overhanging ridge keeps the swinging ankle inside bark after 8 lifts", () => {
    // Climb the +x wall (up = (1, 0, 0)) while a horizontal top shelf ahead provides a +y landing
    // contact (stand = (0, 1, 0)) and a second overhanging block sits directly above the swinging
    // foot along +y. Lifting along +x slides the +y-offset ankle horizontally inside the overhang
    // across all 8 tries, triggering the SurfaceKind.Soil fallback so the ankle stands along +x.
    const plainLayout = new TreeLayout([tree(standTree(buildScan("plain", boxMesh(-0.05, 0.05, -0.01, 0.2, -0.05, 0.05)), SCALE, 0))]);
    const plain = climbWall(plainLayout);
    const plainLeg = plain.gait.legs.find(l => l.i === 8 && l.side === 1);
    if (plainLeg === undefined) throw new Error("missing leg 8 side 1");
    const plainHip = hipOf(plain.body, plainLeg.i, plainLeg.side, new THREE.Vector3());
    const startP = plainLeg.p - 0.005, endP = plainLeg.p + 0.5;
    const S = stride(1), D = duty(1);

    // Start well within reach so 8 outward lifts along +x stay straight without keepReachable
    // pulling the foot sideways; the ray seg -> foot passes underneath overhang while the +y-offset
    // ankle sits inside it across all 8 lifts, exercising the SurfaceKind.Soil fallback.
    const liftY = plainHip.y - 1.6, liftZ = plainHip.z + 1.0;
    const targetSpot = new THREE.Vector3();
    plain.gait.landingSpot(plainLeg, endP - (plainLeg.p + 0.02), S, D, targetSpot);
    // Rotate a small box by +1.0 rad about Z so its +x face has normal (0.54, 0.84, 0) -> UP.
    const rawLedge = boxMesh(-0.001, 0.001, -0.002, 0.002, -0.002, 0.002);
    const cos = Math.cos(1.0), sin = Math.sin(1.0);
    const cx = (FACE_X + 0.04) * TO_SCAN, cy = targetSpot.y * TO_SCAN, cz = targetSpot.z * TO_SCAN;
    const ledgePos = new Float32Array(rawLedge.positions.length);
    for (let k = 0; k < rawLedge.positions.length; k += 3) {
      const vx = rawLedge.positions[k] ?? 0, vy = rawLedge.positions[k + 1] ?? 0, vz = rawLedge.positions[k + 2] ?? 0;
      ledgePos[k] = vx * cos - vy * sin + cx;
      ledgePos[k + 1] = vx * sin + vy * cos + cy;
      ledgePos[k + 2] = vz + cz;
    }
    const ledge = { positions: ledgePos, normals: rawLedge.normals, uvs: rawLedge.uvs, indices: rawLedge.indices };
    // First run with wall + tilted ledge to read the exact +y-offset ankle position.
    const ledgeLayout = new TreeLayout([
      tree(standTree(buildScan("wall", boxMesh(-0.05, 0.05, -0.01, 0.2, -0.05, 0.05)), SCALE, 0)),
      tree(standTree(buildScan("ledge", ledge), SCALE, 0)),
    ]);
    const withLedge = climbWall(ledgeLayout);
    const ledgeLeg = withLedge.gait.legs.find(l => l.i === 8 && l.side === 1);
    if (ledgeLeg === undefined) throw new Error("missing leg 8 side 1");
    ledgeLeg.lift.set(FACE_X + 0.01, liftY, liftZ);
    ledgeLeg.foot.copy(ledgeLeg.lift);
    ledgeLeg.step = { kind: "swinging", start: startP, end: endP };
    withLedge.gait.update(1 / 60, 0, 0.02, 1, S, D, newStats());
    const ledgeStand = footUp(ledgeLeg.contact, withLedge.body.seg(8).ground, new THREE.Vector3());
    const ledgePose: LegPose = {
      knee: new THREE.Vector3(), ankle: new THREE.Vector3(),
      out: new THREE.Vector3(), tipEnd: new THREE.Vector3(),
    };
    poseLeg(withLedge.body, 8, hipOf(withLedge.body, 8, 1, new THREE.Vector3()), ledgeLeg.foot, withLedge.body.seg(8).ground, ledgeStand, ledgePose);
    const a = ledgePose.ankle;
    // Place an overhanging bark block strictly around the +y-offset ankle (above foot.y, below hip.y,
    // inboard of foot.z) spanning x = a.x - 0.10 .. a.x + 1.5 so all 8 lifts along +x keep the ankle
    // inside, triggering the SurfaceKind.Soil fallback which rotates the ankle down along +x clear.
    const overhang = boxMesh(
      (a.x - 0.10) * TO_SCAN, (a.x + 1.5) * TO_SCAN,
      (a.y - 0.03) * TO_SCAN, (a.y + 0.25) * TO_SCAN,
      (a.z - 0.03) * TO_SCAN, (a.z + 0.30) * TO_SCAN,
    );
    const layout = new TreeLayout([
      tree(standTree(buildScan("wall", boxMesh(-0.05, 0.05, -0.01, 0.2, -0.05, 0.05)), SCALE, 0)),
      tree(standTree(buildScan("ledge", ledge), SCALE, 0)),
      tree(standTree(buildScan("overhang", overhang), SCALE, 0)),
    ]);
    const sim = climbWall(layout);
    const leg = sim.gait.legs.find(l => l.i === 8 && l.side === 1);
    if (leg === undefined) throw new Error("missing leg 8 side 1");
    const seg = sim.body.seg(leg.i);
    const hip = hipOf(sim.body, leg.i, leg.side, new THREE.Vector3());
    leg.lift.set(FACE_X + 0.01, liftY, liftZ);
    leg.foot.copy(leg.lift);
    leg.contact.kind = SurfaceKind.Bark;
    leg.contact.nx = 0; leg.contact.ny = 1; leg.contact.nz = 0;
    leg.step = { kind: "swinging", start: startP, end: endP };

    sim.gait.update(1 / 60, 0, 0.02, 1, S, D, newStats());
    expect(leg.contact.kind).toBe(SurfaceKind.Soil);
    const stand = footUp(leg.contact, seg.ground, new THREE.Vector3());
    const pose: LegPose = {
      knee: new THREE.Vector3(), ankle: new THREE.Vector3(),
      out: new THREE.Vector3(), tipEnd: new THREE.Vector3(),
    };
    poseLeg(sim.body, leg.i, hip, leg.foot, seg.ground, stand, pose);
    expect(legInside(sim.body, hip, pose.knee, pose.ankle)).toBe(false);
  });

  test("tucks a swinging foot inward toward its hip when an overhanging trunk flare blocks lifting beside the floor", () => {
    // Walk on level soil (up.y === 1, no rocks, Soil contact) with an overhanging bark shelf directly
    // over leg 8's swinging ankle (above foot.y and spanning +y past 8 lifts). Switching stand to Soil
    // does not change stand (already +y), so the pull loop must lerp leg.foot toward _swingHip to clear.
    const open = new Ground(new TreeLayout([]));
    const openBody = new Body(open, [], { x: 0, z: 0, heading: 0 });
    const openGait = new Gait(openBody);
    const openLeg = openGait.legs.find(l => l.i === 8 && l.side === 1);
    if (openLeg === undefined) throw new Error("missing leg 8 side 1");
    const openHip = hipOf(openBody, openLeg.i, openLeg.side, new THREE.Vector3());
    const startP = openLeg.p - 0.005, endP = openLeg.p + 0.5;
    const S = stride(1), D = duty(1);
    openLeg.lift.copy(openLeg.foot);
    openLeg.step = { kind: "swinging", start: startP, end: endP };
    openGait.update(1 / 60, 0, 0.02, 1, S, D, newStats());
    const up = new THREE.Vector3(0, 1, 0);
    const plainPose: LegPose = {
      knee: new THREE.Vector3(), ankle: new THREE.Vector3(),
      out: new THREE.Vector3(), tipEnd: new THREE.Vector3(),
    };
    poseLeg(openBody, openLeg.i, openHip, openLeg.foot, up, up, plainPose);

    // Overhanging bark canopy sitting directly on plainPose.ankle and extending +2.0 upward along +y
    // so all 8 +y lifts stay inside it, while leaving _swingHip completely clear on the -x side.
    const a = plainPose.ankle;
    const flare = boxMesh(
      (a.x - 0.12) * TO_SCAN, (a.x + 0.5) * TO_SCAN,
      (a.y - 0.04) * TO_SCAN, (a.y + 2.0) * TO_SCAN,
      (a.z - 0.12) * TO_SCAN, (a.z + 0.12) * TO_SCAN,
    );
    const flareLayout = new TreeLayout([tree(standTree(buildScan("flare", flare), SCALE, 0))]);
    const simGround = new Ground(flareLayout);
    const simBody = new Body(simGround, [], { x: 0, z: 0, heading: 0 });
    const simGait = new Gait(simBody);
    const leg = simGait.legs.find(l => l.i === 8 && l.side === 1);
    if (leg === undefined) throw new Error("missing leg 8 side 1");
    const hip = hipOf(simBody, leg.i, leg.side, new THREE.Vector3());
    expect(simBody.stance(leg.i).y).toBe(1);
    expect(legInside(simBody, hip, plainPose.knee, plainPose.ankle)).toBe(true);

    leg.lift.copy(openLeg.lift);
    leg.foot.copy(openLeg.lift);
    leg.contact.kind = SurfaceKind.Soil;
    leg.step = { kind: "swinging", start: startP, end: endP };
    simGait.update(1 / 60, 0, 0.02, 1, S, D, newStats());

    const pose: LegPose = {
      knee: new THREE.Vector3(), ankle: new THREE.Vector3(),
      out: new THREE.Vector3(), tipEnd: new THREE.Vector3(),
    };
    poseLeg(simBody, leg.i, hip, leg.foot, up, up, pose);
    expect(leg.foot.distanceTo(hip)).toBeLessThan(openLeg.foot.distanceTo(openHip));
    expect(legInside(simBody, hip, pose.knee, pose.ankle)).toBe(false);
  });

  test("grips the side of a skinny upper twig via inward wrap when downward drops miss past its edges", () => {
    // Narrow horizontal twig (x in [-0.14, 0.14], y in [20, 22], z in [-20, 20]): its top half-width
    // (0.14) is narrower than leg 10's smallest downward drop spread (segWidth + 0.15 * lateral > 0.35),
    // so spotAt falls through to Body.wrap and grips the twig's vertical side face at x = +/- 0.14.
    const twig = boxMesh(-0.14 * TO_SCAN, 0.14 * TO_SCAN, 20 * TO_SCAN, 22 * TO_SCAN, -20 * TO_SCAN, 20 * TO_SCAN);
    const layout = new TreeLayout([tree(standTree(buildScan("twig", twig), SCALE, 0))]);
    const ground = new Ground(layout);
    const body = new Body(ground, [], { x: 0, z: 8, heading: 0 });
    body.trail.place({ x: 0, y: 22, z: 8 }, 0);
    body.refreshPoses();
    const gait = new Gait(body);
    const leg = gait.legs.find(l => l.i === 10 && l.side === 1);
    if (leg === undefined) throw new Error("missing leg 10 side 1");
    const spot = new THREE.Vector3();
    expect(gait.landingSpot(leg, 0, stride(1), duty(1), spot)).toBe(true);
    expect(Math.abs(spot.x)).toBeCloseTo(0.144, 2);
    expect(spot.y).toBeLessThan(22);
  });

  test("falls back to segment stance when a perpendicular bark contact cramps a swinging foot inside ankleInboard in open air", () => {
    const ground = new Ground(new TreeLayout([]));
    const body = new Body(ground, [], { x: 0, z: 0, heading: 0 });
    const gait = new Gait(body);
    const leg = gait.legs.find(l => l.i === 8 && l.side === 1);
    if (leg === undefined) throw new Error("missing leg 8 side 1");
    const hip = hipOf(body, leg.i, leg.side, new THREE.Vector3());
    // Seed a swinging leg whose foot lies almost straight out along +x from hip while carrying a +x
    // Bark contact normal: across(hip, foot, (+1,0,0)) is purely vertical (~0.35) < ankleInboard(8) (~0.40)
    // even though the leg is completely clear of the ground (_verdict.inside === false).
    const S = stride(0), D = duty(0);
    const startP = leg.p - 0.005, endP = leg.p + 0.5;
    leg.lift.set(hip.x + 1.0, hip.y - 0.1, hip.z);
    leg.foot.copy(leg.lift);
    leg.contact.kind = SurfaceKind.Bark;
    leg.contact.nx = 1; leg.contact.ny = 0; leg.contact.nz = 0;
    leg.step = { kind: "swinging", start: startP, end: endP };
    gait.update(1 / 60, 0, 0, 0, S, D, newStats());
    // Verify the leg stays outside ankleInboard along its resulting footUp stance.
    const up = body.stance(leg.i);
    const stand = footUp(leg.contact, up, new THREE.Vector3());
    expect(across(hip, leg.foot, stand, new THREE.Vector3()).length()).toBeGreaterThanOrEqual(ankleInboard(leg.i) - 1e-6);
  });
});
