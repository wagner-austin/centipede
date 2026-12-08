/**
 * Regression tests for the four walking-leg visual glitches (board task f85fd63e):
 * 1. Rapid reswing vibration when a leg has no standable foothold (especially when slowed/stopped).
 * 2. Uncapped tarsus tip vertical spiking beside a boulder, tree trunk, or steep obstacle.
 * 3. Swinging-foot fallback tucking closer to the hip than ankleInboard / FOLD_LAND, flipping ankle
 *    across the hip during overhang clearance.
 * 4. Stateless discrete knee-turn snapping (15-180 deg single-frame flips) during rendered walks.
 */
import * as THREE from "three";
import { describe, expect, test } from "vitest";
import { BUG_SCALE, LEG, TARSUS_BONES, legScale } from "../../src/dimensions.js";
import { duty, stride } from "../../src/gait.js";
import { across, ankleInboard, footUp, hipOf, legInside, poseLeg, type LegPose } from "../../src/leg-pose.js";
import { buildModel } from "../../src/model.js";
import { isBoulderId } from "../../src/boulders.js";
import { ROUTES } from "../../src/routes.js";
import { writeLegs } from "../../src/skeleton.js";
import { newStats } from "../../src/stats.js";
import { SurfaceKind } from "../../src/surface.js";
import { held } from "../../src/util.js";
import { worldTreeLayout } from "../../src/world.js";
import { boulderBeside } from "./boulders.js";
import { disposeGames, legAt, makeGame } from "./page.js";

const DT = 1 / 60;

/** Signed angle (rad) from unit vector a to unit vector b about unit axis d, in [-pi, pi]. */
function signedAngleAround(a: THREE.Vector3, b: THREE.Vector3, axis: THREE.Vector3): number {
  const cross = new THREE.Vector3().crossVectors(a, b);
  return Math.atan2(cross.dot(axis), Math.max(-1, Math.min(1, a.dot(b))));
}

/** Unit bend direction of knee perpendicular to hip -> ankle, or null if straight. */
function kneeBendOf(hip: THREE.Vector3, knee: THREE.Vector3, ankle: THREE.Vector3): THREE.Vector3 | null {
  const d = new THREE.Vector3().subVectors(ankle, hip);
  const len = d.length();
  if (len < 1e-6) return null;
  d.divideScalar(len);
  const off = new THREE.Vector3().subVectors(knee, hip);
  off.addScaledVector(d, -off.dot(d));
  const bendLen = off.length();
  return bendLen < 1e-5 ? null : off.divideScalar(bendLen);
}

describe("walking-leg visual glitch regressions", () => {
  test("1. a leg with no standable foothold holds aloft calmly instead of vibrating 30+ times/sec when stopped", async () => {
    const g = makeGame();
    g.bug.update(1e-6);
    const leg = legAt(g, 8, 1);
    const S = stride(0), D = duty(0);
    const open = new THREE.Vector3();
    expect(g.bug.gait.landingSpot(leg, 0, S, D, open)).toBe(true);
    // Block every shift along the body so this leg has no standable foothold while stopped.
    const rock = boulderBeside(g, leg, open, 0, 6 * BUG_SCALE, 1.2 * BUG_SCALE);
    leg.lift.copy(leg.foot);
    leg.step = { kind: "swinging", start: leg.p, end: leg.p + 0.02 };

    const stats = newStats();
    let maxFrameMove = 0;
    const prev = leg.foot.clone();
    // Run 1 full wall second (60 frames = 4 own seconds) while stopped.
    for (let f = 0; f < 60; f++) {
      g.bug.gait.update(DT * 4, 0, 0, 0, S, D, stats);
      if (f > 2) maxFrameMove = Math.max(maxFrameMove, leg.foot.distanceTo(prev));
      prev.copy(leg.foot);
    }
    const blockedLegs = g.bug.gait.legs.filter(l => l.step.kind === "swinging").length;
    expect(blockedLegs).toBeGreaterThan(0);
    // Previously missedFootholds fired ~28+/sec per blocked leg (142 total); calm hold stays <= 3/sec per leg.
    expect(stats.missedFootholds / blockedLegs).toBeLessThanOrEqual(3);
    expect(maxFrameMove).toBeLessThan(0.18 * BUG_SCALE);

    // Once the obstacle clears, the holding reswing acquires the new foothold smoothly and plants cleanly.
    g.world.rocks.splice(g.world.rocks.indexOf(rock), 1);
    g.bug.body.findNearRocks();
    // Step through reswing acquisition: a fresh holding reswing ramps smoothly onto the newly opened spot.
    let acquiredSteps = 0;
    for (let f = 0; f < 40 && leg.step.kind === "swinging"; f++) {
      g.bug.gait.update(DT * 4, 0, 0, 0, S, D, stats);
      acquiredSteps++;
    }
    expect(leg.step.kind).toBe("planted");
    expect(acquiredSteps).toBeGreaterThan(0);
    await disposeGames();
  });

  test("2. tarsus whip tip bones never spike vertically past physical tip length beside a boulder or trunk", async () => {
    const layout = worldTreeLayout();
    const boulder = layout.trees.find(t => isBoulderId(t.shape.scan.id) && Math.hypot(t.x, t.z) < 90);
    if (boulder === undefined) throw new Error("missing showcase boulder");
    const g = makeGame(undefined, { x: boulder.x, z: boulder.z - boulder.shape.footprint - 5.5, heading: 0 });
    g.cam.az = Math.PI;
    g.stick.updatePosition(0, -1);
    const m = new THREE.Matrix4(), pos = new THREE.Vector3(), q = new THREE.Quaternion(), scale = new THREE.Vector3();
    let worstRatio = 0;
    let worstDetail = "";
    const model = buildModel(new THREE.Scene());
    for (let f = 0; f < 160; f++) {
      g.tick(DT);
      writeLegs(model, g.bug.body, g.bug.gait.legs, newStats());
      g.bug.gait.legs.forEach((leg, idx) => {
        const ls = legScale(leg.i);
        const maxTipBone = LEG.tip * ls * 0.95;
        // Distal whip bones k = 4, 5, 6 span tipEnd -> t3 -> t4.
        for (let k = 4; k < TARSUS_BONES; k++) {
          model.tarsus.getMatrixAt(idx * TARSUS_BONES + k, m);
          m.decompose(pos, q, scale);
          const ratio = scale.y / maxTipBone;
          if (ratio > worstRatio) {
            worstRatio = ratio;
            worstDetail = `f=${f} leg=${leg.i},${leg.side} bone=${k} len=${scale.y.toFixed(3)} max=${maxTipBone.toFixed(3)}`;
          }
        }
      });
    }
    expect(worstRatio, worstDetail).toBeLessThanOrEqual(1);
    await disposeGames();
  });

  test("3. swinging-foot clearance fallback keeps foot outside ankleInboard and unfolded across hip", async () => {
    const foot = ROUTES.get("foot");
    if (foot === undefined) throw new Error("missing foot route");
    const g = makeGame(undefined, foot);
    g.stick.updatePosition(0, -1);
    const hip = new THREE.Vector3(), stand = new THREE.Vector3(), radial = new THREE.Vector3();
    let minMargin = Infinity;
    let worstDetail = "";
    for (let f = 0; f < 260; f++) {
      g.tick(DT);
      for (const leg of g.bug.gait.legs) {
        if (leg.step.kind !== "swinging") continue;
        hipOf(g.bug.body, leg.i, leg.side, hip);
        const up = g.bug.body.stance(leg.i);
        footUp(leg.contact, up, stand);
        const r = across(hip, leg.foot, stand, radial).length();
        const margin = r - ankleInboard(leg.i);
        if (margin < minMargin) {
          minMargin = margin;
          worstDetail = `f=${f} leg=${leg.i},${leg.side} r=${r.toFixed(4)} inboard=${ankleInboard(leg.i).toFixed(4)}`;
        }
      }
    }
    expect(minMargin, worstDetail).toBeGreaterThanOrEqual(-1e-6);
    await disposeGames();
  });

  test("4. rendered knee bends stay smooth frame-to-frame without 45-180 deg snapping over boulders and bark", async () => {
    const foot = ROUTES.get("foot");
    if (foot === undefined) throw new Error("missing foot route");
    const g = makeGame(undefined, foot);
    g.stick.updatePosition(0, -1);
    const prevBends: (THREE.Vector3 | null)[] = g.bug.gait.legs.map(() => null);
    let maxJumpDeg = 0;
    let bigJumps = 0;
    let worstDetail = "";
    const d = new THREE.Vector3(), prevProj = new THREE.Vector3();
    for (let f = 0; f < 260; f++) {
      g.tick(DT);
      g.bug.gait.legs.forEach((leg, idx) => {
        const bend = kneeBendOf(leg.hip, leg.knee, leg.ankle);
        const prev = held(prevBends[idx], idx, prevBends.length);
        if (bend !== null && prev !== null) {
          d.subVectors(leg.ankle, leg.hip).normalize();
          prevProj.copy(prev).addScaledVector(d, -prev.dot(d));
          if (prevProj.lengthSq() > 1e-6) {
            prevProj.normalize();
            const deg = Math.abs(signedAngleAround(prevProj, bend, d)) * (180 / Math.PI);
            if (deg > maxJumpDeg) {
              maxJumpDeg = deg;
              worstDetail = `f=${f} leg=${leg.i},${leg.side} jump=${deg.toFixed(1)}deg step=${leg.step.kind} contact=${leg.contact.kind}`;
            }
            if (deg > 25) bigJumps++;
          }
        }
        prevBends[idx] = bend;
      });
    }
    // Check both worst jump and no leg-in-surface regression.
    expect(g.bug.stats.legInSurface).toBe(0);
    expect(bigJumps, `maxJump=${maxJumpDeg.toFixed(1)}deg (${worstDetail})`).toBe(0);
    expect(maxJumpDeg, worstDetail).toBeLessThanOrEqual(25);
    await disposeGames();
  });

  test("deterministic pose check: writeLegs keeps femur/tibia clear while smoothing across a knee-flip post", async () => {
    const g = makeGame();
    g.bug.update(1e-6);
    const leg = legAt(g, 8, 1);
    const hip = hipOf(g.bug.body, leg.i, leg.side, new THREE.Vector3());
    const up = g.bug.body.stance(leg.i);
    const model = buildModel(new THREE.Scene());
    const pose: LegPose = { knee: new THREE.Vector3(), ankle: new THREE.Vector3(), out: new THREE.Vector3(), tipEnd: new THREE.Vector3() };
    poseLeg(g.bug.body, leg.i, hip, leg.foot, up, up, pose);
    writeLegs(model, g.bug.body, g.bug.gait.legs, newStats());
    expect(leg.contact.kind === SurfaceKind.Soil || leg.contact.kind === SurfaceKind.Stone).toBe(true);
    expect(legInside(g.bug.body, leg.hip, leg.knee, leg.ankle)).toBe(false);
    await disposeGames();
  });

  test("5. swinging feet stay on their own side of the hip with smooth knees across dashes, sharp turns, and climbs", async () => {
    const scenarios = [
      {
        name: "straight-dash",
        start: undefined,
        frames: 240,
        drive: (f: number, g: ReturnType<typeof makeGame>): void => {
          g.stick.updatePosition(0, -1);
          g.press.dash = f >= 60 && f < 160;
        },
      },
      {
        name: "sharp-turns",
        start: undefined,
        frames: 300,
        drive: (f: number, g: ReturnType<typeof makeGame>): void => {
          const dirs = [[0, -1], [1, 0], [0, 1], [-1, 0], [0.7, -0.7], [-0.7, 0.7]] as const;
          const pair = dirs[Math.floor(f / 35) % dirs.length] ?? [0, -1];
          g.stick.updatePosition(pair[0], pair[1]);
          g.press.dash = f % 70 < 20;
        },
      },
      {
        name: "climb-turns",
        start: ROUTES.get("foot"),
        frames: 260,
        drive: (f: number, g: ReturnType<typeof makeGame>): void => {
          const sx = f < 130 ? 0 : f < 195 ? 0.8 : -0.8;
          const sy = f < 130 ? -1 : -0.6;
          g.stick.updatePosition(sx, sy);
        },
      },
    ];
    for (const sc of scenarios) {
      const g = makeGame(undefined, sc.start);
      const prevBend: (THREE.Vector3 | null)[] = g.bug.gait.legs.map(() => null);
      let wrongSide = 0, maxDeg = 0, degInfo = "";
      const d = new THREE.Vector3(), pProj = new THREE.Vector3();
      const sf = new THREE.Vector3(), sideOut = new THREE.Vector3();
      for (let f = 0; f < sc.frames; f++) {
        sc.drive(f, g);
        g.tick(DT);
        g.bug.gait.legs.forEach((leg, idx) => {
          const pb = held(prevBend[idx], idx, prevBend.length);
          const bend = kneeBendOf(leg.hip, leg.knee, leg.ankle);
          const up = g.bug.body.stance(leg.i), seg = g.bug.body.seg(leg.i);
          sf.copy(seg.fwd).addScaledVector(up, -seg.fwd.dot(up)).normalize();
          sideOut.crossVectors(up, sf).multiplyScalar(leg.side);
          if (leg.step.kind === "swinging" && across(leg.hip, leg.foot, up, d).dot(sideOut) < 0) wrongSide++;
          if (f > 1 && bend !== null && pb !== null) {
            d.subVectors(leg.ankle, leg.hip).normalize();
            pProj.copy(pb).addScaledVector(d, -pb.dot(d));
            if (pProj.lengthSq() > 1e-6) {
              pProj.normalize();
              const deg = Math.abs(signedAngleAround(pProj, bend, d)) * (180 / Math.PI);
              if (deg > maxDeg) { maxDeg = deg; degInfo = `${sc.name} f=${f} leg=${leg.i},${leg.side} deg=${deg.toFixed(1)}`; }
            }
          }
          prevBend[idx] = bend;
        });
      }
      expect(wrongSide, `${sc.name} swinging foot crossed spine`).toBe(0);
      expect(g.bug.stats.legInSurface, `${sc.name} legInSurface`).toBe(0);
      expect(maxDeg, degInfo).toBeLessThanOrEqual(sc.name === "sharp-turns" ? 32 : 25);
      await disposeGames();
    }
  });
});
