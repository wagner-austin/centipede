import type { StartPose } from "../../src/start.js";

/**
 * Where the sweep's walks begin: heads 4 off a trunk's bark in the world drawn from seed 0, heading
 * along it, the body behind more than WALL_CLEARANCE off every wall, on two opposite sides of each tree
 * (found by marching out from each foot along headings 0.3 and 0.3 + pi until the bark was 4 off, then
 * taking the first tangent whose 13 units behind the head lie more than WALL_CLEARANCE + 0.3 off every
 * wall), in the order the trees are placed. Re-derived by that rule on 2026-11-29 for the exact wall
 * field, which moved each start up to half a unit.
 */
export const SWEEP: readonly StartPose[] = [
  { x: -999.7, z: -834.7, heading: 2.135 },
  { x: 894.5, z: 823.2, heading: 1.454 },
  { x: 96.4, z: -850.4, heading: -1.183 },
  { x: 19.6, z: 901.1, heading: 1.362 },
  { x: -906.2, z: 65.4, heading: -1.707 },
  { x: -972.8, z: -150.1, heading: 1.29 },
  { x: 66.3, z: 379.6, heading: 2.036 },
  { x: -47.1, z: 12.9, heading: 1.698 },
];
