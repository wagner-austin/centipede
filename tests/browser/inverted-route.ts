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
  [9.5, 6.23, 63.68], [9.5, 9.44, 63.39], [8.63, 14.66, 62.65], [6.56, 16.66, 61.49],
  [2.04, 19.48, 61.42], [1.42, 24.1, 62.12], [1.46, 28.8, 62.99], [1.33, 33.15, 63.27],
  [0.61, 37.28, 64.41], [0.26, 41.93, 63.36], [-0.25, 46.3, 62.53], [-0.14, 50.08, 62.07],
  [0.27, 54.46, 60.82], [1.2, 59.08, 59.57], [2.52, 64.21, 58.68], [5.55, 69.17, 57.03],
  [7.1, 71.65, 56.35], [8.42, 74.18, 55.83], [11.74, 78.58, 55.13], [13.28, 81.17, 54.67],
  [14.27, 84.47, 53.73], [16.1, 87.18, 53.63], [17.86, 89.79, 53.97], [18.67, 92.75, 53.98],
  [18.64, 96.02, 53.91], [18.97, 99.09, 54.29], [19.94, 102.1, 54.16], [20.57, 104.86, 52.78],
  [21.89, 109.45, 48.84], [22.75, 112.02, 47.25], [24.68, 114.76, 43.74], [24.72, 118.98, 41.47],
  [23.55, 121.09, 38.63], [21.22, 123.41, 35.06], [19.82, 125.02, 32.9], [19.2, 127.28, 30.82],
  [18.87, 129.72, 28.92], [17.42, 133.51, 25.31], [15.49, 136.38, 21.77], [13.62, 139.48, 17.94],
  [11.7, 142.12, 13.19], [10.64, 143, 10.66], [10.75, 144.2, 7.8], [9.73, 145.36, 2.09],
  [10.29, 145.81, -1.04], [10.09, 146.53, -4.04], [9.64, 147.93, -7.03], [9.72, 149.49, -12.8],
  [9.26, 149.99, -16.06], [10.49, 152.12, -21.06], [10.33, 153.24, -26.43], [10.52, 154.24, -31.47],
];

/** The route's points, foot to the limb's far end. */
export const LIMB_ROUTE: readonly P3[] = POINTS.map(([x, y, z]) => ({ x, y, z }));
/** The first point of the route near the limb: from here on the walk is recorded frame by fine frame. */
export const LIMB_FROM = 38;
/**
 * The point the walk comes back to: on the stem below the bough that carries the limb, 64 units of
 * path short of the limb's near end. The 106 units from here down to the foot are a plain descent,
 * which the trunk climb's own test holds (climb-controls.test.ts), so this walk does not repeat it.
 */
export const LIMB_BACK = 26;
/** The limb's two ends, between which its underside faces down. */
export const LIMB_NEAR: P3 = { x: 10.6, y: 143.0, z: 10.7 }, LIMB_FAR: P3 = { x: 10.5, y: 154.2, z: -31.5 };
