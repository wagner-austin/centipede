/**
 * How far apart a centipede's drawn segments stand when its body is laid on a circle, worked from the
 * geometry alone, never from a Trail (board task 389b1076; Codex's review asking for an oracle the
 * frozen rows are not: joints at the angles their chords span on the circle, each segment swayed by
 * its own u_i at segS(i)).
 *
 * Segment i is drawn at the joint segS(i) behind the head, moved u_i = A sin(2 pi segS(i) / wavelength
 * - phi) along the body's sideways way. Consecutive segments' joints stand SPACING apart in a straight
 * line, as today's Trail lays them (layJoints). On a circle of radius R the sideways way at a joint is
 * the radius there, out or in as the turn goes (sigma = +1 or -1), so two consecutive segments stand
 * at radii R + sigma u_i and R + sigma u_(i+1), their joints' chord spanning delta with
 * 2 R sin(delta / 2) = SPACING. The squared distance between radii r1 and r2 delta apart is
 * (r2 - r1)^2 + 4 r1 r2 sin^2(delta / 2), so their distance over SPACING is
 *
 *   sqrt(((u_(i+1) - u_i) / SPACING)^2 + (1 + sigma u_i / R)(1 + sigma u_(i+1) / R)),
 *
 * the second term 1 alone straight on (R = Infinity).
 *
 * Over every phase the spacing's least and most are read at PHASES phases and widened by the most it
 * can change between two of them (phaseRemainder), over sigma both ways, so a turn either way is held.
 * The spread only widens as R falls and as A grows (circle-oracle.test.ts), so a run turning no
 * tighter than R and swaying no more than A stays within the spread of R and A wherever it turns or
 * sways less.
 */
import { SEGMENTS, SPACING, segS } from "../../src/dimensions.js";

/** The least and most spacing over SPACING. */
export interface Spread { readonly min: number; readonly max: number }

/** How many phases of the sway the spread is read at. */
export const PHASES = 3600;

/** Each segment's sway at phase phi: A sin(2 pi segS(i) / wavelength - phi). */
const sway = (A: number, wavelength: number, phi: number, i: number): number => A * Math.sin((2 * Math.PI * segS(i)) / wavelength - phi);

/** The spacing over SPACING of segments i and i + 1 on a circle of radius R (Infinity: straight), swaying u1 and u2 out (sigma +1) or in (sigma -1). */
export function pairSpacing(R: number, u1: number, u2: number, sigma: number): number {
  const across = (u2 - u1) / SPACING, along = Number.isFinite(R) ? (1 + (sigma * u1) / R) * (1 + (sigma * u2) / R) : 1;
  return Math.sqrt(across * across + along);
}

/**
 * The most a pair's spacing can change between two phases read PHASES apart, over half the gap
 * between them. Each sway moves at most A for each radian of phase; the spacing f moves with a sway
 * u_i at most |d(f^2)/du_i| / 2f, |d(f^2)/du_i| being at most 2 (2A) / SPACING^2 from the across term
 * and (1 + A / R) / R from the along term, and f at least 1 - A / R, the along term's least; both
 * sways together.
 */
export function phaseRemainder(R: number, A: number): number {
  const bend = Number.isFinite(R) ? (1 + A / R) / R : 0, least = Number.isFinite(R) ? 1 - A / R : 1;
  return ((2 * A * ((4 * A) / (SPACING * SPACING) + bend)) / (2 * least)) * (Math.PI / PHASES);
}

/**
 * The spread of the drawn spacing on a circle of radius R with sway A of the given wavelength: every
 * consecutive pair, both ways round, at PHASES phases, widened by phaseRemainder.
 *
 * Args:
 *   R (number): the circle's radius, Infinity for straight.
 *   A (number): the sway's amplitude.
 *   wavelength (number): the sway's wavelength along the body.
 *
 * Returns:
 *   Spread: the least and most over SPACING.
 *
 * Raises:
 *   RangeError: CIRCLE_TOO_TIGHT when R is no more than A, where a segment would sway through the
 *     circle's middle, or under half SPACING, where no chord of SPACING fits.
 */
export function circleSpread(R: number, A: number, wavelength: number): Spread {
  if (R <= A || R < SPACING / 2) throw new RangeError(`CIRCLE_TOO_TIGHT: a circle of radius ${String(R)} under a sway of ${String(A)}`);
  let min = Infinity, max = 0;
  for (let p = 0; p < PHASES; p++) {
    const phi = (2 * Math.PI * p) / PHASES;
    for (let i = 0; i + 1 < SEGMENTS; i++) {
      const u1 = sway(A, wavelength, phi, i), u2 = sway(A, wavelength, phi, i + 1);
      for (const sigma of [1, -1]) {
        const f = pairSpacing(R, u1, u2, sigma);
        min = Math.min(min, f); max = Math.max(max, f);
      }
    }
  }
  const rest = phaseRemainder(R, A);
  return { min: min - rest, max: max + rest };
}
