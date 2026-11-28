/**
 * Today's code run down the 47bda65 (repo centipede) path, the reference frame-cost.test.ts and
 * frame-time.timing.test.ts measure a walk against on the same run and the same world (board task
 * a77014ca). At 47bda65 every swinging leg reran the full foothold search on each own step and the rock
 * push-offs looped over every obstacle in the world. Here, before each own step every swinging leg's
 * step is replaced by a copy, so the aim stored for it is gone and the step runs the full search; and
 * the push-offs run today's methods over every obstacle in the world instead of those near the body.
 */
import type { Centipede } from "../../src/centipede.js";

/**
 * Send one centipede down the 47bda65 path for the rest of its life.
 *
 * Args:
 *   bug (Centipede): the centipede; its gait's update and its body's push-offs are wrapped.
 */
export function takeOldPath(bug: Centipede): void {
  const gait = bug.gait, body = bug.body, step = gait.update.bind(gait);
  gait.update = (...args: Parameters<typeof step>): void => {
    for (const leg of gait.legs) if (leg.step.kind === "swinging") leg.step = { ...leg.step };
    step(...args);
  };
  const off = body.offRocks, within = body.offRocksWithin, everyObstacle = { nearRocks: body.rocks };
  body.offRocks = (p): void => off.call(everyObstacle, p);
  body.offRocksWithin = (p, hip, reach): void => within.call(everyObstacle, p, hip, reach);
}
