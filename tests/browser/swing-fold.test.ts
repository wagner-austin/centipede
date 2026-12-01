/**
 * A swing that passes under its hip, on a real game's still centipede in Chromium (board task
 * 94125c22). On the trees branch two of footholds' walks put a swinging leg's knee into plain soil:
 * after a sharp turn a foot lifted on one side of its hip swung for a landing spot on the far side, and
 * early in the swing, still low, the straight path between them carried its ankle almost straight over
 * the hip, folding the leg past fully folded so its femur pointed down into the ground. Here each foot
 * is lifted a share k of the way from its hip back beyond it, opposite its landing spot, so its path
 * crosses under the hip a little into the swing. Each frame the leg is posed as skeleton.ts's writeLegs
 * poses it and counted by measure.ts as the game counts it: no frame may put femur or tibia in the
 * ground, none may fold the leg tighter than a landing may, and none with the ankle above the hip may
 * point the femur back away from the ankle.
 */
import * as THREE from "three";
import { expect, test } from "vitest";
import { LEG, legScale } from "../../src/dimensions.js";
import { duty, stride } from "../../src/gait.js";
import { UP, hipOf, poseLeg } from "../../src/leg-pose.js";
import { measure } from "../../src/measure.js";
import { newStats } from "../../src/stats.js";
import { legAt, makeGame } from "./page.js";

const DT = 1 / 60;
/** The share a landing may fold its leg to, as gait.ts's FOLD_LAND states it. */
const FOLD = 0.1;
/** How far beyond the hip, as a share of the hip's distance to the landing spot, each foot is lifted. */
const BEYOND = [0.03, 0.06, 0.1, 0.15, 0.2, 0.3, 0.5];
const _femur = new THREE.Vector3(), _toAnkle = new THREE.Vector3();

test("a foot swinging under its hip from one side to the other keeps its leg out of the ground and folds it no tighter than a landing", () => {
  const g = makeGame();
  g.bug.update(1e-6);
  const gait = g.bug.gait, S = stride(0), D = duty(0), body = g.bug.body, stats = newStats();
  const out = new THREE.Vector3(), tipEnd = new THREE.Vector3(), target = new THREE.Vector3();
  const tight: string[] = [];
  let swings = 0;
  // every walking leg, both sides
  const legs = gait.legs.map(l => [l.i, l.side] as const);
  for (const k of BEYOND) for (const [i, side] of legs) {
    const leg = legAt(g, i, side), hip = hipOf(body, i, side, new THREE.Vector3());
    const ls = legScale(i), a = LEG.femur * ls, b = LEG.tibia * ls, folded = Math.abs(a - b);
    const least = folded + FOLD * (a + b - folded);
    expect(gait.landingSpot(leg, 0.34, S, D, target)).toBe(true);
    const lx = hip.x + k * (hip.x - target.x), lz = hip.z + k * (hip.z - target.z);
    leg.lift.set(lx, g.world.ground.surface(lx, lz) + 0.004, lz);
    leg.foot.copy(leg.lift);
    leg.step = { kind: "swinging", start: leg.p, end: leg.p + 0.34 };
    for (let frames = 0; leg.step.kind === "swinging" && frames < 200; frames++) {
      gait.update(DT, 0, 0, 0, 0, S, D, newStats());
      hipOf(body, i, side, leg.hip);
      const dist = poseLeg(body, i, leg.hip, leg.foot, UP, UP, { knee: leg.knee, ankle: leg.ankle, out, tipEnd });
      measure(stats, body, [leg], null);
      if (dist < least - 1e-9) tight.push(`k ${k} leg ${i},${side}: ${dist.toFixed(4)} < ${least.toFixed(4)}`);
      // an ankle above the hip never has the femur pointing back away from it
      const along = _femur.subVectors(leg.knee, leg.hip).dot(_toAnkle.subVectors(leg.ankle, leg.hip));
      if (leg.ankle.y > leg.hip.y && along < -1e-9) tight.push(`k ${k} leg ${i},${side}: femur away from an ankle above, ${along.toFixed(4)}`);
    }
    expect(leg.step.kind).toBe("planted");
    swings++;
    // the straight path from lift to landing runs through the hip along the ground
    const mx = leg.lift.x - hip.x + k * (target.x - hip.x), mz = leg.lift.z - hip.z + k * (target.z - hip.z);
    expect(Math.hypot(mx, mz)).toBeLessThan(1e-9);
  }
  expect(swings).toBe(BEYOND.length * 28);
  expect(stats.legInSurface).toBe(0);
  expect(tight).toStrictEqual([]);
});
