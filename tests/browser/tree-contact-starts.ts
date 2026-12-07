import type { StartPose } from "../../src/start.js";

/**
 * Where the sweep's walks begin: heads 4 off a trunk's bark in the world drawn from seed 0, heading
 * along it, the body behind more than WALL_CLEARANCE off every wall, on two opposite sides of four
 * distinct trees covering both scans (0,0; 1,0; 0,2; 2,2), found by marching out from each foot
 * along headings 0.3 and 0.3 + pi until the bark was 4 off, then taking the first tangent whose 13
 * units behind the head lie more than WALL_CLEARANCE + 0.3 off every wall. Re-derived for revision
 * 5's sapling trees (board task 0703982f).
 */
export const SWEEP: readonly StartPose[] = [
  { x: 974.1, z: 971.3, heading: -0.314 },
  { x: 874.8, z: 943.7, heading: -2.861 },
  { x: -450, z: -980, heading: 2.6 },
  { x: -463.8, z: -993.4, heading: -0.572 },
  { x: -998.5, z: 67.4, heading: 2.337 },
  { x: 951, z: 18.4, heading: 2.672 },
  { x: 549.1, z: -994.1, heading: 1.773 },
  { x: 538.6, z: 971.7, heading: -1.017 },
];
