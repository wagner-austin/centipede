/**
 * A route over the start tree's bark from its foot to the underside of one of its limbs, for the
 * inverted-walk browser test (board task 389b1076, A2): up the trunk, onto a limb, round its side and
 * along its underside, where the bark faces down.
 *
 * The points are world positions on the tree the world draws from WORLD_SEED nearest the route `foot`
 * (routes.ts), found on 2026-12-06 from that tree's delivered mesh alone and nothing the game's
 * steering computes: its vertices welded by position, a shortest path over the mesh's edges (Dijkstra)
 * from the bark facing the route's start, through the limb's near end at (10.6, 143.0, 10.7), to its
 * far end at (10.5, 154.2, -31.5), sampled every 3 units. Between those two ends, 44 units along a
 * limb sloping 15 degrees, every face under the path has a normal whose world y is under -0.9.
 */
import type { P3 } from "../climb/tri-contact.js";

const POINTS: readonly (readonly [number, number, number])[] = [
  [8.12, 5.42, 58.37], [8.11, 8.14, 58.14], [7.42, 12.62, 57.46], [5.66, 14.33, 56.47],
  [1.74, 16.81, 56.4], [1.19, 20.78, 57.01], [1.2, 24.82, 57.78], [1.09, 28.55, 58.05],
  [0.47, 32.1, 59.04], [0.19, 36.1, 58.17], [-0.19, 39.86, 57.45], [-0.11, 43.11, 57.06],
  [0.23, 46.88, 55.99], [1.08, 50.84, 54.89], [2.21, 55.24, 54.07], [4.79, 59.52, 52.73],
  [6.14, 61.64, 52.13], [7.29, 63.8, 51.64], [10.13, 67.58, 51.01], [11.44, 69.82, 50.6],
  [12.28, 72.66, 49.79], [13.81, 75.06, 49.73], [15.32, 77.29, 50.01], [16.01, 79.81, 50.01],
  [15.98, 82.63, 49.97], [16.26, 85.28, 50.3], [17.13, 87.83, 50.15], [17.69, 90.18, 48.98],
  [18.83, 94.12, 45.62], [19.51, 96.37, 44.25], [21.18, 98.72, 41.27], [21.21, 102.35, 39.31],
  [20.24, 104.17, 36.9], [18.24, 106.16, 33.83], [17.03, 107.54, 31.97], [16.48, 109.48, 30.16],
  [16.19, 111.58, 28.53], [14.96, 114.85, 25.44], [13.31, 117.32, 22.4], [11.7, 119.97, 19.1],
  [10.05, 122.25, 15.02], [9.15, 123, 12.84], [9.25, 124.02, 10.37], [8.37, 125.04, 5.48],
  [8.85, 125.44, 2.79], [8.68, 126.05, 0.2], [8.32, 127.24, -2.38], [8.36, 128.61, -7.33],
  [7.98, 129.03, -10.14], [9.03, 130.85, -14.44], [8.89, 131.82, -19.05], [9.05, 132.68, -23.39],
];

/** The route's points, foot to the limb's far end. */
export const LIMB_ROUTE: readonly P3[] = POINTS.map(([x, y, z]) => ({ x, y, z }));
/** The first point of the route near the limb: from here on the walk is recorded frame by fine frame. */
export const LIMB_FROM = 38;
/**
 * The point the walk comes back to: on the stem below the bough that carries the limb, 55 units of
 * path short of the limb's near end. The descent from here down to the foot is a plain descent,
 * which the trunk climb's own test holds (climb-controls.test.ts), so this walk does not repeat it.
 */
export const LIMB_BACK = 26;
/** The limb's two ends, between which its underside faces down. */
export const LIMB_NEAR: P3 = { x: 9.15, y: 123, z: 12.84 }, LIMB_FAR: P3 = { x: 9.05, y: 132.68, z: -23.39 };
