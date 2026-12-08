/** A contact observation must depend on the physical constraint, and player bark entry stays available. */
import * as THREE from "three";
import { expect, test } from "vitest";
import { AntennalSensing, GROOM_DELAY, GROOM_DURATION, GROOM_GAP, ProbeKind } from "../src/antenna-sensing.js";
import { Body } from "../src/body.js";
import { ANTENNA_REACH, Feelers, type FeelerFrame } from "../src/feeler-motion.js";
import { antennaLength } from "../src/feelers.js";
import { Ground } from "../src/ground.js";
import type { Obstacle } from "../src/rocks.js";
import { ORIGIN_START } from "../src/start.js";
import { SurfaceKind } from "../src/surface.js";
import { newPose } from "../src/trail.js";
import { TreeLayout } from "../src/tree-layout.js";
import { buildScan, standTree } from "../src/tree-shape.js";
import { held } from "../src/util.js";
import { boxMesh, tree } from "./tree-fixtures.js";

/** Straight left antenna, right antenna pointing sideways, both outside the ground. */
function sensor(): { feelers: Feelers; frame: FeelerFrame; reach: number } {
  const feelers = new Feelers(0, ANTENNA_REACH), head = newPose();
  head.y = 2;
  feelers.antennae.forEach((chain, side) => {
    chain.socket.set(0, 2, 0);
    chain.dirs.forEach(d => d.set(side, 0, 1 - side));
  });
  const reach = held(feelers.antennae[0], 0, feelers.antennae.length).dirs.reduce((sum, _d, k) => sum + antennaLength(k), 0);
  return { feelers, reach, frame: { head, headQuat: new THREE.Quaternion(), tailQuat: new THREE.Quaternion(), v: 1 } };
}

test("a rock within the geometric shell cannot steer until the physical tip reports contact", () => {
  const { feelers, frame, reach } = sensor(), sense = new AntennalSensing();
  const rock: Obstacle = { kind: "rock", x: 0, y: 0, z: reach + 0.306, r: 0.3, env: new Float32Array(8).fill(3) };
  const body = new Body(new Ground(new TreeLayout([])), [rock], ORIGIN_START);
  sense.observe(frame, body, feelers);
  expect(sense.contacts).toEqual([null, null]);
  expect(sense.response(true)).toBe(0);
  const left = held(feelers.antennae[0], 0, feelers.antennae.length);
  left.touching[left.touching.length - 1] = true;
  sense.observe(frame, body, feelers);
  expect(sense.contacts[0]?.point.z).toBeCloseTo(reach, 12);
  expect(sense.contacts[0]?.bark).toBe(false);
  expect(sense.response(false)).toBeGreaterThan(0);
});

test("a trunk is probed beyond 1.8 and its touch can turn an autonomous animal while a driven one may climb", () => {
  const { feelers, frame, reach } = sensor(), sense = new AntennalSensing();
  const placed = tree(standTree(buildScan("sensing trunk", boxMesh(-0.125, 0.125, -0.01, 0.5, -0.125, 0.125)), 0.75, 0));
  const body = new Body(new Ground(new TreeLayout([{ ...placed, z: reach + 0.006 + 12.5 }])), [], ORIGIN_START);
  feelers.aim(0, frame);
  sense.prepare(1 / 60, frame, body, feelers, new THREE.Matrix4().makeTranslation(0, 2, 0));
  expect(Math.max(...sense.probeDistances)).toBeGreaterThan(1.8);
  const left = held(feelers.antennae[0], 0, feelers.antennae.length);
  left.touching[left.touching.length - 1] = true;
  sense.observe(frame, body, feelers);
  expect(sense.contacts[0]?.bark).toBe(true);
  sense.prepare(1 / 60, frame, body, feelers, new THREE.Matrix4().makeTranslation(0, 2, 0));
  expect(sense.contactReactions[0]).toBeGreaterThan(0);
  expect(sense.contactReactions[1]).toBe(0);
  expect(sense.response(false)).toBe(0);
  expect(Math.abs(sense.response(true))).toBeGreaterThan(0);

  // World wrap shifts stored contact points while leaving null sides untouched.
  const beforeX = sense.contacts[0]?.point.x ?? 0;
  const beforeZ = sense.contacts[0]?.point.z ?? 0;
  sense.shift(-2000, 1000);
  expect(sense.contacts[0]?.point.x).toBeCloseTo(beforeX - 2000, 9);
  expect(sense.contacts[0]?.point.z).toBeCloseTo(beforeZ + 1000, 9);
  expect(sense.contacts[1]).toBeNull();
});

test("probes a reachable butterfly ahead, ignores out-of-range or behind butterflies, and never steers from a probe", () => {
  const { feelers, frame, reach } = sensor(), sense = new AntennalSensing();
  const body = new Body(new Ground(new TreeLayout([])), [], ORIGIN_START);
  const headMat = new THREE.Matrix4().makeTranslation(0, 2, 0);
  feelers.aim(0, frame);
  // Out of range, behind head, wrong side, and beyond freeReach (article 0 aimed backward).
  sense.setButterflies([
    new THREE.Vector3(0, 2, reach + 5),
    new THREE.Vector3(0, 2, -1),
    new THREE.Vector3(-2, 2, 0.6),
    new THREE.Vector3(0.4, 2, 2.2),
  ]);
  sense.prepare(1 / 60, frame, body, feelers, headMat);
  expect(sense.probeKinds[1]).toBe(ProbeKind.Butterfly);
  expect(sense.probeDistances[1]).toBeGreaterThan(1.5);
  expect(sense.contacts).toEqual([null, null]);
  expect(sense.response(true)).toBe(0);

  // A butterfly past the comfortable inspection radius (0.78 * freeReach) is ignored.
  sense.setButterflies([new THREE.Vector3(0, 2, reach - 0.05)]);
  sense.prepare(1 / 60, frame, body, feelers, headMat);
  expect(sense.probeKinds).toEqual([ProbeKind.None, ProbeKind.None]);
});

test("tapping antenna probes climbed bark beneath the head when head is on bark", () => {
  const { feelers, frame } = sensor(), sense = new AntennalSensing();
  // Horizontal bark slab just below head height y=2 so downward rays hit upward-facing bark (normal.y = +1).
  const slab = tree(standTree(buildScan("bark slab", boxMesh(-0.5, 0.5, 0, 0.014, -0.5, 0.5)), 0.75, 0));
  const body = new Body(new Ground(new TreeLayout([{ ...slab, x: 0, z: 4 }])), [], ORIGIN_START);
  body.trail.head.kind = SurfaceKind.Bark;
  const headMat = new THREE.Matrix4().makeTranslation(0, 2, 0);
  feelers.aim(0, frame);
  sense.prepare(1 / 60, frame, body, feelers, headMat);
  // Only the side whose tapWave > 0 probes the climbed bark surface ahead.
  expect(sense.probeKinds[0]).toBe(ProbeKind.Bark);
  expect(sense.probeKinds[1]).toBe(ProbeKind.None);
  expect(sense.probeDistances[0]).toBeGreaterThan(0);
});

test("skips bark ray fan safely when an antenna socket grazes inside solid bark instead of throwing SURFACE_CAST_INSIDE", () => {
  const { feelers, frame } = sensor(), sense = new AntennalSensing();
  const solid = tree(standTree(buildScan("enclosing bark", boxMesh(-0.5, 0.5, -0.1, 0.5, -0.5, 0.5)), 0.75, 0));
  const body = new Body(new Ground(new TreeLayout([{ ...solid, x: 100, z: 100 }])), [], ORIGIN_START);
  feelers.aim(0, frame);
  sense.prepare(1 / 60, frame, body, feelers, new THREE.Matrix4().makeTranslation(100, 2, 100));
  expect(sense.probeKinds).toStrictEqual([ProbeKind.None, ProbeKind.None]);
});

test("calmly resting grooms one antenna at a time across alternating bouts, skips solid bark, and yields when walking or probing", () => {
  const { feelers, frame } = sensor(), sense = new AntennalSensing();
  const body = new Body(new Ground(new TreeLayout([])), [], ORIGIN_START);
  const idleFrame: FeelerFrame = { ...frame, v: 0 };
  const headMat = new THREE.Matrix4().makeTranslation(0, body.seg(0).y, 0);
  const step = (dt: number, f: FeelerFrame, b: Body): void => {
    feelers.aim(dt, f);
    sense.prepare(dt, f, b, feelers, headMat);
  };

  // A fresh never-moved centipede does not start grooming while standing on a static fixture.
  step(GROOM_DELAY + 0.5, idleFrame, body);
  expect(sense.probeKinds).toStrictEqual([ProbeKind.None, ProbeKind.None]);

  // Walk briefly, then stop: before GROOM_DELAY no grooming runs.
  step(0.1, frame, body);
  step(GROOM_DELAY - 0.1, idleFrame, body);
  expect(sense.probeKinds).toStrictEqual([ProbeKind.None, ProbeKind.None]);

  // First grooming bout activates left antenna (side 0) only across multiple ticks so smoothing runs.
  step(0.5, idleFrame, body);
  expect(sense.probeKinds).toStrictEqual([ProbeKind.Groom, ProbeKind.None]);
  expect(sense.probeDistances[0]).toBeGreaterThan(0.5);
  step(0.4, idleFrame, body);
  expect(sense.probeKinds).toStrictEqual([ProbeKind.Groom, ProbeKind.None]);

  // Obstacle/butterfly probe preempts grooming on the active side.
  sense.setButterflies([new THREE.Vector3(-0.3, body.seg(0).y + 0.1, 1.8)]);
  step(0.1, idleFrame, body);
  expect(sense.probeKinds[0]).toBe(ProbeKind.Butterfly);
  sense.setButterflies([]);

  // Calm gap between bouts returns both antennae to None.
  step(GROOM_DURATION, idleFrame, body);
  expect(sense.probeKinds).toStrictEqual([ProbeKind.None, ProbeKind.None]);

  // Second grooming bout switches to the right antenna (side 1).
  step(GROOM_GAP, idleFrame, body);
  expect(sense.probeKinds).toStrictEqual([ProbeKind.None, ProbeKind.Groom]);

  // If the grooming point beside the right front legs sits inside solid bark (behind the head so
  // ORIGIN_START stays on exposed soil and forward bark rays miss it), grooming skips cleanly.
  const solid = tree(standTree(buildScan("groom bark", boxMesh(0, 0.05, -0.1, 0.5, -0.05, 0)), 0.75, 0));
  const blocked = new Body(new Ground(new TreeLayout([{ ...solid, x: 0.5, z: -0.2 }])), [], ORIGIN_START);
  step(0.1, idleFrame, blocked);
  expect(sense.probeKinds).toStrictEqual([ProbeKind.None, ProbeKind.None]);

  // Walking resets restTime and clears grooming immediately.
  step(0.1, frame, body);
  expect(sense.probeKinds).toStrictEqual([ProbeKind.None, ProbeKind.None]);
  step(0.5, idleFrame, body);
  expect(sense.probeKinds).toStrictEqual([ProbeKind.None, ProbeKind.None]);
});
