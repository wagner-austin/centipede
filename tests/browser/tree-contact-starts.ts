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
  { x: 944.4, z: 984.5, heading: 1.935 },
  { x: 928.9, z: 934.4, heading: 1.887 },
  { x: -438.3, z: -962.8, heading: -1.183 },
  { x: -450, z: 999.4, heading: 1.271 },
  { x: 972.5, z: 69.8, heading: -2.03 },
  { x: 960.6, z: 31.1, heading: -0.483 },
  { x: 6.2, z: 70.5, heading: -1.381 },
  { x: -9, z: 21.1, heading: 1.154 },
];
