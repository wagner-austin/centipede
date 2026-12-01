/**
 * The point of a height field nearest a point, over the field or under it, found by a search that
 * shows it is the nearest (board task 389b1076; Codex's review, post 009ec76e: a stationary point of
 * one part, or of the whole field, need not be the nearest, and under a crease the nearest point has
 * no single part's normal through it).
 *
 * The field is the highest of its parts everywhere: a base, and parts standing over it here and there
 * (HeightParts). Each part's slope runs on continuously, and it curves up along any line no faster
 * than its rise and down no faster than its fall, for each unit across the ground (riseWithin,
 * fallWithin), so over a plan square of half-width h round a centre each part stands no more than
 * rise h^2 over its tangent plane there and fall h^2 under it. The search keeps the plan squares that
 * may hold the nearest point. For each it reads every part at the centre: the field points over the
 * centre and over where the bound below is least are answers the nearest is no farther than, and the
 * distance to any field point over the
 * square is bounded from below (bound), since the field is no lower than any part's plane less its
 * fall term and no higher than the highest part's plane plus its rise term, and the least over the square of the plan
 * distance squared plus such a height gap squared is a convex least worked exactly (boxLeast). A square
 * whose bound is past the nearest answer yet holds no nearer point, and is dropped. Each square kept is
 * split in four, until either:
 *
 * - one part is the field over every square kept, and the point's distance to it has a single
 *   stationary point there (a point over it nearer than the reciprocal of its rise, under it than
 *   that of its fall). That point is the nearest, and the steps to the foot of the perpendicular come
 *   down to it, the part's normal through the point (settle); or
 * - the squares are no wider than PROJECTION_TOLERANCE, where the nearest lies on a crease where parts
 *   cross or two points stand as near, or every square kept may hold a point nearer than the answer by
 *   no more than ROUNDING of it, where the distances tell them apart no further. The answer is the
 *   nearest field point read, and its normal the way from it to the point.
 *
 * More than NEAREST_CELLS squares kept at once mean a whole curve or patch of the field stands as near,
 * as from the middle of a bowl's curve: refused by name.
 */
import type { FieldSlope } from "./grid.js";
import { PartReader, type HeightParts, type PartReading } from "./height-parts.js";
import { held } from "./util.js";

/** How narrow the squares kept, and how short the last step, are when the search has settled, in units. */
export const PROJECTION_TOLERANCE = 1e-9;
/** The most steps the last step takes to settle before the search goes on splitting. */
export const PROJECTION_STEPS = 64;
/** The most plan squares the search keeps at once before it is refused. */
export const NEAREST_CELLS = 4096;
/**
 * How far past the nearest answer, as a share of it, a square's bound may be and the square be kept:
 * the bound and the answer are each worked to some 1e-15 of themselves, and a square holding a point
 * read as the answer must never be dropped for its bound's rounding.
 */
export const ROUNDING = 1e-12;

/** The nearest field point: where it is, the unit way out of the solid there, and the signed distance, negative under the field. */
export interface FieldNearestHit { x: number; y: number; z: number; nx: number; ny: number; nz: number; gap: number }

/** A point in plan, as an offset from a square's centre. */
export interface PlanOffset { x: number; z: number }

/** |u - w|^2 + max(0, a + g.u)^2 at u. */
function squareGap(ux: number, uz: number, wx: number, wz: number, a: number, gx: number, gz: number): number {
  const r = Math.max(0, a + gx * ux + gz * uz);
  return (ux - wx) ** 2 + (uz - wz) ** 2 + r * r;
}

/**
 * The least over the square |u| <= h along each axis of |u - w|^2 + max(0, a + g.u)^2, and where it is,
 * into u. It is convex, so its least is the unconstrained one where that lies in the square, else the
 * least of its edges'.
 */
export function boxLeast(wx: number, wz: number, h: number, a: number, gx: number, gz: number, u: PlanOffset): number {
  let ux = wx, uz = wz;
  const atW = a + gx * wx + gz * wz;
  if (atW > 0) {
    const k = atW / (1 + gx * gx + gz * gz);
    ux = wx - k * gx; uz = wz - k * gz;
  }
  if (Math.abs(ux) <= h && Math.abs(uz) <= h) { u.x = ux; u.z = uz; return squareGap(ux, uz, wx, wz, a, gx, gz); }
  let least = Infinity;
  for (let e = 0; e < 4; e++) {
    // the edges x = -h, x = h, z = -h and z = h: along each, the line's own least, convex along it,
    // held to the edge
    const side = e % 2 === 0 ? -h : h, onX = e < 2, wt = onX ? wz : wx, gt = onX ? gz : gx, b = a + (onX ? gx : gz) * side;
    const t = Math.max(-h, Math.min(h, b + gt * wt > 0 ? (wt - gt * b) / (1 + gt * gt) : wt));
    const ex = onX ? side : t, ez = onX ? t : side, v = squareGap(ex, ez, wx, wz, a, gx, gz);
    if (v < least) { least = v; u.x = ex; u.z = ez; }
  }
  return least;
}

/** The search over one height field, its scratch kept for reuse. */
export class FieldNearest<P> {
  private readonly parts: HeightParts<P>;
  private readonly reader: PartReader<P>;
  private readonly slope: FieldSlope = { y: 0, sx: 0, sz: 0 };
  private cells: number[] = [];
  private kept: number[] = [];
  private readonly bounds: number[] = [];
  /** The nearest field point read yet, its distance, and the part highest there. */
  private bx = 0; private by = 0; private bz = 0; private best = Infinity; private bestPart: P | null = null;
  private readonly s = { x: 0, z: 0 };
  private readonly t = { x: 0, z: 0 };
  private readonly probe: FieldNearestHit = { x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0, gap: 0 };
  /** Where a bound's term is least, and where the greatest under it and the least over it are. */
  private readonly u: PlanOffset = { x: 0, z: 0 };
  private readonly under: PlanOffset = { x: 0, z: 0 };
  private readonly over: PlanOffset = { x: 0, z: 0 };

  private readonly steps: number;

  /**
   * Args:
   *   parts (HeightParts<P>): the field.
   *   steps (number): the most steps the last step takes to settle before the search goes on
   *     splitting (PROJECTION_STEPS); the answer is the same whatever it is, only found sooner.
   */
  constructor(parts: HeightParts<P>, steps: number) { this.parts = parts; this.reader = new PartReader(parts); this.steps = steps; }

  /**
   * The nearest field point to (x, y, z), into out.
   *
   * Args:
   *   x, y, z (number): the point.
   *   out (FieldNearestHit): written and returned.
   *
   * Returns:
   *   FieldNearestHit: out.
   *
   * Raises:
   *   Error: SURFACE_NEAREST_UNRESOLVED when more than NEAREST_CELLS squares may hold it, from a point
   *     a whole curve or patch of the field stands as near.
   */
  find(x: number, y: number, z: number, out: FieldNearestHit): FieldNearestHit {
    const here = this.reader.read(x, z, 0), sign = y < here.y ? -1 : 1;
    this.best = Math.abs(y - here.y); this.bx = x; this.by = here.y; this.bz = z; this.bestPart = here.part;
    // the field point straight over or under is that near, so the nearest lies within that in plan
    let h = this.best;
    this.cells = [x, z];
    while (h > 0) {
      this.bounds.length = 0;
      for (let c = 0; c < this.cells.length; c += 2) this.bounds.push(this.bound(held(this.cells[c], c, this.cells.length), held(this.cells[c + 1], c + 1, this.cells.length), h, x, y, z));
      this.kept = [];
      const keep = this.best * (1 + ROUNDING);
      let least = Infinity;
      for (let c = 0; c < this.cells.length; c += 2) {
        const b = held(this.bounds[c / 2], c / 2, this.bounds.length);
        if (b <= keep) { this.kept.push(held(this.cells[c], c, this.cells.length), held(this.cells[c + 1], c + 1, this.cells.length)); least = Math.min(least, b); }
      }
      if (this.kept.length / 2 > NEAREST_CELLS) {
        throw new Error(`SURFACE_NEAREST_UNRESOLVED: from (${String(x)}, ${String(y)}, ${String(z)}) ${String(this.kept.length / 2)} squares ${String(2 * h)} across may hold the nearest point`);
      }
      // one part the field over them all: its foot, with its own normal, which the way to a point
      // as near as rounding would leave to the rounding
      if (this.settle(x, y, z, h, out)) return out;
      // every square kept may hold a point no nearer than the answer by more than its rounding: the
      // distances can tell them apart no further
      if (h <= PROJECTION_TOLERANCE || least >= keep - 2 * ROUNDING * this.best) break;
      this.cells = [];
      h /= 2;
      for (let c = 0; c < this.kept.length; c += 2) {
        const cx = held(this.kept[c], c, this.kept.length), cz = held(this.kept[c + 1], c + 1, this.kept.length);
        this.cells.push(cx - h, cz - h, cx + h, cz - h, cx - h, cz + h, cx + h, cz + h);
      }
    }
    return this.answer(x, y, z, sign, out);
  }

  /**
   * The lower bound on the distance from (x, y, z) to any field point over the square of half-width h
   * round (cx, cz). Two field points over the square are taken as the answer when nearer than any yet:
   * the one over its centre, and the one over where the bound is least. Under a crease, where the
   * blend of two planes bounds it, that is the crease's own nearest point, which no centre need lie
   * over.
   */
  private bound(cx: number, cz: number, h: number, x: number, y: number, z: number): number {
    // every part that may stand over the square, read at its centre
    const top = this.reader.read(cx, cz, h * Math.SQRT2), d = Math.hypot(cx - x, top.y - y, cz - z), reads = this.reader;
    this.consider(cx, top.y, cz, top.part, x, y, z);
    const wx = x - cx, wz = z - cz, u = this.u, under = this.under, over = this.over;
    let below = 0, above = Infinity;
    under.x = 0; under.z = 0;
    for (let k = 0; k < reads.count; k++) {
      // within h sqrt 2 of the centre, a part curving down at most fall stands at most fall h^2 under its
      // plane, and one curving up at most rise at most rise h^2 over it
      const r = reads.reading(k);
      // no lower than this part's plane less its fall: at least so far over the point
      let v = boxLeast(wx, wz, h, r.y - r.fall * h * h - y, r.sx, r.sz, u);
      if (v > below) { below = v; under.x = u.x; under.z = u.z; }
      // some part, no higher than its plane plus its rise: at least so far under the point
      v = boxLeast(wx, wz, h, y - r.y - r.rise * h * h, -r.sx, -r.sz, u);
      if (v < above) { above = v; over.x = u.x; over.z = u.z; }
      for (let j = 0; j < k; j++) {
        v = this.blendLeast(r, reads.reading(j), wx, wz, h, y, u);
        if (v > below) { below = v; under.x = u.x; under.z = u.z; }
      }
    }
    // read last: it writes over the readings, top among them
    const least = below >= above ? under : over, qx = cx + least.x, qz = cz + least.z, there = this.reader.read(qx, qz, 0);
    this.consider(qx, there.y, qz, there.part, x, y, z);
    // the field point over the centre is over the square, as near as d: so no square's least is past it
    return Math.min(d, Math.sqrt(Math.max(below, above)));
  }

  /** Take the field point (px, py, pz), part p highest there, as the answer when it is nearer (x, y, z) than any yet. */
  private consider(px: number, py: number, pz: number, p: P | null, x: number, y: number, z: number): void {
    const d = Math.hypot(px - x, py - y, pz - z);
    if (d < this.best) { this.best = d; this.bx = px; this.by = py; this.bz = pz; this.bestPart = p; }
  }

  /**
   * The field is no lower than either of two parts' planes less their fall terms, so no lower than any
   * blend of them, l a + (1 - l) b for l in [0, 1]: boxLeast of a blend bounds the distance from the
   * point under it as each plane's does, and under the crease where the two cross, where each plane
   * alone runs on under the other part, the blend square to the way from the crease to the point bounds
   * it as near as the crease is. l is the blend whose unconstrained least, a(w)^2 / (1 + |g|^2) of the
   * blend's value a(w) at the point and its slope g, is largest: where its rate of change in l is 0,
   * held to [0, 1]. Any l bounds it.
   */
  private blendLeast(p: PartReading<P>, q: PartReading<P>, wx: number, wz: number, h: number, y: number, u: PlanOffset): number {
    // the two lower planes, a + g.u over the square, u from the centre
    const a2 = q.y - q.fall * h * h - y, a1 = p.y - p.fall * h * h - y;
    const g2x = q.sx, g2z = q.sz, dgx = p.sx - q.sx, dgz = p.sz - q.sz;
    // their values at the point's plan, and the change from the second's to the first's
    const v2 = a2 + g2x * wx + g2z * wz, dv = a1 + p.sx * wx + p.sz * wz - v2;
    const gd = g2x * dgx + g2z * dgz, dd = dgx * dgx + dgz * dgz, den = dv * gd - v2 * dd;
    const l = den === 0 ? 0.5 : Math.max(0, Math.min(1, (v2 * gd - dv * (1 + g2x * g2x + g2z * g2z)) / den));
    return boxLeast(wx, wz, h, a2 + l * (a1 - a2), g2x + l * dgx, g2z + l * dgz, u);
  }

  /**
   * Where one part is the field over a square holding every square kept, with a margin of h, and the
   * point's distance to that part has a single stationary point over it: the nearest is that point,
   * stepped to from the nearest read yet. True with out written when the steps settle within it.
   */
  private settle(x: number, y: number, z: number, h: number, out: FieldNearestHit): boolean {
    let lx = Infinity, hx = -Infinity, lz = Infinity, hz = -Infinity;
    for (let c = 0; c < this.kept.length; c += 2) {
      lx = Math.min(lx, held(this.kept[c], c, this.kept.length)); hx = Math.max(hx, held(this.kept[c], c, this.kept.length));
      lz = Math.min(lz, held(this.kept[c + 1], c + 1, this.kept.length)); hz = Math.max(hz, held(this.kept[c + 1], c + 1, this.kept.length));
    }
    const cx = (lx + hx) / 2, cz = (lz + hz) / 2, half = Math.max(hx - lx, hz - lz) / 2 + 2 * h, rad = half * Math.SQRT2;
    const top = this.reader.read(cx, cz, rad);
    // the highest and lowest a part may stand over the square, from its reading at the centre
    const highest = (r: PartReading<P>): number => r.y + Math.hypot(r.sx, r.sz) * rad + r.rise * half * half;
    const lowest = (r: PartReading<P>): number => r.y - Math.hypot(r.sx, r.sz) * rad - r.fall * half * half;
    for (let k = 0; k < this.reader.count; k++) {
      const r = this.reader.reading(k);
      if (r !== top && highest(r) >= lowest(top)) return false;
    }
    // half the distance squared to the part curves up, along every line across the ground, by 1 plus
    // the slope's share less (y - f) times the part's own curve: at least 1 - (y - f) rise over it,
    // and 1 - (f - y) fall under it
    if (Math.max(0, y - lowest(top)) * top.rise >= 1 || Math.max(0, highest(top) - y) * top.fall >= 1) return false;
    return this.step(top.part, x, y, z, cx, cz, half, out);
  }

  /** Part p's point over (qx, qz), its normal and the gap along it to (x, y, z) into out, and the plan step to the foot of the perpendicular on its tangent plane into s. */
  private foot(p: P | null, qx: number, qz: number, x: number, y: number, z: number, out: FieldNearestHit, s: { x: number; z: number }): void {
    const f = this.parts.partAt(p, qx, qz, this.slope), len = Math.hypot(f.sx, 1, f.sz);
    out.x = qx; out.y = f.y; out.z = qz; out.nx = -f.sx / len; out.ny = 1 / len; out.nz = -f.sz / len;
    out.gap = (x - qx) * out.nx + (y - f.y) * out.ny + (z - qz) * out.nz;
    s.x = x - out.nx * out.gap - qx; s.z = z - out.nz * out.gap - qz;
  }

  /**
   * From the nearest read yet, step on part p toward the foot of the perpendicular until a step is
   * shorter than PROJECTION_TOLERANCE, each step 1 / (1 - mu) of the way, where mu is the share of it
   * the step from its end takes on: where mu held along it, the steps would end there, ahead of the
   * step where they shrink (mu under 1) and back behind it where they grow (over 1). True with out
   * written when they settle within the square of half-width half round (cx, cz), where the part is
   * the field and the point's distance to it has its one stationary point; false when one leaves it
   * (a step of no finite length, at mu 1, too) or the search's steps leave it moving. A step out of
   * the square is no step toward the answer: the part may have other stationary points beyond it,
   * where it need not be the field (a crest a wave off).
   */
  private step(p: P | null, x: number, y: number, z: number, cx: number, cz: number, half: number, out: FieldNearestHit): boolean {
    const s = this.s, t = this.t;
    let qx = this.bx, qz = this.bz;
    this.foot(p, qx, qz, x, y, z, out, s);
    for (let k = 0; k < this.steps; k++) {
      const size = s.x * s.x + s.z * s.z;
      if (size <= PROJECTION_TOLERANCE * PROJECTION_TOLERANCE) return true;
      this.foot(p, qx + s.x, qz + s.z, x, y, z, this.probe, t);
      const a = 1 / (1 - (t.x * s.x + t.z * s.z) / size);
      qx += a * s.x; qz += a * s.z;
      if (!(Math.abs(qx - cx) <= half && Math.abs(qz - cz) <= half)) return false;
      this.foot(p, qx, qz, x, y, z, out, s);
    }
    return false;
  }

  /** The nearest field point read, into out: its normal the way from it to the point, out of the solid, or the highest part's where the point is on it. */
  private answer(x: number, y: number, z: number, sign: number, out: FieldNearestHit): FieldNearestHit {
    const d = this.best;
    out.x = this.bx; out.y = this.by; out.z = this.bz; out.gap = sign * d;
    if (d > 0) {
      out.nx = (sign * (x - this.bx)) / d; out.ny = (sign * (y - this.by)) / d; out.nz = (sign * (z - this.bz)) / d;
    } else {
      const f = this.parts.partAt(this.bestPart, x, z, this.slope), len = Math.hypot(f.sx, 1, f.sz);
      out.nx = -f.sx / len; out.ny = 1 / len; out.nz = -f.sz / len;
    }
    return out;
  }
}
