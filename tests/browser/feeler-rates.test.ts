import { heading } from "../pose-fixture.js";
/**
 * The feelers slowed, measured against the build they replace: a real game is stood still and then
 * walked, and every frame the antennae and ultimate legs it drew are read back from their instance
 * matrices beside the 7d94371 feelers (reference-feelers.ts) posed from the same head, body and clock,
 * so both see the same seed, input and head motion. Relative to the head (or the tail), at the base
 * and at the tip, the new feelers' dominant frequency and peak angular speed must be at most 40
 * percent of the reference's, and their angular amplitude at least 20 percent of it, so standing still
 * cannot pass. The bounds are the plan's frozen targets (docs/plans/body-antennae.md, revision 3).
 */
import * as THREE from "three";
import { describe, expect, test } from "vitest";
import { ANTENNA_ARTICLES, SEGMENTS, ULTIMATE_ARTICLES } from "../../src/dimensions.js";
import type { Game } from "../../src/game.js";
import { buildModel } from "../../src/model.js";
import { poseMatrix } from "../../src/trail.js";
import { angleDiff, held } from "../../src/util.js";
import { chord, inFrame, motion, type Angles, type Motion } from "./feeler-measure.js";
import { makeGame, sceneObject } from "./page.js";
import { referenceAntennae, referenceUltimate } from "./reference-feelers.js";

const DT = 1 / 60;

/**
 * One stretch of a feeler watched: which mesh, its first and last article, and the frame it is
 * measured in. The base is the first article; the tip is the chord of the last quarter of the
 * articles, the way the tip is seen pointing, so that a short article's kink where the tip rests on
 * the ground is not counted as the feeler moving.
 */
interface Watched { readonly name: string; readonly ultimate: boolean; readonly from: number; readonly to: number }

const stretches = (n: number, s: number, ultimate: boolean, name: string): Watched[] => [
  { name: `${name} ${s} base`, ultimate, from: s * n, to: s * n },
  { name: `${name} ${s} tip`, ultimate, from: s * n + Math.round(0.75 * n), to: s * n + n - 1 },
];

const WATCHED: readonly Watched[] = [0, 1].flatMap(s => [
  ...stretches(ANTENNA_ARTICLES, s, false, "antenna"), ...stretches(ULTIMATE_ARTICLES, s, true, "ultimate"),
]);

/** Each watched article's samples, the game's and the reference's. */
interface Recorded { readonly fresh: Angles[][]; readonly ref: Angles[][]; readonly peaks: Peak[] }

/** Physical and sensing state at the fastest sampled change, for diagnosing a speed failure. */
interface Peak {
  speed: number;
  frame: number;
  probes: number[];
  lifts: (number | null)[];
  touching: number[];
  head: number[];
}

/** Where the stick is held in frame f. */
interface Stick { (f: number): readonly [number, number] }

/** Told the game after each frame's tick, before it is sampled. */
interface EachFrame { (g: Game): void }

/**
 * Tick a game for `seconds` with the stick held where `stick` says, sampling only the last `record`
 * of them. Returns the fastest the head turned (rad/s) while sampled.
 */
function run(g: Game, stick: Stick, seconds: number, record: number, into: Recorded, each: EachFrame): number {
  const refModel = buildModel(new THREE.Scene()), headMat = new THREE.Matrix4(), headQuat = new THREE.Quaternion();
  const antennae = sceneObject(g, "antennae", THREE.InstancedMesh), ultimate = sceneObject(g, "ultimate", THREE.InstancedMesh);
  const scratch = { points: Array.from({ length: 20 }, () => new THREE.Vector3()), tips: [new THREE.Vector3(), new THREE.Vector3()] };
  const frames = Math.round(seconds / DT), from = frames - Math.round(record / DT);
  let peakTurn = 0, lastYaw = heading(g.bug.headPose);
  for (let f = 0; f < frames; f++) {
    g.stick.updatePosition(...stick(f));
    g.tick(DT);
    each(g);
    const bug = g.bug, body = bug.body, turn = heading(bug.headPose) - lastYaw;
    lastYaw = heading(bug.headPose);
    if (f < from) continue;
    if (f > from) peakTurn = Math.max(peakTurn, Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))) / DT);
    poseMatrix(bug.headPose, headMat, headQuat);
    referenceAntennae({ mesh: refModel.antennae, body, headPose: bug.headPose, headMat, headQuat, t: bug.t, v: bug.steer.v, ...scratch });
    referenceUltimate(refModel.ultimate, body, bug.t);
    const tailQuat = held(body.segQuats[SEGMENTS - 1], SEGMENTS - 1, body.segQuats.length);
    WATCHED.forEach((w, i) => {
      const q = w.ultimate ? tailQuat : headQuat, back = w.ultimate ? -1 : 1;
      const samples = held(into.fresh[i], i, into.fresh.length);
      const sample = inFrame(chord(w.ultimate ? ultimate : antennae, w.from, w.to), q, back);
      if (samples.length > 0) {
        const speed = sample.local.angleTo(held(samples[samples.length - 1], samples.length - 1, samples.length).local) / DT;
        const peak = held(into.peaks[i], i, into.peaks.length);
        if (speed > peak.speed) {
          peak.speed = speed; peak.frame = f; peak.probes = [...bug.sensing.probeDistances];
          peak.lifts = bug.feelers.chains.map(c => c.lift);
          peak.touching = bug.feelers.chains.map(c => c.touching.filter(t => t).length);
          peak.head = [bug.headPose.x, bug.headPose.y, bug.headPose.z];
        }
      }
      samples.push(sample);
      held(into.ref[i], i, into.ref.length).push(inFrame(chord(w.ultimate ? refModel.ultimate : refModel.antennae, w.from, w.to), q, back));
    });
  }
  return peakTurn;
}

const empty = (): Recorded => ({ fresh: WATCHED.map(() => []), ref: WATCHED.map(() => []),
  peaks: WATCHED.map(() => ({ speed: 0, frame: 0, probes: [], lifts: [], touching: [], head: [] })) });

/** Every watched article's motion, the game's beside the reference's. */
function measured(r: Recorded): { readonly name: string; readonly fresh: Motion; readonly ref: Motion }[] {
  return WATCHED.map((w, i) => ({ name: w.name, fresh: motion(held(r.fresh[i], i, r.fresh.length), DT), ref: motion(held(r.ref[i], i, r.ref.length), DT) }));
}

// walked at 0.3358 of the stick (0.19 past the 0.18 dead zone) along world heading 124 deg
// (southeast, away from the start tree and rocks across the recorded stretch): a steady walk
// (v ~ 0.72, in (0.6, 1.4) so the body neither undulates nor streams its antennae back)
const WALK_HEADING = (124 * Math.PI) / 180;
const WALK_MAG = 0.3358;
const WALK = [0, -WALK_MAG] as const;
const STILL = [0, 0] as const;
const NOTHING: EachFrame = () => undefined;

/** The body-relative stick push that steers forward toward WALK_HEADING at WALK_MAG. */
function walkStick(g: Game): readonly [number, number] {
  const diff = angleDiff(WALK_HEADING, g.bug.trail.heading);
  const ux = Math.max(-1, Math.min(1, -diff / 0.5));
  const uy = -Math.sqrt(Math.max(0, 1 - ux * ux));
  return [ux * WALK_MAG, uy * WALK_MAG];
}

describe.each([
  // stood still, the stick held in its dead middle so the autopilot never takes over
  ["steady idle", false],
  ["steady walking", true],
])("in %s", (_name, walking) => {
  test("each feeler's base and tip move at most 40 percent as fast and as quickly as the 7d94371 build's, with at least a fifth of its amplitude", () => {
    const g = makeGame(), rec = empty();
    const peakTurn = run(g, () => (walking ? walkStick(g) : STILL), 11, 8, rec, NOTHING);
    const v = g.bug.steer.v;
    if (walking) { expect(v).toBeGreaterThan(0.6); expect(v).toBeLessThan(1.4); } else expect(v).toBeLessThan(0.05);
    // steady: the head never yawed faster than 6 rad/s while it was watched
    expect(peakTurn).toBeLessThan(6);
    for (const m of measured(rec)) {
      expect(m.fresh.dominant, `${m.name} dominant frequency`).toBeLessThanOrEqual(0.4 * m.ref.dominant);
      expect(m.fresh.peakSpeed, `${m.name} peak angular speed ${JSON.stringify(rec.peaks)}`).toBeLessThanOrEqual(0.4 * m.ref.peakSpeed);
      expect(m.fresh.amplitude, `${m.name} amplitude`).toBeGreaterThanOrEqual(0.2 * m.ref.amplitude);
    }
  });
});

test("stood, walked off and stopped again, every oscillator's phase only ever advances, at its rate times the busy factor of the moment", () => {
  // three seconds still, three walking, three still: the speed, and with it the antennae's busy factor,
  // swings from 1.4 to 1 and back. The ultimate legs' oscillators take no busy factor.
  const g = makeGame();
  // the TEMPO-1 rates as 7d94371 had them, run at the plan's frozen 0.6 of each, up to 1.4 times that when stopped
  const antenna = [2.4, 5.1, 11, 3.0, 7.3, 5.2, 4.1], ultimate = [1.3, 1.7, 2.2, 1.8], RATE = 0.6, BUSY = 1.4;
  const speeds: number[] = [];
  let last = g.bug.feelers.chains.map(c => Array.from(c.phases));
  run(g, f => (f >= 180 && f < 360 ? WALK : STILL), 9, 0, empty(), h => {
    const now = h.bug.feelers.chains.map(c => Array.from(c.phases));
    now.forEach((phases, c) => phases.forEach((p, j) => {
      const phases = held(last[c], c, last.length);
      const step = p - held(phases[j], j, phases.length);
      if (c < 2) {
        const r = held(antenna[j], j, antenna.length) * RATE * DT;
        expect(step).toBeGreaterThanOrEqual(r * (1 - 1e-9));
        expect(step).toBeLessThanOrEqual(r * BUSY * (1 + 1e-9));
      } else expect(step).toBeCloseTo(held(ultimate[j], j, ultimate.length) * RATE * DT, 12);
    }));
    speeds.push(h.bug.steer.v);
    last = now;
  });
  // the walk did start and stop, so the busy factor did swing
  expect(Math.max(...speeds)).toBeGreaterThan(0.6);
  expect(held(speeds[speeds.length - 1], speeds.length - 1, speeds.length)).toBeLessThan(0.1);
});
