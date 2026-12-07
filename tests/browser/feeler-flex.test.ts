import { heading } from "../pose-fixture.js";
import { AntennalSensing } from "../../src/antenna-sensing.js";
/**
 * The feelers' flex: the head (or, for the ultimate legs, the tail) turned 90 degrees over 0.25 s of
 * the game clock with every oscillator held still, stepped through stepFeelers as the centipede steps
 * it and drawn by writeAntennae and writeUltimate into a real game's meshes, then read back from those
 * instance matrices. The base, held in its socket, turns with the head; the tip, the chord of the last
 * quarter of the articles, must reach half the turn at least 0.08 s later, overshoot it by at most a
 * quarter and settle within 5 percent of it by 1.2 s after the turn ends (docs/plans/body-antennae.md,
 * revision 3). Both sockets stand above a bound on the real floor throughout their reach, with
 * bark excluded from that ball. Full local target rigidity is asserted throughout the experiment;
 * the rigid targets themselves are held to the same lag and fail it (test claim 05fe60b0).
 */
import * as THREE from "three";
import { describe, expect, test } from "vitest";
import { ANTENNA_ARTICLES, SEGMENTS, ULTIMATE_ARTICLES } from "../../src/dimensions.js";
import { ANTENNA_REACH, FEELER_STEP, Feelers, type FeelerFrame } from "../../src/feeler-motion.js";
import { antennaLength, settleFeelers, stepFeelers, ultimateLength, writeAntennae, writeUltimate } from "../../src/feelers.js";
import { floorNear } from "../../src/floor.js";
import { poseMatrix } from "../../src/trail.js";
import { held } from "../../src/util.js";
import { chord, drawn } from "./feeler-measure.js";
import { makeGame, sceneObject } from "./page.js";

// stepped as the centipede steps them, a FEELER_STEP at a time
const STEP = FEELER_STEP, TURN = Math.PI / 2, TURN_TIME = 0.25, RUN = 2.5;

/** The yaw of a direction in the world, about +y from +z. */
const yawOf = (d: THREE.Vector3): number => Math.atan2(d.x, d.z);
/** How much of the turn a yaw has made since `from`, the turn's own sense positive. */
const share = (yaw: number, from: number): number => Math.atan2(Math.sin(yaw - from), Math.cos(yaw - from)) / TURN;

/** The first time a series sampled every STEP reaches half, between the samples either side. */
function halfway(series: readonly number[]): number {
  const k = series.findIndex(s => s >= 0.5);
  if (k < 1) throw new Error(`NEVER_HALFWAY: ${k}`);
  const a = held(series[k - 1], k - 1, series.length), b = held(series[k], k, series.length);
  return (k - 1 + (0.5 - a) / (b - a)) * STEP;
}

/** What one feeler pair's turn left: its base's, tip's and tip target's shares of the turn, every step. */
interface Response {
  readonly base: number[]; readonly tip: number[]; readonly target: number[]; readonly lengths: number[][];
  readonly probes: number[][];
}

/** The target curve before and after sensing, measured in the same socket frame and chord as motion. */
interface TargetShape {
  readonly local: readonly THREE.Vector3[];
  readonly chord: number;
  readonly lift: number | null;
}

/**
 * Turn the head (ultimate false) or the tail (true) of a fresh game's centipede through TURN over
 * TURN_TIME and hold it, watching the left feeler of the pair.
 */
function turned(ultimate: boolean): Response {
  const g = makeGame(), bug = g.bug, body = bug.body, feelers = new Feelers(0, ANTENNA_REACH), sensing = new AntennalSensing();
  const head = { ...bug.headPose, fwd: bug.headPose.fwd.clone(), up: bug.headPose.up.clone(), right: bug.headPose.right.clone() }, headMat = new THREE.Matrix4(), headQuat = new THREE.Quaternion();
  const tailPose = body.seg(SEGMENTS - 1), tail = { ...tailPose, fwd: tailPose.fwd.clone(), up: tailPose.up.clone(), right: tailPose.right.clone() }, tailMat = body.segMat(SEGMENTS - 1), tailQuat = held(body.segQuats[SEGMENTS - 1], SEGMENTS - 1, body.segQuats.length);
  // Bound every orientation by total chain length, plus one unit for the socket offset and
  // tube/target margins. Choose height before running any response; never search by its outcome.
  const radius = 1 + Math.max(
    Array.from({ length: ANTENNA_ARTICLES }, (_, k) => antennaLength(k)).reduce((a, b) => a + b, 0),
    Array.from({ length: ULTIMATE_ARTICLES }, (_, k) => ultimateLength(k)).reduce((a, b) => a + b, 0));
  expect(body.ground.trees.woodReach).toBeGreaterThan(radius);
  for (const end of [head, tail]) {
    end.y = floorNear(body.ground.stones, body.rocks, end.x, end.z, radius) + radius + 1;
    expect(body.ground.trees.woodGap(end.x, end.y, end.z)).toBeGreaterThan(radius);
  }
  tailPose.y = tail.y;
  const yaw0 = ultimate ? heading(tail) : heading(head);
  const pose = (t: number): FeelerFrame => {
    const yaw = yaw0 + TURN * Math.min(1, t / TURN_TIME);
    const turning = ultimate ? tail : head;
    const axis = new THREE.Vector3(0, 1, 0), angle = yaw - heading(turning);
    for (const v of [turning.fwd, turning.up, turning.right]) v.applyAxisAngle(axis, angle);
    poseMatrix(tail, tailMat, tailQuat);
    poseMatrix(head, headMat, headQuat);
    return { head, headQuat, tailQuat, v: 0 };
  };
  settleFeelers(feelers, pose(0), body, headMat);
  const n = ultimate ? ULTIMATE_ARTICLES : ANTENNA_ARTICLES, mesh = sceneObject(g, ultimate ? "ultimate" : "antennae", THREE.InstancedMesh);
  const out = { points: bug.antennaPoints, tips: bug.antennaTips };
  const read = (): void => { if (ultimate) writeUltimate(mesh, body, feelers); else writeAntennae(mesh, headMat, body, feelers, out); };
  read();
  // the ultimate legs reach back along -z, so the turn is read off the reverse of their direction
  const sense = ultimate ? -1 : 1, dirYaw = (d: THREE.Vector3): number => yawOf(d.multiplyScalar(sense));
  const base0 = dirYaw(drawn(mesh, 0).dir), tip0 = dirYaw(chord(mesh, Math.round(0.75 * n), n - 1));
  const chains = ultimate ? feelers.ultimate : feelers.antennae;
  const chain = held(chains[0], 0, chains.length), target0 = dirYaw(held(chain.targets[n - 1], n - 1, chain.targets.length).clone());
  const length = ultimate ? ultimateLength : antennaLength;
  const shape = (frame: FeelerFrame): TargetShape => {
    const inverse = (ultimate ? frame.tailQuat : frame.headQuat).clone().invert();
    const along = new THREE.Vector3();
    chain.targets.forEach((dir, k) => { if (k >= Math.round(0.75 * n)) along.addScaledVector(dir, length(k)); });
    return { local: chain.targets.map(d => d.clone().applyQuaternion(inverse)), chord: dirYaw(along), lift: chain.lift };
  };
  const initial = shape({ head, headQuat, tailQuat, v: 0 });
  const difference = (a: TargetShape, b: TargetShape): number => Math.max(...a.local.map((d, k) => d.distanceTo(held(b.local[k], k, b.local.length))));
  const targetTrace: { step: number; cleared: number; sensed: number; changedBySensing: number; clearChord: number; sensedChord: number; lift: number | null }[] = [];
  const prepare = sensing.prepare.bind(sensing);
  let firstChanged = false;
  sensing.prepare = (dt, frame, currentBody, currentFeelers, matrix): void => {
    const before = shape(frame);
    prepare(dt, frame, currentBody, currentFeelers, matrix);
    const after = shape(frame), changedBySensing = difference(before, after);
    targetTrace.push({ step: targetTrace.length + 1, cleared: difference(initial, before), sensed: difference(initial, after), changedBySensing,
      clearChord: share(before.chord, initial.chord), sensedChord: share(after.chord, initial.chord), lift: before.lift });
    if (!firstChanged && changedBySensing > 1e-8) {
      firstChanged = true;
      console.log("FLEX_TARGET_CHANGE", JSON.stringify({ ultimate, step: targetTrace.length, initial, before, after }));
    }
  };
  const r: Response = { base: [0], tip: [0], target: [0], lengths: [], probes: [] };
  for (let k = 1; k * STEP <= RUN; k++) {
    stepFeelers(feelers, STEP, pose(k * STEP), body, headMat, sensing);
    read();
    r.base.push(share(dirYaw(drawn(mesh, 0).dir), base0));
    r.tip.push(share(dirYaw(chord(mesh, Math.round(0.75 * n), n - 1)), tip0));
    r.target.push(share(dirYaw(held(chain.targets[n - 1], n - 1, chain.targets.length).clone()), target0));
    r.probes.push([...sensing.probeDistances]);
    r.lengths.push(Array.from({ length: n }, (_, j) => drawn(mesh, j).end.distanceTo(drawn(mesh, j).start)));
    for (const c of feelers.chains) for (const d of c.dirs) {
      expect(Number.isFinite(d.x) && Number.isFinite(d.y) && Number.isFinite(d.z)).toBe(true);
      expect(d.length()).toBeCloseTo(1, 9);
    }
  }
  console.log("FLEX_TARGET_TRACE", JSON.stringify({ ultimate, initial, steps: targetTrace }));
  // A rigid-input response experiment requires every target direction to remain fixed in its
  // socket frame, before and after sensing. Quaternion roundoff allows 1e-12 unit-vector chord distance;
  // clearance-induced curl or a sensory goal is a different input, not spring overshoot.
  for (const sample of targetTrace) {
    expect(sample.cleared, `cleared target at step ${String(sample.step)}`).toBeLessThan(1e-12);
    expect(sample.sensed, `sensed target at step ${String(sample.step)}`).toBeLessThan(1e-12);
  }
  return r;
}

describe.each([["the head turned, the antennae", false], ["the tail turned, the ultimate legs", true]])("%s", (_name, ultimate) => {
  test("lag from base to tip, overshoot at most a quarter, settled within 5 percent by 1.2 s after, lengths kept", () => {
    const r = turned(ultimate);
    console.log("FLEX_RESPONSE", JSON.stringify({ ultimate, step: STEP, base: r.base, tip: r.tip, target: r.target, probes: r.probes }));
    const lag = halfway(r.tip) - halfway(r.base);
    expect(lag).toBeGreaterThanOrEqual(0.08);
    // the base is held in its socket: half the turn at the turn's own halfway, 0.125 s, to a step
    expect(halfway(r.base)).toBeCloseTo(TURN_TIME / 2, 2);
    expect(Math.max(...r.tip)).toBeLessThanOrEqual(1.25);
    const settled = Math.ceil((TURN_TIME + 1.2) / STEP);
    for (const s of r.tip.slice(settled)) expect(Math.abs(s - 1)).toBeLessThanOrEqual(0.05);
    const length = ultimate ? ultimateLength : antennaLength;
    for (const ls of r.lengths) ls.forEach((l, j) => { expect(l).toBeCloseTo(length(j), 5); });
  });

  test("a response turned rigidly with the head, as the targets are, fails the lag", () => {
    const r = turned(ultimate);
    expect(halfway(r.target) - halfway(r.base)).toBeLessThan(0.08);
  });
});
