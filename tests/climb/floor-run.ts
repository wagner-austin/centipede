/**
 * One frozen row's run driven on today's Trail on level ground (board task 389b1076), as
 * floor-spacing-917fdeb-wide.calibrate.ts.txt drove it at 917fdeb: own seconds TEMPO a wall second, in
 * steps of at most OWN_STEP, the head turned v h / R and moved v h along its heading, its phase and
 * undulation as centipede.ts eases them, recorded past its first 3 s, for 8. Its head's path is
 * recorded once each own step (framePoint), as a climbing test ticked at OWN_STEP / TEMPO records it,
 * so its chords are the straight steps the head took, and its drawn segments are measured each frame
 * as the script measured them. spacing-selector.test.ts drives each row so; circle-oracle.test.ts
 * drives a row's run with finer steps, to see the Trail come down to the circle's spread.
 */
import { TEMPO } from "../../src/centipede.js";
import { OWN_STEP } from "../../src/steering.js";
import { SEGMENTS, SPACING, segS } from "../../src/dimensions.js";
import { stride } from "../../src/gait.js";
import { Trail, newPose, swayAt } from "../../src/trail.js";
import { lerp } from "../../src/util.js";
import { profile } from "../path-profile.js";
import { framePoint, type FramePoint } from "./spacing-envelope.js";

/** Level ground at 0.25, far past where any run goes: the fastest, 5.2 for 8 s at TEMPO, goes 124.8. */
const level = profile([{ z: -1000, y: 0.25 }, { z: 1000, y: 0.25 }]);

/**
 * A run: its head's path one point each own step, the own seconds between two of them, and the least
 * and most distance between consecutive drawn segments over SPACING, measured each frame.
 */
export interface FloorRun { readonly path: readonly FramePoint[]; readonly own: number; readonly low: number; readonly high: number }

/**
 * Drive one run.
 *
 * Args:
 *   v (number): the speed, units an own second.
 *   R (number): the turn radius, Infinity for straight.
 *   hz (number): frames a wall second.
 *   fine (number): how many steps each of the script's steps is cut into: 1 as the script stepped.
 *
 * Returns:
 *   FloorRun: what it drew past its first 3 s.
 */
export function driveFloor(v: number, R: number, hz: number, fine: number): FloorRun {
  const t = new Trail({ x: 0, y: 0.25, z: 0 }, 0, level), dt = 1 / hz, path: FramePoint[] = [], a = newPose(), b = newPose();
  const own = dt * TEMPO, steps = Math.ceil(own / OWN_STEP) * fine, h = own / steps;
  let phi = 0, low = Infinity, high = 0;
  for (let f = 0; f < Math.ceil(8 / dt); f++) {
    const kept = f * dt >= 3;
    for (let k = 0; k < steps; k++) {
      t.turn(Number.isFinite(R) ? (v * h) / R : 0);
      t.advance({ x: t.head.x + Math.sin(t.heading) * v * h, y: t.head.y, z: t.head.z + Math.cos(t.heading) * v * h });
      phi += (v / stride(v)) * h;
      t.undA = lerp(t.undA, swayAt(v), Math.min(1, h * 3));
      t.undPhase = phi * Math.PI;
      if (kept) path.push(framePoint(t));
    }
    if (!kept) continue;
    for (let i = 1; i < SEGMENTS; i++) {
      t.pose(segS(i - 1), a);
      t.pose(segS(i), b);
      const c = Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) / SPACING;
      low = Math.min(low, c); high = Math.max(high, c);
    }
  }
  return { path, own: h, low, high };
}
