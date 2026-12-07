/**
 * The floor a feeler or a leg may not sink into, soil, stones and rocks together: how high it stands at
 * a point (floorAt), and a height it stands no higher than anywhere near one (floorNear), which answers
 * for every point about it in one look. The trees' wood is no part of it (tree-layout.ts).
 */
import { rockTopAt, type Obstacle } from "./rocks.js";
import type { StoneField } from "./stones.js";
import { TERRAIN_SLOPE, terrainHeight } from "./terrain.js";
import { held } from "./util.js";

/** Far more than the rounding of a few sums of heights a few units high, and far less than any gap. */
const ROUNDING = 1e-9;

/** The highest the ground or a rock stands at (x, z). */
export function floorAt(ground: StoneField, rocks: readonly Obstacle[], x: number, z: number): number {
  // sampled thousands of times a step, so no array is made for the rocks
  let h = ground.surface(x, z);
  for (const r of rocks) h = Math.max(h, rockTopAt(r, x, z));
  return h;
}

/**
 * At least as high as floorAt stands anywhere within r of (x, z): the soil there, risen by its
 * steepest slope over r; the peak of every stone whose top reaches within r on both axes (peakNear);
 * and the highest ring of every rock whose footprint comes within r, its envelope highest at the
 * middle. ROUNDING more is added for the sums the soil is worked in.
 *
 * Args:
 *   ground (StoneField): soil and stones.
 *   rocks (readonly Obstacle[]): the rocks.
 *   x (number): the centre's x.
 *   z (number): its z.
 *   r (number): how far about it.
 *
 * Returns:
 *   number: that height.
 */
export function floorNear(ground: StoneField, rocks: readonly Obstacle[], x: number, z: number, r: number): number {
  let h = Math.max(terrainHeight(x, z) + TERRAIN_SLOPE * r + ROUNDING, ground.peakNear(x, z, r));
  for (const rock of rocks) if (Math.hypot(rock.x - x, rock.z - z) < rock.r + r) h = Math.max(h, rock.y + held(rock.env[0], 0, rock.env.length));
  return h;
}
