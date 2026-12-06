/**
 * How a leg is drawn, read back from the real instance matrices writeLegs writes on a real game's
 * centipede in Chromium: coxa from the body's side to the hip, femur hip to knee, tibia knee to
 * ankle, the tarsus bowed out from the ankle to the claw and lying on along the ground with its tip
 * curled up, drawn as seven bones that cut each of its three corners, and a joint at knee and ankle, each at its stated thickness, the claw tip and the
 * tarsus held off the ground even with the foot pressed into it; and the stretch counted for every leg
 * drawn.
 */
import * as THREE from "three";
import { describe, expect, test } from "vitest";
import { BODY, BUG_SCALE, LEG, TARSUS_BONES, legScale, segWidth } from "../../src/dimensions.js";
import type { Leg } from "../../src/gait.js";
import type { Game } from "../../src/game.js";
import { hipOf, placeTarsus, type LegPose } from "../../src/leg-pose.js";
import { buildModel } from "../../src/model.js";
import { writeLegs } from "../../src/skeleton.js";
import { newStats } from "../../src/stats.js";
import { makeGame } from "./page.js";

const DT = 1 / 60;
const UP = new THREE.Vector3(0, 1, 0);
// the drawing's stated proportions, per unit of the leg's scale: coxa, femur, tibia and joint
// thicknesses, the tarsus's even taper from 0.0072 at its first bone to 0.0026 at its seventh, each
// corner cut 0.3 of the way along the two bones that meet there, its bow out of 0.05 halfway down,
// the claw tip's length (LEG.tip) laid 0.55 of the way along the ground then curled 0.03 up, kept
// 0.008 and 0.028 off the ground, the coxa rooted 0.42 of the segment's half-width out, and the
// tarsus's lower end 0.02 above the claw's foothold and 0.006 out beyond it (leg-pose.ts)
const COXA = 0.016 * BUG_SCALE, FEMUR = 0.0115 * BUG_SCALE, TIBIA = 0.0095 * BUG_SCALE, KNEE = 0.0125 * BUG_SCALE, ANKLE = 0.0095 * BUG_SCALE;
const TAPER0 = 0.0072 * BUG_SCALE, TAPER1 = 0.0026 * BUG_SCALE, CUT = 0.3, BOW = 0.05 * BUG_SCALE, LAY = 0.55, CURL = 0.03 * BUG_SCALE, LIFT3 = 0.008 * BUG_SCALE, LIFT4 = 0.028 * BUG_SCALE, ROOT = 0.42;
const CLAW_LIFT = 0.02 * BUG_SCALE, CLAW_OUT = 0.006 * BUG_SCALE;

const run = (g: Game, seconds: number): void => { for (let k = 0; k < Math.round(seconds / DT); k++) g.tick(DT); };

/** Expect instance idx of mesh to be a bone from a to b of thickness thick. */
function expectBone(mesh: THREE.InstancedMesh, idx: number, a: THREE.Vector3, b: THREE.Vector3, thick: number): void {
  const m = new THREE.Matrix4(), p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
  mesh.getMatrixAt(idx, m);
  m.decompose(p, q, s);
  expect(p.distanceTo(a)).toBeLessThan(1e-5);
  expect(s.x).toBeCloseTo(thick, 6);
  expect(s.z).toBeCloseTo(thick, 6);
  expect(s.y).toBeCloseTo(a.distanceTo(b), 5);
  expect(UP.clone().applyQuaternion(q).dot(b.clone().sub(a).normalize())).toBeCloseTo(1, 5);
}

/** Expect instance idx of mesh to be an unrotated point at p of size r. */
function expectPoint(mesh: THREE.InstancedMesh, idx: number, at: THREE.Vector3, r: number): void {
  const m = new THREE.Matrix4(), p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
  mesh.getMatrixAt(idx, m);
  m.decompose(p, q, s);
  expect(p.distanceTo(at)).toBeLessThan(1e-5);
  expect(s.x).toBeCloseTo(r, 6);
  expect(s.y).toBeCloseTo(r, 6);
}

/**
 * The tarsus's outward direction, along the ground from the hip to the foot, and its lower end, worked
 * from leg-pose.ts's stated claw offsets: 0.02 above the foothold and 0.006 out beyond it.
 */
function clawOf(hip: THREE.Vector3, foot: THREE.Vector3): { out: THREE.Vector3; tipEnd: THREE.Vector3 } {
  const out = new THREE.Vector3(foot.x - hip.x, 0, foot.z - hip.z).normalize();
  return { out, tipEnd: foot.clone().addScaledVector(UP, CLAW_LIFT).addScaledVector(out, CLAW_OUT) };
}

/** The claw tip's floor: the tarsus's last point, foot plus the claw out along the ground and curled up. */
function tipOver(g: Game, leg: Leg): { tip: THREE.Vector3; floor: number } {
  const { out } = clawOf(hipOf(g.bug.body, leg.i, leg.side, new THREE.Vector3()), leg.foot);
  const ls = legScale(leg.i), tip = leg.foot.clone().addScaledVector(out, LEG.tip * ls).addScaledVector(UP, CURL * ls);
  return { tip, floor: g.world.ground.surface(tip.x, tip.z) + LIFT4 };
}

/** Draw the game's legs on a fresh model and expect every leg's bones and joints where the drawing's proportions put them. */
function expectDrawn(g: Game): void {
  const model = buildModel(new THREE.Scene()), legs = g.bug.gait.legs, body = g.bug.body;
  writeLegs(model, body, legs, newStats());
  legs.forEach((leg, idx) => {
    const ls = legScale(leg.i), foot = leg.foot, ground = (p: THREE.Vector3): number => g.world.ground.surface(p.x, p.z);
    const hip = hipOf(body, leg.i, leg.side, new THREE.Vector3());
    expect(leg.hip.distanceTo(hip)).toBe(0);
    const root = new THREE.Vector3(leg.side * segWidth(leg.i) * ROOT, BODY.coxaY, 0).applyMatrix4(body.segMat(leg.i));
    expectBone(model.coxa, idx, root, hip, COXA * ls);
    expectBone(model.femur, idx, hip, leg.knee, FEMUR * ls);
    expectBone(model.tibia, idx, leg.knee, leg.ankle, TIBIA * ls);
    // the tarsus's points, worked from the foot, its outward direction and the claw's end
    const t = clawOf(hip, foot), tip = LEG.tip * ls;
    const t1 = leg.ankle.clone().lerp(t.tipEnd, 0.5).addScaledVector(t.out, BOW * ls);
    const t3 = foot.clone().addScaledVector(t.out, tip * LAY);
    t3.y = Math.max(t3.y, ground(t3) + LIFT3);
    const t4 = foot.clone().addScaledVector(t.out, tip).addScaledVector(UP, CURL * ls);
    t4.y = Math.max(t4.y, ground(t4) + LIFT4);
    // the drawn points: the ankle, each of the three corners replaced by a point CUT of the way back
    // toward the joint before it and one CUT of the way on toward the joint after it, then the tip
    const cut = (corner: THREE.Vector3, toward: THREE.Vector3): THREE.Vector3 => corner.clone().lerp(toward, CUT);
    const pts = [
      leg.ankle, cut(t1, leg.ankle), cut(t1, t.tipEnd), cut(t.tipEnd, t1), cut(t.tipEnd, t3), cut(t3, t.tipEnd), cut(t3, t4), t4,
    ];
    expect(pts.length).toBe(TARSUS_BONES + 1);
    for (let k = 0; k < TARSUS_BONES; k++) {
      const a = pts[k], b = pts[k + 1];
      if (a === undefined || b === undefined) throw new Error("eight tarsus points");
      expectBone(model.tarsus, idx * TARSUS_BONES + k, a, b, (TAPER0 + ((TAPER1 - TAPER0) * k) / 6) * ls);
    }
    expectPoint(model.joints, idx * 2, leg.knee, KNEE * ls);
    expectPoint(model.joints, idx * 2 + 1, leg.ankle, ANKLE * ls);
  });
}

describe("every leg drawn", () => {
  test("has its coxa, femur, tibia, tarsus and joints where the pose and the drawing's proportions put them", () => {
    const g = makeGame();
    run(g, 1);
    expectDrawn(g);
  });

  test("with its foot pressed into the ground still has its claw tip curled up off the ground and the tarsus along it", () => {
    const g = makeGame();
    run(g, 1);
    // every foot pressed 0.05 into the ground, deeper than the claw's curl lifts its tip, so each tip is held up by its floor
    for (const leg of g.bug.gait.legs) {
      leg.foot.y = g.world.ground.surface(leg.foot.x, leg.foot.z) - 0.05;
      const { tip, floor } = tipOver(g, leg);
      expect(tip.y).toBeLessThan(floor - 0.01);
    }
    expectDrawn(g);
  });

  test("counts a frame for each leg and measures the farthest stretch, a leg past femur plus tibia counted as over", () => {
    const g = makeGame();
    run(g, 1);
    const legs = g.bug.gait.legs, body = g.bug.body, far = legs[9];
    if (far === undefined) throw new Error("ten legs");
    far.foot.set(far.foot.x + Math.sign(far.side) * 4, far.foot.y, far.foot.z);
    // each leg's stretch: how far the tarsus puts the ankle from the hip, over femur plus tibia
    const stretch = legs.map(leg => {
      const hip = hipOf(body, leg.i, leg.side, new THREE.Vector3());
      const t: LegPose = { knee: new THREE.Vector3(), ankle: new THREE.Vector3(), out: new THREE.Vector3(), tipEnd: new THREE.Vector3() };
      placeTarsus(leg.i, hip, leg.foot, UP, t);
      return t.ankle.distanceTo(hip) / ((LEG.femur + LEG.tibia) * legScale(leg.i));
    });
    const stats = newStats();
    writeLegs(buildModel(new THREE.Scene()), body, legs, stats);
    expect(stats.legFrames).toBe(legs.length);
    expect(stats.maxStretch).toBeCloseTo(Math.max(...stretch), 12);
    expect(stats.stretchOver).toBe(stretch.filter(s => s > 1).length);
    expect(stats.stretchOver).toBeGreaterThan(0);
  });
});
