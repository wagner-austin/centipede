/**
 * Where a tree's bark meets the body field, on one of its triangles (board task 389b1076): of the
 * points of the triangle the field passes through, the one nearest a point. The bark nearest a point
 * may lie under the field, buried, where a scan's floor stands in the soil; what of that triangle is
 * exposed then begins at its seam, the curve where it crosses the field, and the nearest exposed point
 * of it is the seam's nearest (bark-nearest.ts, Surface.nearest).
 *
 * The search splits the triangle in four, again and again, and passes over a piece that cannot hold a
 * seam point nearer than SEAM_GAP short of the nearest found: one no nearer the point than that, or
 * one the field stands wholly over or under. That is read from every part of the field over the
 * piece (height-parts.ts), at its centre: the piece's height over a part's tangent plane there is
 * affine along it, so least and most at its corners, and within the piece's reach the part stands no
 * more than rise r^2 / 2 over that plane and fall r^2 / 2 under it. The field, the highest of the
 * parts, so stands no higher over a point of the piece than the highest of those planes plus its rise
 * term, and no lower than any one less its fall term. Where the field grazes the triangle, the pieces
 * these bounds keep narrow to a band as wide as the pieces themselves.
 *
 * In a piece whose corners or centre the field passes between, the seam point between two of them is
 * found by halving; a piece no wider than SEAM_TOLERANCE the bounds keep has the field passing within
 * them over every point of it, and its point nearest the point is taken as a seam point (so the search
 * may read a little nearer than the seam). The nearest seam point found is then slid along the seam, in
 * the triangle's plane, toward where the way to the point is square to it (at most SLIDE_STEPS steps,
 * each back onto the field along the field's rise in the plane, then along the seam's tangent: the
 * first to the foot of the perpendicular, the rest by the secant on how far off that foot each step
 * leaves it, until within SLIDE_SETTLED): where the field is smooth they settle on the seam's nearest
 * point, and their end is taken where it lies on the seam within the triangle and no more than SEAM_GAP
 * past the nearest found. The answer is a point of the triangle at the field within the bounds of a
 * piece SEAM_TOLERANCE wide, no farther than SEAM_GAP past the seam's nearest point.
 */
import * as THREE from "three";
import type { FieldSlope } from "./grid.js";
import { PartReader, type HeightParts } from "./height-parts.js";
import { held } from "./util.js";

/**
 * The world's field read from a tree's foot (TreeLayout.woodNearest): x and z from the foot, its
 * height from the foot too, its parts, slopes and curves the world's.
 */
export class FieldAtFoot<P> implements HeightParts<P> {
  private readonly world: HeightParts<P>;
  /** This field's reader, which the seam search reads it by. */
  readonly reader: PartReader<P>;
  private ox = 0;
  private oy = 0;
  private oz = 0;

  /**
   * Args:
   *   world (HeightParts<P>): the field in world coordinates.
   */
  constructor(world: HeightParts<P>) { this.world = world; this.reader = new PartReader(this); }

  /** This field's reader, the field read from the foot at world (ox, oy, oz). */
  foot(ox: number, oy: number, oz: number): PartReader<P> {
    this.ox = ox; this.oy = oy; this.oz = oz;
    return this.reader;
  }

  within(x: number, z: number, r: number, out: P[]): P[] { return this.world.within(x + this.ox, z + this.oz, r, out); }

  partAt(p: P | null, x: number, z: number, out: FieldSlope): FieldSlope {
    this.world.partAt(p, x + this.ox, z + this.oz, out);
    out.y -= this.oy;
    return out;
  }

  riseWithin(p: P | null, x: number, z: number, r: number): number { return this.world.riseWithin(p, x + this.ox, z + this.oz, r); }

  fallWithin(p: P | null, x: number, z: number, r: number): number { return this.world.fallWithin(p, x + this.ox, z + this.oz, r); }
}

/** How near two points the field passes between are halved to, and how wide a piece is split no further (units). */
export const SEAM_TOLERANCE = 1e-6;

/** How much nearer than the nearest seam point found a piece must be able to hold one to be searched (units). */
export const SEAM_GAP = 1e-5;

/** The slide's most steps from the nearest seam point found toward the seam's nearest. */
export const SLIDE_STEPS = 16;

/** How near the foot of the perpendicular the slide must come to stop (units): far under SEAM_TOLERANCE. */
export const SLIDE_SETTLED = 1e-12;

/** The corner pairs the field may pass between: the three sides, and each corner to the centre (6). */
const PAIRS = [[0, 1], [1, 2], [2, 0], [0, 6], [1, 6], [2, 6]] as const;
/** Each side's midpoint, 3 to 5, and the corners of the side it halves. */
const MIDPOINTS = [[3, 0, 1], [4, 1, 2], [5, 2, 0]] as const;
/** The four pieces the midpoints cut, as points of the piece in hand. */
const PIECES = [[0, 3, 5], [3, 1, 4], [5, 4, 2], [3, 4, 5]] as const;
/** What the stack holds for each piece: its three corners and their three heights over the field. */
const ENTRY = 12;

const _tri = new THREE.Triangle(), _whole = new THREE.Triangle(), _p = new THREE.Vector3(), _q = new THREE.Vector3(), _seg = new THREE.Line3();
const _lo = new THREE.Vector3(), _hi = new THREE.Vector3(), _mid = new THREE.Vector3();
const _n = new THREE.Vector3(), _rise = new THREE.Vector3(), _along = new THREE.Vector3(), _on = new THREE.Vector3();
/** The pieces still to search, ENTRY numbers each. */
const _stack: number[] = [];
/** The piece in hand's points: its corners 0 to 2, its sides' midpoints 3 to 5 and its centre 6; and their heights over the field. */
const _c = new Float64Array(21), _g = new Float64Array(7);
/** Child pieces kept from a split, sorted farthest-first so the nearest child is popped next. */
const _childDist = [0, 0, 0, 0], _childOrder = [0, 1, 2, 3];
/** Clipped piece polygon buffers (grown on demand, flat xyz triples) for seam-slab pruning. */
let _polyA = new Float64Array(9), _polyB = new Float64Array(9);
const _clipTri = new THREE.Triangle(), _slideOut = new THREE.Vector3();

/** (x, y, z)'s height over the field: negative under it. */
const over = <P>(f: PartReader<P>, x: number, y: number, z: number): number => y - f.read(x, z, 0).y;

/** Point i of the piece in hand into v. */
const point = (i: number, v: THREE.Vector3): THREE.Vector3 => v.fromArray(_c, i * 3);

/** Clip the n-vertex polygon in src to sign * (y - (py + sx*(x - mx) + sz*(z - mz))) >= bound, writing dst. */
function clipHalfSpace(
  src: Float64Array, n: number, dst: Float64Array,
  mx: number, mz: number, py: number, sx: number, sz: number, sign: number, bound: number,
): number {
  let out = 0;
  const evalAt = (idx: number): number => {
    const o = idx * 3;
    const x = held(src[o], o, src.length), y = held(src[o + 1], o + 1, src.length), z = held(src[o + 2], o + 2, src.length);
    return sign * (y - (py + sx * (x - mx) + sz * (z - mz))) - bound;
  };
  let prev = n - 1, prevVal = evalAt(prev);
  for (let cur = 0; cur < n; cur++) {
    const curVal = evalAt(cur);
    if ((prevVal >= 0) !== (curVal >= 0)) {
      const t = prevVal / (prevVal - curVal), po = prev * 3, co = cur * 3, oo = out * 3;
      dst[oo] = held(src[po], po, src.length) + t * (held(src[co], co, src.length) - held(src[po], po, src.length));
      dst[oo + 1] = held(src[po + 1], po + 1, src.length) + t * (held(src[co + 1], co + 1, src.length) - held(src[po + 1], po + 1, src.length));
      dst[oo + 2] = held(src[po + 2], po + 2, src.length) + t * (held(src[co + 2], co + 2, src.length) - held(src[po + 2], po + 2, src.length));
      out++;
    }
    if (curVal >= 0) {
      const co = cur * 3, oo = out * 3;
      dst[oo] = held(src[co], co, src.length);
      dst[oo + 1] = held(src[co + 1], co + 1, src.length);
      dst[oo + 2] = held(src[co + 2], co + 2, src.length);
      out++;
    }
    prev = cur; prevVal = curVal;
  }
  return out;
}

/**
 * Exact lower bound on the distance from _p to any seam point in the piece in hand, using the
 * field parts just read by mayCross: every seam point satisfies e_k(q) >= -fall_k r^2 / 2 for each
 * part k, and when one part covers the piece also e_0(q) <= rise_0 r^2 / 2. Clipping the piece to
 * that O(r^2)-thick slab prunes pieces buried under the seam quadratically rather than at SEAM_TOLERANCE.
 */
function slabDist<P>(f: PartReader<P>, r: number): number {
  const need = (3 + f.count + 1) * 3;
  if (_polyA.length < need) { _polyA = new Float64Array(need); _polyB = new Float64Array(need); }
  let src = _polyA, dst = _polyB, n = 3;
  for (let i = 0; i < 9; i++) src[i] = held(_c[i], i, _c.length);
  const halfR2 = 0.5 * r * r;
  for (let k = 0; k < f.count; k++) {
    const part = f.reading(k);
    n = clipHalfSpace(src, n, dst, _mid.x, _mid.z, part.y, part.sx, part.sz, 1, -part.fall * halfR2);
    if (n === 0) return Infinity;
    const tmp = src; src = dst; dst = tmp;
  }
  if (f.count === 1) {
    const part = f.reading(0);
    n = clipHalfSpace(src, n, dst, _mid.x, _mid.z, part.y, part.sx, part.sz, -1, -part.rise * halfR2);
    src = dst;
  }
  if (n < 3) {
    _seg.start.fromArray(src, 0);
    _seg.end.fromArray(src, (n - 1) * 3);
    return _seg.closestPointToPoint(_p, true, _q).distanceTo(_p);
  }
  let best = Infinity;
  _clipTri.a.fromArray(src, 0);
  for (let i = 1; i + 1 < n; i++) {
    _clipTri.b.fromArray(src, i * 3);
    _clipTri.c.fromArray(src, (i + 1) * 3);
    const d = _clipTri.closestPointToPoint(_p, _q).distanceTo(_p);
    if (d < best) best = d;
  }
  return best;
}

/**
 * Whether the field may pass through the piece in hand, read over its reach r round its centre
 * (_mid): no part's bounds put the field wholly under it or wholly over it (the module's docstring).
 * Its centre's height over the field into _g[6].
 */
function mayCross<P>(f: PartReader<P>, r: number): boolean {
  const top = f.read(_mid.x, _mid.z, r);
  _g[6] = _mid.y - top.y;
  // the least the piece may stand over the field, and the most
  let least = Infinity, most = Infinity;
  for (let k = 0; k < f.count; k++) {
    const part = f.reading(k);
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < 3; i++) {
      const e = held(_c[i * 3 + 1], i * 3 + 1, _c.length) - (part.y + part.sx * (held(_c[i * 3], i * 3, _c.length) - _mid.x) + part.sz * (held(_c[i * 3 + 2], i * 3 + 2, _c.length) - _mid.z));
      lo = Math.min(lo, e); hi = Math.max(hi, e);
    }
    least = Math.min(least, lo - (part.rise * r * r) / 2);
    most = Math.min(most, hi + (part.fall * r * r) / 2);
  }
  return least <= 0 && most >= 0;
}

/**
 * The seam point between points i and j of the piece in hand, at heights over the field of opposite
 * signs or either at 0: halved until the two ends are no more than SEAM_TOLERANCE apart, the end over
 * the field or on it taken, into _q. Its distance from _p.
 */
function between<P>(f: PartReader<P>, i: number, j: number): number {
  const under = held(_g[i], i, _g.length) <= 0 ? i : j;
  point(under, _lo); point(under === i ? j : i, _hi);
  // the field passes between _lo, at or under it, and _hi
  if (held(_g[under], under, _g.length) === 0) return _q.copy(_lo).distanceTo(_p);
  while (_lo.distanceTo(_hi) > SEAM_TOLERANCE) {
    _mid.addVectors(_lo, _hi).multiplyScalar(0.5);
    if (over(f, _mid.x, _mid.y, _mid.z) <= 0) _lo.copy(_mid); else _hi.copy(_mid);
  }
  return _q.copy(_hi).distanceTo(_p);
}

/**
 * q moved back onto the field along the field's rise in the plane whose normal is _n: one step of
 * Newton's along the height over the field, whose rate there it reads; that rise into _rise. How far
 * it moved q.
 */
function ontoField<P>(f: PartReader<P>, q: THREE.Vector3): number {
  const top = f.read(q.x, q.z, 0), g = q.y - top.y;
  // the height over the field rises along (-sx, 1, -sz); in the plane, along that less its part along _n
  _rise.set(-top.sx, 1, -top.sz);
  _rise.addScaledVector(_n, -_rise.dot(_n));
  const rate = _rise.length();
  q.addScaledVector(_rise, -g / (rate * rate));
  return Math.abs(g) / rate;
}

/**
 * The seam point of the triangle (a, b, c) nearest (px, py, pz), if one is nearer than `within`: of
 * the points where the field passes through the triangle.
 *
 * Args:
 *   a, b, c (THREE.Vector3): the triangle's corners.
 *   px, py, pz (number): the point.
 *   f (PartReader<P>): the field, read where the triangle and the point are.
 *   within (number): how near a seam point must be to answer (units).
 *   out (THREE.Vector3): the seam point, written where one answers.
 *
 * Returns:
 *   number: how far the seam point written is from the point; `within` where none nearer is found,
 *   and out is not written.
 */
export function seamNearest<P>(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, px: number, py: number, pz: number, f: PartReader<P>, within: number, out: THREE.Vector3): number {
  _p.set(px, py, pz);
  let best = within, found = false, slid = false;
  _stack.length = 0;
  _stack.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z, over(f, a.x, a.y, a.z), over(f, b.x, b.y, b.z), over(f, c.x, c.y, c.z));
  while (_stack.length > 0) {
    const base = _stack.length - ENTRY;
    for (let k = 0; k < 9; k++) _c[k] = held(_stack[base + k], base + k, _stack.length);
    for (let k = 0; k < 3; k++) _g[k] = held(_stack[base + 9 + k], base + 9 + k, _stack.length);
    _stack.length = base;
    _tri.set(point(0, _tri.a), point(1, _tri.b), point(2, _tri.c));
    // no seam point of the piece is nearer than the piece
    const cut = found ? best - SEAM_GAP : best;
    if (_tri.closestPointToPoint(_p, _q).distanceTo(_p) >= cut) continue;
    _tri.getMidpoint(_mid).toArray(_c, 18);
    const reach = Math.max(_mid.distanceTo(_tri.a), _mid.distanceTo(_tri.b), _mid.distanceTo(_tri.c));
    if (!mayCross(f, reach)) continue;
    if (slabDist(f, reach) >= cut) continue;
    // where the field passes between two corners, or a corner and the centre, the seam point there
    for (const [i, j] of PAIRS) {
      // by their signs: a product of two heights some 1e-160 would round to 0
      if (Math.sign(held(_g[i], i, _g.length)) * Math.sign(held(_g[j], j, _g.length)) > 0) continue;
      _seg.set(point(i, _seg.start), point(j, _seg.end));
      if (_seg.closestPointToPoint(_p, true, _q).distanceTo(_p) >= (found ? best - SEAM_GAP : best)) continue;
      const d = between(f, i, j);
      if (d < best) { best = d; found = true; out.copy(_q); }
    }
    if (!slid && found) {
      _slideOut.copy(out);
      const d = slide(a, b, c, f, best, _slideOut);
      if (d < best) { best = d; out.copy(_slideOut); }
      slid = true;
    }
    if (reach <= SEAM_TOLERANCE) {
      // no wider than the tolerance, with the field passing within its bounds: its nearest point
      // answers, nearer than best by SEAM_GAP and no farther than any point of it the halving found
      best = _tri.closestPointToPoint(_p, _q).distanceTo(_p);
      found = true;
      out.copy(_q);
      continue;
    }
    for (const [m, i, j] of MIDPOINTS) {
      for (let k = 0; k < 3; k++) _c[m * 3 + k] = (held(_c[i * 3 + k], i * 3 + k, _c.length) + held(_c[j * 3 + k], j * 3 + k, _c.length)) / 2;
      _g[m] = over(f, held(_c[m * 3], m * 3, _c.length), held(_c[m * 3 + 1], m * 3 + 1, _c.length), held(_c[m * 3 + 2], m * 3 + 2, _c.length));
    }
    let kept = 0;
    const childCut = found ? best - SEAM_GAP : best;
    for (let p = 0; p < PIECES.length; p++) {
      const piece = held(PIECES[p], p, PIECES.length);
      _tri.set(point(piece[0], _tri.a), point(piece[1], _tri.b), point(piece[2], _tri.c));
      const d = _tri.closestPointToPoint(_p, _q).distanceTo(_p);
      if (d >= childCut) continue;
      // insert descending so the nearest piece sits on top of the stack and tightens best first
      let slot = kept++;
      for (; slot > 0; slot--) {
        const prev = slot - 1, far = held(_childDist[prev], prev, _childDist.length);
        if (d <= far) break;
        _childDist[slot] = far;
        _childOrder[slot] = held(_childOrder[prev], prev, _childOrder.length);
      }
      _childDist[slot] = d;
      _childOrder[slot] = p;
    }
    for (let q = 0; q < kept; q++) {
      const idx = held(_childOrder[q], q, _childOrder.length), piece = held(PIECES[idx], idx, PIECES.length);
      for (const k of piece) _stack.push(held(_c[k * 3], k * 3, _c.length), held(_c[k * 3 + 1], k * 3 + 1, _c.length), held(_c[k * 3 + 2], k * 3 + 2, _c.length));
      for (const k of piece) _stack.push(held(_g[k], k, _g.length));
    }
  }
  return best < within ? slide(a, b, c, f, best, out) : best;
}

/**
 * From the seam point found nearest, `from` away, the slide along the seam (the module's docstring):
 * its end taken into out where it lies on the seam, within the triangle, and no more than SEAM_GAP
 * past from. How far the seam point in out is.
 */
function slide<P>(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, f: PartReader<P>, from: number, out: THREE.Vector3): number {
  _whole.set(a, b, c);
  _whole.getNormal(_n);
  _on.copy(out);
  let last = 0, step = 0;
  for (let k = 0; k < SLIDE_STEPS; k++) {
    ontoField(f, _on);
    // the seam's tangent in the plane: square to the plane's normal and to the field's rise in it
    _along.crossVectors(_n, _rise).normalize();
    // how far along the seam the foot of the perpendicular from the point lies: 0 where the way to
    // the point is square to the seam
    const off = _along.dot(_q.subVectors(_p, _on));
    if (Math.abs(off) <= SLIDE_SETTLED) break;
    // the first step to that foot; then the secant's, from how much the last step changed it
    step = k === 0 ? off : (step * off) / (last - off);
    last = off;
    _on.addScaledVector(_along, step);
  }
  // on the seam as near as the halving finds it: Newton's last step back onto the field that short.
  // Its height over the field alone would not say: where the field grazes the plane, a point a hair's
  // height off it may lie far off the seam
  const seam = ontoField(f, _on) <= SEAM_TOLERANCE;
  const d = _on.distanceTo(_p);
  // and within the triangle as near
  const inside = _whole.closestPointToPoint(_on, _q).distanceTo(_on) <= SEAM_TOLERANCE;
  // the search's nearest may read nearer than the seam itself (a small piece's point off it): the
  // slide's end, on the seam, is taken unless it is more than SEAM_GAP farther
  if (!(seam && inside && d <= from + SEAM_GAP)) return from;
  out.copy(_on);
  return d;
}
