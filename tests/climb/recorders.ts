/**
 * What the climbing browser tests record frame by frame and judge afterwards (board task 389b1076's
 * tolerance design, v4, and post 7a5f354c), kept apart from the Game so each rule is tested on frames
 * worked by hand:
 * - InvertedRecorder: the longest window in which every segment's drawn sternite axis points down
 *   (its world y at most INVERTED_UP), how far the head moved along the limb over it, and how many
 *   planted, swinging, planted cycles each leg completed inside it, from frames no farther apart than
 *   FINE_DT, since a swing can be shorter than a coarser frame.
 * - SlipRecorder: how far each planted foot moves while it stays planted.
 * - MixedRecorder: the runs of frames with feet planted on both bark and soil.
 * - SpacingRecorder: the least and most distance between consecutive drawn segments, over SPACING.
 * Positions are unwrapped by the world's wraps (unwrap), so a wrap is not read as motion.
 */
import { WORLD_SIZE } from "../../src/terrain.js";
import { SPACING } from "../../src/dimensions.js";
import { held } from "../../src/util.js";
import type { P3 } from "./tri-contact.js";

/** A segment counts as upside down when its sternite axis's world y is at most this. */
export const INVERTED_UP = -0.7;
/** The longest a frame may be for swings to be counted: the tolerance design's 1/144 s. */
export const FINE_DT = 1 / 144;

/** Where a leg's foot is in its step, as gait.ts's Leg.step says. */
export interface LegFrame { readonly id: string; readonly kind: "planted" | "swinging" | "aerial"; readonly cycle: number; readonly foot: P3 }

/**
 * The world's offset to add to a position read after the world wrapped, given the same point's
 * unwrapped place on the frame before: a wrap moves everything by a whole number of WORLD_SIZEs
 * along x and z, and nothing moves half a world in one frame.
 */
export function unwrap(before: P3, now: P3): P3 {
  // + 0 makes a rounded -0 a plain 0
  const k = (b: number, n: number): number => Math.round((b - n) / WORLD_SIZE) * WORLD_SIZE + 0;
  return { x: k(before.x, now.x), y: 0, z: k(before.z, now.z) };
}

const add = (a: P3, b: P3): P3 => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });

/** The longest upside-down window: when it began and ended, the head's travel along the limb, and each leg's completed swings in it. */
export interface InvertedWindow { readonly start: number; readonly end: number; readonly along: number; readonly swings: ReadonlyMap<string, number> }

export class InvertedRecorder {
  private readonly axis: P3;
  private offset: P3 = { x: 0, y: 0, z: 0 };
  private lastHead: P3 | null = null;
  private lastT = NaN;
  /** The open window, if any: its start, the head's place there, and each leg's last kind and completed swings. */
  private open: { start: number; head: P3; kinds: Map<string, string>; lifted: Set<string>; swings: Map<string, number> } | null = null;
  private best: InvertedWindow = { start: NaN, end: NaN, along: 0, swings: new Map() };

  /**
   * Args:
   *   axis (P3): the limb's direction, unit length, along which the head's travel is measured.
   */
  constructor(axis: P3) { this.axis = axis; }

  /**
   * One frame: its time, each segment's sternite axis world y, the head's position and the legs.
   *
   * Raises:
   *   Error: RECORDER_FRAME_COARSE when this frame is more than FINE_DT after the last.
   */
  add(t: number, ups: readonly number[], head: P3, legs: readonly LegFrame[]): void {
    if (t - this.lastT > FINE_DT * (1 + 1e-9)) throw new Error(`RECORDER_FRAME_COARSE: ${String(t - this.lastT)} s between frames, more than ${String(FINE_DT)}`);
    this.lastT = t;
    if (this.lastHead !== null) this.offset = add(this.offset, unwrap(this.lastHead, add(head, this.offset)));
    const at3 = add(head, this.offset);
    this.lastHead = at3;
    const down = ups.length > 0 && ups.every(u => u <= INVERTED_UP);
    if (!down) { this.open = null; return; }
    const w = this.open ?? { start: t, head: at3, kinds: new Map<string, string>(), lifted: new Set<string>(), swings: new Map<string, number>() };
    this.open = w;
    for (const leg of legs) {
      const was = w.kinds.get(leg.id);
      // a swing is counted from a planted foot lifting, inside the window, to its landing
      if (was === "planted" && leg.kind === "swinging") w.lifted.add(leg.id);
      if (was === "swinging" && leg.kind === "planted" && w.lifted.has(leg.id)) w.swings.set(leg.id, (w.swings.get(leg.id) ?? 0) + 1);
      w.kinds.set(leg.id, leg.kind);
    }
    if (t - w.start > this.best.end - this.best.start || Number.isNaN(this.best.start)) {
      const d = { x: at3.x - w.head.x, y: at3.y - w.head.y, z: at3.z - w.head.z };
      this.best = { start: w.start, end: t, along: Math.abs(d.x * this.axis.x + d.y * this.axis.y + d.z * this.axis.z), swings: new Map(w.swings) };
    }
  }

  /** The longest window so far (start NaN when none). */
  window(): InvertedWindow { return this.best; }
}

/** The farthest a planted foot moved while planted, and which leg and when. */
export interface Slip { readonly excursion: number; readonly leg: string; readonly t: number }

export class SlipRecorder {
  private readonly anchors = new Map<string, { cycle: number; at: P3 }>();
  private readonly offsets = new Map<string, { last: P3; offset: P3 }>();
  private worst: Slip = { excursion: 0, leg: "", t: NaN };

  /** One frame's legs. */
  add(t: number, legs: readonly LegFrame[]): void {
    for (const leg of legs) {
      const held = this.offsets.get(leg.id), offset = held === undefined ? { x: 0, y: 0, z: 0 } : add(held.offset, unwrap(held.last, add(leg.foot, held.offset)));
      const foot = add(leg.foot, offset);
      this.offsets.set(leg.id, { last: foot, offset });
      if (leg.kind !== "planted") { this.anchors.delete(leg.id); continue; }
      const anchor = this.anchors.get(leg.id);
      if (anchor === undefined || anchor.cycle !== leg.cycle) { this.anchors.set(leg.id, { cycle: leg.cycle, at: foot }); continue; }
      const e = Math.hypot(foot.x - anchor.at.x, foot.y - anchor.at.y, foot.z - anchor.at.z);
      if (e > this.worst.excursion) this.worst = { excursion: e, leg: leg.id, t };
    }
  }

  slip(): Slip { return this.worst; }
}

/** A run of frames with feet planted on both bark and soil. */
export interface MixedRun { readonly start: number; readonly end: number }

export class MixedRecorder {
  private readonly done: MixedRun[] = [];
  private openStart = NaN;
  private lastT = NaN;

  /**
   * One frame: its time, and how many planted feet stand on bark and how many on soil.
   */
  add(t: number, onBark: number, onSoil: number): void {
    const mixed = onBark > 0 && onSoil > 0;
    if (mixed && Number.isNaN(this.openStart)) this.openStart = t;
    if (!mixed && !Number.isNaN(this.openStart)) { this.done.push({ start: this.openStart, end: this.lastT }); this.openStart = NaN; }
    this.lastT = t;
  }

  /** Every run, the one still open ending at the last frame. */
  runs(): MixedRun[] {
    return Number.isNaN(this.openStart) ? [...this.done] : [...this.done, { start: this.openStart, end: this.lastT }];
  }
}

/** A pair of consecutive drawn segments that set a spacing extreme: the second's index, and both origins. */
export interface SpacingPair { readonly i: number; readonly a: P3; readonly b: P3 }

export class SpacingRecorder {
  low = Infinity;
  high = 0;
  /** The pair that first set the least spacing, and the most; null before any pair. */
  lowPair: SpacingPair | null = null;
  highPair: SpacingPair | null = null;

  /**
   * One frame's drawn segment origins, head first.
   *
   * Returns:
   *   boolean: whether this frame set a new least or most.
   */
  add(segments: readonly P3[]): boolean {
    let set = false;
    for (let i = 1; i < segments.length; i++) {
      const a = held(segments[i - 1], i - 1, segments.length), b = held(segments[i], i, segments.length), r = Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) / SPACING;
      if (r < this.low) { this.low = r; this.lowPair = { i, a, b }; set = true; }
      if (r > this.high) { this.high = r; this.highPair = { i, a, b }; set = true; }
    }
    return set;
  }
}
