import { eulerPose, heading } from "../pose-fixture.js";
/**
 * What the feelers reach for, against the build they replace. docs/plans/body-antennae.md keeps
 * 7d94371's aiming formulas and puts an integrated phase in place of its clock: oscillator j, which
 * 7d94371 ran as sin(t rate_j busy + offset_j side), runs as sin(phase_j), the phase starting at
 * offset_j side and advancing at rate_j times FEELER_RATE times the busy factor of the moment. At a
 * walk or faster both builds' busy factor is 1, so after T seconds of the game clock every target
 * the Feelers aim at must be the direction 7d94371 drew that article in at t = FEELER_RATE T, from the
 * same head, tail, speed, posture and rocks (reference-feelers.ts, 7d94371's own code). 7d94371 drew
 * an article stretched where it lifted its end clear of the ground; only articles it drew at their
 * length are compared, and nearly all of them must be. How they are drawn is feeler-drawn.test.ts.
 */
import * as THREE from "three";
import { describe, expect, test } from "vitest";
import { ANTENNA_ARTICLES, SEGMENTS, ULTIMATE_ARTICLES } from "../../src/dimensions.js";
import { ANTENNA_REACH, busy, FEELER_RATE, Feelers, type Reach } from "../../src/feeler-motion.js";
import type { Game } from "../../src/game.js";
import { buildModel, type Model } from "../../src/model.js";
import { poseMatrix, type Pose } from "../../src/trail.js";
import { held, smoothstep } from "../../src/util.js";
import { drawn } from "./feeler-measure.js";
import { makeGame } from "./page.js";
import { referenceAntennae, referenceUltimate } from "./reference-feelers.js";

const DT = 1 / 60;

/** A head, its speed and posture, and how many steps the oscillators have run. */
interface Case { readonly head: Pose; readonly v: number; readonly rear: number; readonly steps: number }

/**
 * 7d94371's reach (reference-feelers.ts: lifted 0.3 at the root and 0.016 less each article on, its
 * whole sweep made at the root and nothing bending it on out), which the animal's departs from.
 */
const REACH_7D94371: Reach = { pitch: 0.3, droop: 0.016, rootSweep: 1, bend: 0, bendLag: 0 };

/** Fresh Feelers reaching as `reach` shapes them, aimed from a case, and 7d94371's posed from the same. */
interface Aimed { readonly feelers: Feelers; readonly ref: Model; readonly headQuat: THREE.Quaternion; readonly t: number }

/** Aim fresh Feelers from a case and pose 7d94371's from the same, at 7d94371's clock for those steps. */
function aimed(g: Game, c: Case, reach: Reach): Aimed {
  const body = g.bug.body, headMat = new THREE.Matrix4(), headQuat = new THREE.Quaternion();
  poseMatrix(c.head, headMat, headQuat);
  const tailQuat = held(body.segQuats[SEGMENTS - 1], SEGMENTS - 1, body.segQuats.length).clone();
  const feelers = new Feelers(FEELER_RATE, reach);
  const frame = { head: c.head, headQuat, tailQuat, v: c.v, rear: c.rear };
  for (let i = 0; i < c.steps; i++) feelers.aim(DT, frame);
  const t = FEELER_RATE * c.steps * DT, ref = buildModel(new THREE.Scene());
  body.trail.rear = c.rear;
  const scratch = { points: Array.from({ length: 20 }, () => new THREE.Vector3()), tips: [new THREE.Vector3(), new THREE.Vector3()] };
  referenceAntennae({ mesh: ref.antennae, body, headPose: c.head, headMat, headQuat, t, v: c.v, ...scratch });
  referenceUltimate(ref.ultimate, body, t);
  body.trail.rear = 0;
  return { feelers, ref, headQuat, t };
}

/**
 * Aim fresh Feelers reaching as 7d94371's did from a case and pose 7d94371's from the same, and
 * compare article by article.
 *
 * Returns:
 *   the worst angle between a target and 7d94371's drawn article, the articles compared and the total.
 */
function compare(g: Game, c: Case): { readonly worst: number; readonly compared: number; readonly total: number } {
  const { feelers, ref } = aimed(g, c, REACH_7D94371);
  let worst = 0, compared = 0, total = 0;
  const pairs = [
    { chains: feelers.antennae, mesh: ref.antennae, n: ANTENNA_ARTICLES, length: (k: number): number => 0.13 * Math.pow(0.985, k) },
    { chains: feelers.ultimate, mesh: ref.ultimate, n: ULTIMATE_ARTICLES, length: (k: number): number => 0.155 * Math.pow(0.99, k) },
  ];
  for (const { chains, mesh, n, length } of pairs) chains.forEach((chain, s) => {
    chain.targets.forEach((target, k) => {
      total++;
      const d = drawn(mesh, s * n + k);
      if (Math.abs(d.end.distanceTo(d.start) - length(k)) > 1e-5) return;
      compared++;
      worst = Math.max(worst, target.angleTo(d.dir));
    });
  });
  return { worst, compared, total };
}

describe("the feelers' targets", () => {
  test("are 7d94371's article directions, with the phases for its clock, walking and running, upright and reared", () => {
    // held well above the ground, so no antenna article reaches it and 7d94371 lifts none
    const g = makeGame(), h = g.bug.headPose, head: Pose = eulerPose(h.x, h.y + 3, h.z, heading(h) + 0.3, 0.15, 0.08);
    for (const c of [
      { head, v: 1, rear: 0, steps: 1 }, { head, v: 1, rear: 0, steps: 241 },
      { head, v: 2.5, rear: 0, steps: 37 }, { head, v: 0.8, rear: 0.6, steps: 113 },
    ]) {
      const r = compare(g, c);
      expect(r.compared).toBeGreaterThan(0.9 * r.total);
      // the drawn directions are read back from single-precision matrices: measured 2026-11-28, they
      // agree to within 4.7e-8 rad
      expect(r.worst).toBeLessThan(1e-6);
    }
  });

  test("the oscillator curves do not contain a second rock-attraction path beside active sensing", () => {
    // Upheld claim 94dede15: AntennalSensing owns obstacle selection. Hold the frame and time fixed
    // while the real world's shared obstacle list changes; aim alone must preserve its curves.
    const g = makeGame(), head = eulerPose(0, 3, 0, 0, 0, 0), c = { head, v: 1, rear: 0, steps: 59 };
    const before = aimed(g, c, ANTENNA_REACH).feelers.antennae.map(chain => chain.targets.map(d => d.toArray()));
    g.world.rocks.push({ kind: "rock", x: 0.5, y: 0, z: 1, r: 0.2, env: new Float32Array(8).fill(0.5) });
    const after = aimed(g, c, ANTENNA_REACH).feelers.antennae.map(chain => chain.targets.map(d => d.toArray()));
    expect(after).toEqual(before);
  });

  test("reach as the animal's reach departs from 7d94371's: lower, half the sweep at the root, the rest bending on out", () => {
    // held well above the ground and more than 1.8 (the distance a rock draws an antenna from) from
    // every rock, walking upright, so the root's yaw and pitch are 7d94371's sweeps alone: at a walk
    // its busy factor is 1 and it streams nothing back (smoothstep(1.5, 3.5, 1) = 0)
    const g = makeGame(), h = g.bug.headPose, head: Pose = eulerPose(h.x, h.y + 3, h.z, heading(h) + 0.3, 0.15, 0.08);
    for (const rock of g.bug.body.rocks) expect(Math.hypot(rock.x - head.x, rock.z - head.z) - rock.r).toBeGreaterThan(1.8);
    const n = ANTENNA_ARTICLES, along = (k: number): number => k / n;
    for (const steps of [1, 37, 241]) {
      const { feelers, ref, headQuat, t } = aimed(g, { head, v: 1, rear: 0, steps }, ANTENNA_REACH);
      const inHead = headQuat.clone().invert();
      /** A direction's yaw and pitch in the head's frame, as 7d94371's aim laid them: (sin y cos p, sin p, cos y cos p). */
      const angles = (d: THREE.Vector3): readonly [number, number] => {
        const u = d.clone().applyQuaternion(inHead);
        return [Math.atan2(u.x, u.z), Math.asin(u.y)];
      };
      feelers.antennae.forEach((chain, s) => {
        const side = 2 * s - 1;
        // the phases of 7d94371's first sweep of yaw and first of pitch at its clock t (reference-feelers.ts)
        const yawPhase = t * 2.4 + side * 1.7, pitchPhase = t * 3.0 + side;
        const mine = chain.targets.map(angles), theirs = chain.targets.map((_, k) => angles(drawn(ref.antennae, s * n + k).dir));
        // the root: half of 7d94371's sweep about its side's 0.45 out, and 0.2 up where 7d94371's was 0.3
        expect(held(mine[0], 0, mine.length)[0]).toBeCloseTo(side * 0.45 + 0.5 * (held(theirs[0], 0, theirs.length)[0] - side * 0.45), 6);
        expect(held(mine[0], 0, mine.length)[1]).toBeCloseTo(0.2 + 0.5 * (held(theirs[0], 0, theirs.length)[1] - 0.3), 6);
        // each article on: 7d94371's turn from the one before, and a bend of 0.01 rad at most following
        // the root's sweep, 1.5 rad of its phase behind it from root to tip, and 0.006 more droop
        for (let k = 1; k < n; k++) {
          const turned = held(mine[k], k, mine.length)[0] - held(mine[k - 1], k - 1, mine.length)[0], theirTurn = held(theirs[k], k, theirs.length)[0] - held(theirs[k - 1], k - 1, theirs.length)[0];
          expect(turned).toBeCloseTo(theirTurn + 0.01 * Math.sin(yawPhase - 1.5 * along(k - 1)), 6);
          const dipped = held(mine[k], k, mine.length)[1] - held(mine[k - 1], k - 1, mine.length)[1], theirDip = held(theirs[k], k, theirs.length)[1] - held(theirs[k - 1], k - 1, theirs.length)[1];
          expect(dipped).toBeCloseTo(theirDip - 0.006 - 0.01 * Math.sin(pitchPhase - 1.5 * along(k - 1)), 6);
        }
      });
    }
  });
});

test("the busy factor is 7d94371's with its ceiling brought from 1.9 down to 1.4", () => {
  // 7d94371: 1 + 0.9 (1 - smoothstep(0.1, 0.6, v)); now 1 + 0.4 (1 - smoothstep(0.1, 0.6, v))
  for (const v of [0, 0.1, 0.2, 0.35, 0.5, 0.6, 1, 3]) expect(busy(v)).toBeCloseTo(1 + 0.4 * (1 - smoothstep(0.1, 0.6, v)), 12);
  expect(busy(0)).toBe(1.4);
  expect(busy(0.35)).toBeCloseTo(1.2, 12);
  expect(busy(1)).toBe(1);
});
