/**
 * The centipede's body plan, after the house centipede Scutigera coleoptrata: fifteen leg-bearing
 * segments under eight back plates (a small first one, then seven long ones each spanning two
 * segments), fourteen pairs of walking legs that lengthen toward the rear, the last pair trailing far
 * longer again, and antennae longer than the body. The model, the gait and the butterflies all read
 * these.
 */
import { smoothstep } from "./util.js";

export const SEGMENTS = 15;          // leg-bearing segments; the last carries the ultimate legs
export const WALKING = 14;           // walking leg pairs
export const SPACING = 0.27;         // segment pitch along the body
export const HEAD_TO_SEG0 = 0.3;
export const BODY_H = 0.34;          // the body is carried high on its long legs

/**
 * The trunk's cross-section, relative to the core's centre line: a low domed back plate over a
 * rounded flank, a flat belly plate, legs hinged low on the sides.
 */
export const BODY = {
  coreHalfHeight: 0.07,
  tergiteY: 0.048, tergiteHalfThick: 0.038,
  sterniteY: -0.062, sterniteHalfThick: 0.016,
  hipY: -0.035, coxaY: -0.055,
} as const;

export const ANTENNA_ARTICLES = 40;  // about 3.9 long, longer than the body
export const ULTIMATE_ARTICLES = 26; // the trailing last legs, about 3.4 long
/** The most articles any feeler has: what each per-article scratch list a step or a drawing reuses holds. */
export const FEELER_ARTICLES_MAX = Math.max(ANTENNA_ARTICLES, ULTIMATE_ARTICLES);
export const TARSUS_BONES = 4;       // the whip-like tarsus: down to the ground, then along it

/**
 * A front leg's articles; legScale stretches them toward the rear. Long enough that a foot at rest
 * leaves the leg well bent, the knee high over the body like a spider's.
 */
export const LEG = { femur: 0.46, tibia: 0.52, tarsus: 0.34, tip: 0.1, lateral: 0.78 } as const;

/** Half the trunk's width at segment i: narrower behind the head and toward the tail. */
export function segWidth(i: number): number {
  return 0.27 * (0.8 + 0.2 * smoothstep(0, 4, i)) * (1 - 0.28 * smoothstep(9, 14, i));
}

/** How much longer walking leg i is than the first: 1 at the front, 1.75 at the back. */
export function legScale(i: number): number { return 1 + 0.75 * Math.pow(i / (WALKING - 1), 1.15); }

/**
 * The farthest any part of a walking leg can lie, across the ground, from its segment's centre: its
 * hip lies within the trunk's widest half-width, and the longest leg's articles laid out straight
 * reach no further than their lengths together.
 */
export const LEG_SPAN = Math.max(...Array.from({ length: SEGMENTS }, (_, i) => segWidth(i)))
  + (LEG.femur + LEG.tibia + LEG.tarsus + LEG.tip) * legScale(WALKING - 1);

/** Arc length from the head back to segment i's middle. */
export function segS(i: number): number { return HEAD_TO_SEG0 + i * SPACING; }

export const TAIL_S = segS(SEGMENTS - 1) + 0.14;

/** The back plates: the first covers segment 0, each of the next seven covers a pair of segments. */
export const PLATES = 8;

/** The first and last segment plate k covers. */
export function plateSegs(k: number): readonly [number, number] { return k === 0 ? [0, 0] : [2 * k - 1, 2 * k]; }

/** Arc length from the head back to plate k's middle. */
export function plateS(k: number): number { const [a, b] = plateSegs(k); return (segS(a) + segS(b)) / 2; }

/** Half plate k's length along the body. */
export function plateHalfLength(k: number): number { return k === 0 ? 0.15 : 0.31; }

/** Half plate k's width: as wide as the wider of its segments. */
export function plateWidth(k: number): number { const [a, b] = plateSegs(k); return Math.max(segWidth(a), segWidth(b)); }
