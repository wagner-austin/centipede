/**
 * Where the centipede starts: its body lies along -z from a head just ahead of the origin, and what
 * the world places (chunks' boulders and stones, the trees' bark) keeps clear of it.
 */
import { clamp } from "./overlay/CursorState.js";
import { wrapCoord } from "./terrain.js";

/** Where a centipede's head starts and which way it faces (0 faces +z). */
export interface StartPose { readonly x: number; readonly z: number; readonly heading: number }

/** The starting body's line runs from this far ahead of its head (the feelers' reach)... */
export const BODY_FRONT = 1;
/** ...back to this far behind it (units). */
export const BODY_BACK = 12;

/** The game's own start: the head at the origin, facing +z, the body behind it along -z. */
export const ORIGIN_START: StartPose = { x: 0, z: 0, heading: 0 };

/** The distance from (px, pz) to the segment from (ax, az) to (bx, bz). */
export function distToSegment(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const vx = bx - ax, vz = bz - az;
  const t = clamp(((px - ax) * vx + (pz - az) * vz) / (vx * vx + vz * vz), 0, 1);
  return Math.hypot(px - (ax + vx * t), pz - (az + vz * t));
}

/**
 * How far points are from a starting body, which lies from BODY_FRONT ahead of its head back to
 * BODY_BACK behind it, measured the shortest way round the world.
 *
 * Args:
 *   start (StartPose): the head and its heading.
 *
 * Returns:
 *   (x: number, z: number) => number: the distance from (x, z) to that body's line.
 */
export function startGap(start: StartPose): (x: number, z: number) => number {
  const fx = Math.sin(start.heading), fz = Math.cos(start.heading);
  return (x, z) => distToSegment(wrapCoord(x - start.x), wrapCoord(z - start.z), BODY_FRONT * fx, BODY_FRONT * fz, -BODY_BACK * fx, -BODY_BACK * fz);
}

/** How far a point is from the game's own starting body, which lies along -z from just ahead of the origin. */
export const fromStart = startGap(ORIGIN_START);
