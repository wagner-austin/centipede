/**
 * A height field as the highest of a base and parts standing over it here and there, each part's slope
 * continuous and its curve bounded (HeightParts), and the reading of every part over a plan disc round
 * a point (PartReader): what the field's nearest-point search (field-nearest.ts) and the seam search
 * where bark meets the field (bark-seam.ts) each bound the field by.
 */
import type { FieldSlope } from "./grid.js";
import { held } from "./util.js";

/** A height field as the highest of a base and parts over it, each part's slope continuous. */
export interface HeightParts<P> {
  /**
   * Every part but the base that may stand over the base anywhere within r of (x, z) in plan, the
   * point itself included where r is 0.
   *
   * Returns:
   *   P[]: out, emptied first.
   */
  within(x: number, z: number, r: number, out: P[]): P[];
  /** Part p's height and slope at (x, z), null for the base, into out. */
  partAt(p: P | null, x: number, z: number, out: FieldSlope): FieldSlope;
  /** The fastest part p curves up along any line, for each unit across the ground, within r of (x, z), null for the base. */
  riseWithin(p: P | null, x: number, z: number, r: number): number;
  /** The fastest part p curves down along any line within r of (x, z), as riseWithin. */
  fallWithin(p: P | null, x: number, z: number, r: number): number;
}

/**
 * One part read at a plan point: its height and slope there, and how fast it curves up and down
 * within the disc read. Within r of the point the part stands no more than rise r^2 / 2 over its
 * tangent plane there, and no more than fall r^2 / 2 under it.
 */
export interface PartReading<P> { part: P | null; y: number; sx: number; sz: number; rise: number; fall: number }

/** The reading of every part of one field over a plan disc, its scratch kept for reuse. */
export class PartReader<P> {
  readonly parts: HeightParts<P>;
  private readonly slope: FieldSlope = { y: 0, sx: 0, sz: 0 };
  private readonly list: P[] = [];
  private readonly reads: PartReading<P>[] = [];
  private n = 0;

  /**
   * Args:
   *   parts (HeightParts<P>): the field.
   */
  constructor(parts: HeightParts<P>) { this.parts = parts; }

  /** How many parts the last read took: the base, and every part within its disc. */
  get count(): number { return this.n; }

  /** Reading k of the last read, k under count; read again, it is written over. */
  reading(k: number): PartReading<P> { return held(this.reads[k], k, this.reads.length); }

  /**
   * Read the base and every part that may stand over the disc of radius r round (cx, cz).
   *
   * Returns:
   *   PartReading<P>: the highest reading at (cx, cz), whose height is the field's there.
   */
  read(cx: number, cz: number, r: number): PartReading<P> {
    this.n = 0;
    this.take(null, cx, cz, r);
    for (const p of this.parts.within(cx, cz, r, this.list)) this.take(p, cx, cz, r);
    let top = held(this.reads[0], 0, this.reads.length);
    for (let k = 1; k < this.n; k++) if (held(this.reads[k], k, this.reads.length).y > top.y) top = held(this.reads[k], k, this.reads.length);
    return top;
  }

  private take(p: P | null, cx: number, cz: number, r: number): void {
    const f = this.parts.partAt(p, cx, cz, this.slope);
    if (this.n === this.reads.length) this.reads.push({ part: null, y: 0, sx: 0, sz: 0, rise: 0, fall: 0 });
    const index = this.n++;
    const k = held(this.reads[index], index, this.reads.length);
    k.part = p; k.y = f.y; k.sx = f.sx; k.sz = f.sz;
    k.rise = this.parts.riseWithin(p, cx, cz, r); k.fall = this.parts.fallWithin(p, cx, cz, r);
  }
}
