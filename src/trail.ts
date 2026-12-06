/**
 * The head's path. Every body segment rides this path a fixed arc length behind the head, which is
 * how a real centipede's body follows its head ("follow the leader"). The path lies on the exposed
 * surface the body rides (Surface.nearest: the stones' smoothed field over the soil, and the trees'
 * bark at any slope), each point with the surface's way out there, and its arc length is measured
 * along the line the centres of the balls that set its points down run, the body's own height,
 * PATH_LIFT, out from it. The body rides that line, and its segments are jointed along it SPACING
 * apart in a straight line (layJoints), so the drawn segments stay SPACING apart over a slope, a
 * ripple, a lip or a trunk's foot alike (board task 389b1076, tests/browser/climb-floor-spacing.test.ts
 * and climb-trunk-spacing.test.ts). The head carries a forward along the surface, carried over each
 * change of the surface's way out by the least rotation between them (parallel transport), so the
 * path runs on from the floor up a trunk and back down the same way.
 */
import * as THREE from "three";
import { BODY_H, HEAD_TO_SEG0, SEGMENTS, SPACING, segS } from "./dimensions.js";
import { SurfaceKind, newSurfaceHit, type SurfaceHit } from "./surface.js";
import { firstAtLeast, held, smoothstep } from "./util.js";

/** How far apart the path's points are laid, as the balls that set them down are. */
export const STEP = 0.03;
/** The body length of one wave of the sideways undulation (Trail.lateral). */
export const UNDULATION_WAVELENGTH = 2.9;
/** The sideways undulation's amplitude a body walking at v eases to (Trail.undA): none to 1.4, the whole 0.045 from 3.2. */
export const swayAt = (v: number): number => 0.045 * smoothstep(1.4, 3.2, v);
const MAX_POINTS = 460;
/**
 * How far from the surface a point the path is set down from may lie: a head moves some 0.05 a frame
 * and a point laid behind it STEP along a chord, so a point farther off than this is a fault, and
 * Surface.nearest refuses it as SURFACE_NONE.
 */
export const PATH_REACH = 1;
/**
 * The path is where a ball this big rolls on the surface: a point of it is set down where the ball,
 * centred this far out from where the point is wanted along the way out there, touches the surface.
 * The way out Surface.nearest gives is the direction from the surface to the point asked about; asked
 * about a point on a face (a step along it lands float noise off it), that direction is the noise's.
 * Asked about the ball's centre, it is the face's own on a face, and round a lip the direction from
 * the edge, between the faces, so the forward is carried round the lip; in a corner the ball touches
 * the wall ahead before the floor under it, so it rolls up it. Corners are rounded to the ball. The
 * ball is as big as the body is high, so its centre is where the body rides: the line of centres runs
 * on unbroken over the trunk's foot, where the points it sets down jump from soil to bark, and over
 * each edge of the bark's facets, where the way out turns at once; a point BODY_H out along each
 * point's own way out would jump there.
 */
export const PATH_LIFT = BODY_H;
/**
 * The body's frame is set on the surface's way out averaged over this far either side along the path,
 * as its pitch and roll were read across 0.3 and 0.5 of the body field: the bark answers from its
 * mesh's faces, whose way out turns at each edge, and a body set on one point's would jolt there.
 */
const FRAME_SPAN = 0.15;
/**
 * The threat posture curls the front of the body up off the ground: the bend starts REAR_PIVOT back
 * along the body and steepens toward the head, which ends REAR_ANGLE above level (the front half of
 * the body in the air). The body bends rather than stretches: each raised segment keeps its arc
 * length, so the raised part draws back over the path.
 */
export const REAR_PIVOT = 2.1;
export const REAR_ANGLE = 1.35;
const REAR_SAMPLES = 64;

/** A point on the ground plane. */
export interface Point2 { x: number; z: number }

/** A point in the world. */
export interface Point3 { x: number; y: number; z: number }

/** A point on the path, the unit way out of the surface there, and what the surface is. */
export interface PathPoint extends Point3 { nx: number; ny: number; nz: number; kind: SurfaceKind }

/**
 * A body pose: where it is, and its frame, each a unit vector: forward along the body, up out of the
 * surface it rides (turned with the curl), and right, up x forward.
 */
export interface Pose {
  x: number; y: number; z: number;
  readonly fwd: THREE.Vector3; readonly up: THREE.Vector3; readonly right: THREE.Vector3;
  /** The way out of the surface under the pose: up as it is before the curl tilts the body nose up. */
  readonly ground: THREE.Vector3;
}

/** What the path lies on: the exposed surface nearest a point (Surface.nearest). */
export interface PathSurface {
  nearest(x: number, y: number, z: number, reach: number, out: SurfaceHit): SurfaceHit;
}

/** Where a body arc length sits in the curl: the path arc length under it, its lift and nose-up angle. */
interface CurlPoint { along: number; lift: number; angle: number }

interface CurlTable {
  rear: number;
  readonly along: Float64Array;
  readonly lift: Float64Array;
  readonly angle: Float64Array;
}

/** A fresh path point at the origin, on level ground. */
export const newPathPoint = (): PathPoint => ({ x: 0, y: 0, z: 0, nx: 0, ny: 1, nz: 0, kind: SurfaceKind.Soil });

/** A fresh pose at the origin, facing +z on level ground. */
export const newPose = (): Pose => ({
  x: 0, y: 0, z: 0, fwd: new THREE.Vector3(0, 0, 1), up: new THREE.Vector3(0, 1, 0), right: new THREE.Vector3(1, 0, 0), ground: new THREE.Vector3(0, 1, 0),
});

export class Trail {
  private readonly surface: PathSurface;
  private readonly hit = newSurfaceHit();
  /** 0..1: how far into the defensive posture. */
  rear = 0;
  readonly head: PathPoint = newPathPoint();
  /** The head's forward: a unit vector along the surface, square to the head's way out. */
  readonly fwd = new THREE.Vector3();
  private readonly pts: PathPoint[] = [];
  private readonly cum = new Float64Array(MAX_POINTS);
  /** The path's arc length under each joint: the head's, then each segment's (layJoints). */
  private readonly joints = new Float64Array(SEGMENTS + 1);
  /** Lateral undulation amplitude (grows with speed). */
  undA = 0;
  undPhase = 0;
  /** The curl, tabulated from the head (index 0) back to the pivot. */
  private readonly curl: CurlTable = { rear: -1, along: new Float64Array(REAR_SAMPLES + 1),
    lift: new Float64Array(REAR_SAMPLES + 1), angle: new Float64Array(REAR_SAMPLES + 1) };

  /**
   * A path running straight back from a head set down on the surface nearest (x, y, z), facing
   * `heading` in plan: each point a STEP back from the one before along the head's backward, set down
   * on the surface nearest there.
   *
   * Args:
   *   head (Point3): where the head is set down from.
   *   heading (number): the head's heading (0 faces +z).
   *   surface (PathSurface): what the body rides on.
   *
   * Raises:
   *   Error: SURFACE_NONE where no surface lies within PATH_REACH of the head or of a point laid behind it.
   */
  constructor(head: Point3, heading: number, surface: PathSurface) {
    this.surface = surface;
    this.place(head, heading);
  }

  /** Lay a fresh straight path behind `head` facing `heading`, resetting rear and undulation state. */
  place(head: Point3, heading: number): void {
    this.rear = 0;
    this.undA = 0;
    this.undPhase = 0;
    this.curl.rear = -1;
    this.pts.length = 0;
    // the head is set down by a ball over it, which gives the way out there, then by one out from it
    // along that way out, so on a face it lies at its own foot
    this.setDown(_at.set(head.x, head.y + PATH_LIFT, head.z), this.head);
    this.setDown(_at.set(head.x, head.y, head.z).addScaledVector(normalOf(this.head, _out), PATH_LIFT), this.head);
    this.face(heading);
    const f = this.fwd;
    for (let k = 0, prev: PathPoint = this.head; k < MAX_POINTS; k++) {
      prev = this.setDown(centreOf(prev, _at).addScaledVector(f, -STEP), newPathPoint());
      this.pts.push(prev);
    }
    this.recompute();
  }

  /**
   * Where the body rides over the head: the centre of the ball that set it down (centreOf). How far
   * it moves is how far the body travels: over a lip the head stays on the edge while this goes on
   * round it.
   *
   * Args:
   *   out (THREE.Vector3): written and returned.
   *
   * Returns:
   *   THREE.Vector3: out.
   */
  overHead(out: THREE.Vector3): THREE.Vector3 { return centreOf(this.head, out); }

  /** The head's heading in plan: the angle of its forward from +z toward +x. */
  get heading(): number { return Math.atan2(this.fwd.x, this.fwd.z); }

  /**
   * Turn the head's forward about the surface's way out under it, keeping it along the surface: on
   * level ground a turn of `by` adds `by` to the heading, and on a trunk it bends the path round it.
   *
   * Args:
   *   by (number): radians, positive turning forward toward right, as a heading increase does on level
   *     ground (from +z toward +x).
   */
  turn(by: number): void {
    const h = this.head;
    this.fwd.applyAxisAngle(_now.set(h.nx, h.ny, h.nz), by);
  }

  /**
   * Face the head's forward to heading h in plan, along the surface: the plan direction tilted into the
   * surface's tangent plane.
   *
   * Raises:
   *   Error: PATH_HEADING_ALONG_NORMAL where the surface's way out is level and faces along h, so no
   *     forward along the surface has that heading.
   */
  private face(h: number): void {
    const n = this.head;
    this.fwd.set(Math.sin(h), 0, Math.cos(h));
    const along = this.fwd.x * n.nx + this.fwd.z * n.nz;
    this.fwd.x -= n.nx * along; this.fwd.y -= n.ny * along; this.fwd.z -= n.nz * along;
    const len = this.fwd.length();
    if (!(len > 1e-9)) throw new Error(`PATH_HEADING_ALONG_NORMAL: heading ${h} faces along the surface's way out (${n.nx}, ${n.ny}, ${n.nz})`);
    this.fwd.divideScalar(len);
  }

  /**
   * Set a path point down where the ball centred at c touches the surface nearest it (Surface.nearest
   * within PATH_REACH), with the way out there, from that touch toward the centre. On a face the touch
   * is the centre's foot; a ball moved on into a wall touches the wall, and one moved on past a lip
   * touches the edge, the way out then between the faces, so the forward is carried round.
   *
   * Args:
   *   c (THREE.Vector3): the ball's centre.
   *   out (PathPoint): written and returned.
   *
   * Returns:
   *   PathPoint: out.
   *
   * Raises:
   *   Error: SURFACE_NONE where no surface lies within PATH_REACH of the ball's centre.
   */
  private setDown(c: THREE.Vector3, out: PathPoint): PathPoint {
    const s = this.surface.nearest(c.x, c.y, c.z, PATH_REACH, this.hit);
    out.x = s.x; out.y = s.y; out.z = s.z; out.nx = s.nx; out.ny = s.ny; out.nz = s.nz; out.kind = s.kind;
    return out;
  }

  /**
   * The curl table for the current posture, rebuilt when it has changed: integrated from the pivot
   * toward the head, each step of body length going cos(angle) along the path and sin(angle) up.
   */
  private curlTable(): CurlTable {
    const c = this.curl;
    if (c.rear === this.rear) return c;
    c.rear = this.rear;
    const r = this.rear * this.rear * (3 - 2 * this.rear);
    const ds = REAR_PIVOT / REAR_SAMPLES;
    const angleAt = (s: number): number => r * REAR_ANGLE * smoothstep(0, 1, 1 - s / REAR_PIVOT);
    c.along[REAR_SAMPLES] = REAR_PIVOT; c.lift[REAR_SAMPLES] = 0; c.angle[REAR_SAMPLES] = 0;
    for (let k = REAR_SAMPLES - 1; k >= 0; k--) {
      const a = angleAt((k + 0.5) * ds), next = k + 1;
      c.along[k] = held(c.along[next], next, c.along.length) - Math.cos(a) * ds;
      c.lift[k] = held(c.lift[next], next, c.lift.length) + Math.sin(a) * ds;
      c.angle[k] = angleAt(k * ds);
    }
    return c;
  }

  /**
   * Where body arc length s sits in the curl. Behind the pivot, or standing, the body lies on its path.
   *
   * Args:
   *   s (number): arc length behind the head (negative is ahead of it).
   *   out (CurlPoint): written and returned.
   *
   * Returns:
   *   CurlPoint: out.
   */
  private curlAt(s: number, out: CurlPoint): CurlPoint {
    if (this.rear <= 0 || s >= REAR_PIVOT) { out.along = s; out.lift = 0; out.angle = 0; return out; }
    const c = this.curlTable();
    if (s <= 0) {
      // ahead of the head (sampling for the head's own tangent): straight on along the last angle
      out.angle = held(c.angle[0], 0, c.angle.length);
      out.along = held(c.along[0], 0, c.along.length) + s * Math.cos(out.angle);
      out.lift = held(c.lift[0], 0, c.lift.length) - s * Math.sin(out.angle);
      return out;
    }
    // s is under REAR_PIVOT, so f is under REAR_SAMPLES, and the sample after k is in the table
    const f = (s / REAR_PIVOT) * REAR_SAMPLES, k = Math.floor(f), w = f - k, next = k + 1;
    const mix = (t: Float64Array): number => {
      const a = held(t[k], k, t.length);
      return a + (held(t[next], next, t.length) - a) * w;
    };
    out.along = mix(c.along);
    out.lift = mix(c.lift);
    out.angle = mix(c.angle);
    return out;
  }

  /**
   * Move the head to p, set down by the ball centred PATH_LIFT out from p along the head's way out,
   * carry its forward over to the way out there, and lay down evenly spaced points behind it.
   *
   * Args:
   *   p (Point3): where the head steps to.
   *
   * Raises:
   *   Error: SURFACE_NONE where no surface lies within PATH_REACH of a ball's centre.
   */
  advance(p: Point3): void {
    const h = this.head;
    normalOf(h, _was);
    this.setDown(_at.set(p.x, p.y, p.z).addScaledVector(_was, PATH_LIFT), h);
    // the forward is carried by the least rotation taking the old way out to the new, then squared to it
    this.fwd.applyQuaternion(_carry.setFromUnitVectors(_was, normalOf(h, _now)));
    this.fwd.addScaledVector(_now, -this.fwd.dot(_now)).normalize();
    // until the ball over the head is within STEP of the ball over the newest point, a ball STEP along
    // the line between them sets a point down. The balls' centres keep PATH_LIFT off the surface, so run
    // on unbroken round every corner, where the points they set down jump from floor to wall; the gap is
    // measured afresh each time, since setting a ball down moves it off the line
    centreOf(h, _ahead);
    for (let first = held(this.pts[0], 0, this.pts.length); ;) {
      centreOf(first, _at);
      const d = _at.distanceTo(_ahead);
      if (d <= STEP) break;
      first = this.setDown(_at.lerp(_ahead, STEP / d), newPathPoint());
      this.pts.unshift(first);
    }
    if (this.pts.length > MAX_POINTS) this.pts.length = MAX_POINTS;
    this.recompute();
  }

  /**
   * Move the head and every point by (dx, dz): the world wrapped round under the centipede.
   *
   * Args:
   *   dx (number): along x.
   *   dz (number): along z.
   */
  shift(dx: number, dz: number): void {
    this.head.x += dx; this.head.z += dz;
    for (const p of this.pts) { p.x += dx; p.z += dz; }
  }

  /**
   * Each point's arc length behind the head, along the line of the balls' centres (centreOf), and the
   * body's joints laid on that line (layJoints).
   *
   * Raises:
   *   Error: TRAIL_JOINT_UNREACHED from layJoints.
   */
  private recompute(): void {
    centreOf(this.head, _vb);
    let acc = 0;
    for (let k = 0; k < this.pts.length; k++) {
      _va.copy(_vb);
      centreOf(held(this.pts[k], k, this.pts.length), _vb);
      acc += _va.distanceTo(_vb);
      this.cum[k] = acc;
    }
    this.layJoints();
  }

  /** The body's line's vertex j into out (centreOf), and the path's arc length there: the head's at j = -1, then each point's. */
  private vertex(j: number, out: THREE.Vector3): number {
    if (j < 0) { centreOf(this.head, out); return 0; }
    centreOf(held(this.pts[j], j, this.pts.length), out);
    return held(this.cum[j], j, this.cum.length);
  }

  /**
   * Lay the body's joints along the line it rides, the balls' centres (centreOf; between two points
   * the path's and the way out's mix, so the line runs straight between theirs): the head at arc 0,
   * then each segment at the first point back along the line that lies its body length from the joint
   * before in a straight line, as the path's arc length under it. The segments are rigid, so where the
   * line turns they cut across it as a body does: in a trunk's foot and over a crest or a hollow they
   * stay their length apart rather than bunching or stretching round it. The search runs only over the
   * points the path holds, each chord once.
   *
   * Raises:
   *   Error: TRAIL_JOINT_UNREACHED when no point of the line the path holds lies a segment's length
   *     from the joint before: a path shorter than the body, or one curled tighter round than its
   *     segments are long.
   */
  private layJoints(): void {
    const n = this.pts.length, joints = this.joints;
    let j = -1;
    joints[0] = 0;
    this.vertex(-1, _joint);
    for (let k = 1; k <= SEGMENTS; k++) {
      const d = jointBody(k) - jointBody(k - 1);
      // the first chord whose far end lies d or more from the last joint
      for (; ; j++) {
        if (j === n - 1) {
          throw new Error(`TRAIL_JOINT_UNREACHED: joint ${String(k)} lies ${String(d)} from joint ${String(k - 1)}, and no point of the path's ${String(held(this.cum[n - 1], n - 1, this.cum.length))} behind the head lies that far from it`);
        }
        this.vertex(j + 1, _vb);
        if (_vb.distanceTo(_joint) >= d) break;
      }
      const a0 = this.vertex(j, _va), a1 = this.vertex(j + 1, _vb);
      // where along it the point d from the last joint lies: the larger root of
      // |va - joint + u (vb - va)| = d, past the last joint where it lies on this chord too
      _vd.subVectors(_vb, _va);
      _ve.subVectors(_va, _joint);
      const qa = _vd.lengthSq(), qb = _ve.dot(_vd), qc = _ve.lengthSq() - d * d;
      const u = (-qb + Math.sqrt(qb * qb - qa * qc)) / qa;
      joints[k] = a0 + u * (a1 - a0);
      _joint.copy(_va).addScaledVector(_vd, u);
    }
  }

  /** The path's arc length under body length s behind the head: through the joints, 1:1 ahead of the head and past the last. */
  private pathArc(s: number): number {
    if (s <= 0) return s;
    const k = Math.min(SEGMENTS, s < HEAD_TO_SEG0 ? 1 : Math.floor((s - HEAD_TO_SEG0) / SPACING) + 2);
    const s0 = jointBody(k - 1), s1 = jointBody(k), a0 = held(this.joints[k - 1], k - 1, this.joints.length), a1 = held(this.joints[k], k, this.joints.length);
    return s >= s1 ? a1 + (s - s1) : a0 + ((s - s0) / (s1 - s0)) * (a1 - a0);
  }

  /**
   * The point of the path at arc length s behind the head, with the way out there (between two points,
   * theirs mixed as it lies between them, so of unit length only at a point) and the nearer one's kind.
   *
   * Args:
   *   s (number): arc length; negative goes on ahead of the head along its forward, past the end holds
   *     the last point.
   *   out (PathPoint): written and returned.
   *
   * Returns:
   *   PathPoint: out.
   */
  point(s: number, out: PathPoint): PathPoint {
    const h = this.head;
    if (s <= 0) {
      out.x = h.x - this.fwd.x * s; out.y = h.y - this.fwd.y * s; out.z = h.z - this.fwd.z * s;
      out.nx = h.nx; out.ny = h.ny; out.nz = h.nz; out.kind = h.kind;
      return out;
    }
    const cum = this.cum, n = this.pts.length;
    if (s >= held(cum[n - 1], n - 1, cum.length)) return Object.assign(out, held(this.pts[n - 1], n - 1, this.pts.length));
    const lo = firstAtLeast(cum, n, s);
    const prev = lo === 0 ? h : held(this.pts[lo - 1], lo - 1, this.pts.length);
    const s0 = lo === 0 ? 0 : held(cum[lo - 1], lo - 1, cum.length);
    const f = (s - s0) / (held(cum[lo], lo, cum.length) - s0);
    const p = held(this.pts[lo], lo, this.pts.length);
    out.x = prev.x + (p.x - prev.x) * f;
    out.y = prev.y + (p.y - prev.y) * f;
    out.z = prev.z + (p.z - prev.z) * f;
    out.nx = prev.nx + (p.nx - prev.nx) * f;
    out.ny = prev.ny + (p.ny - prev.ny) * f;
    out.nz = prev.nz + (p.nz - prev.nz) * f;
    out.kind = f < 0.5 ? prev.kind : p.kind;
    return out;
  }

  /** The sideways undulation at arc length s. */
  lateral(s: number): number { return this.undA * Math.sin((2 * Math.PI * s) / UNDULATION_WAVELENGTH - this.undPhase); }

  /** How far the front of the body is raised off the ground at arc length s (the threat posture). */
  liftAt(s: number): number { return this.curlAt(s, _curl).lift; }

  /**
   * The path point the body rides over at body length s: on its line, where the joints put it
   * (pathArc), past the curl.
   *
   * Args:
   *   s (number): body length behind the head.
   *   out (PathPoint): written and returned.
   *
   * Returns:
   *   PathPoint: out.
   */
  under(s: number, out: PathPoint): PathPoint { return this.point(this.pathArc(this.curlAt(s, _curl2).along), out); }

  /**
   * The full pose of the body at body length s: on its line, the balls' centres, where the joints
   * put it (centreOf, pathArc), its frame set on the path, up the surface's way out averaged
   * over FRAME_SPAN either side and forward along its line squared to it, then moved out sideways by
   * the undulation and turned to follow it, raised the curl's lift along up, and tilted nose up by
   * the curl's angle.
   *
   * Args:
   *   s (number): body length behind the head.
   *   out (Pose): written and returned.
   *
   * Returns:
   *   Pose: out.
   */
  pose(s: number, out: Pose): Pose {
    const { lift, angle } = this.curlAt(s, _curl), along = this.pathArc(_curl.along);
    const a = this.under(s - 0.09, _a), b = this.under(s + 0.09, _b);
    const c = this.point(along, _c), { fwd, up, right } = out;
    out.ground.copy(this.frameUp(along, c, up));
    fwd.subVectors(centreOf(a, _prev), centreOf(b, _next));
    fwd.addScaledVector(up, -fwd.dot(up)).normalize();
    right.crossVectors(up, fwd);
    const u = this.lateral(s), du = (this.lateral(s + 0.02) - this.lateral(s - 0.02)) / 0.04, rise = lift;
    centreOf(c, _next);
    out.x = _next.x + right.x * u + up.x * rise;
    out.y = _next.y + right.y * u + up.y * rise;
    out.z = _next.z + right.z * u + up.z * rise;
    fwd.applyAxisAngle(up, -Math.atan(du));
    right.crossVectors(up, fwd);
    // nose up by the curl's angle: about right, as a pitch is
    fwd.applyAxisAngle(right, -angle);
    up.applyAxisAngle(right, -angle);
    return out;
  }

  /** The path's way out at c, arc length along, averaged with FRAME_SPAN either side of it, into up, unit. */
  private frameUp(along: number, c: PathPoint, up: THREE.Vector3): THREE.Vector3 {
    up.set(c.nx, c.ny, c.nz);
    let q = this.point(along - FRAME_SPAN, _q);
    up.x += q.nx; up.y += q.ny; up.z += q.nz;
    q = this.point(along + FRAME_SPAN, _q);
    up.x += q.nx; up.y += q.ny; up.z += q.nz;
    return up.normalize();
  }
}

const _a = newPathPoint(), _b = newPathPoint(), _c = newPathPoint(), _q = newPathPoint();
const _curl: CurlPoint = { along: 0, lift: 0, angle: 0 }, _curl2: CurlPoint = { along: 0, lift: 0, angle: 0 };
const _was = new THREE.Vector3(), _now = new THREE.Vector3(), _carry = new THREE.Quaternion();
const _at = new THREE.Vector3(), _out = new THREE.Vector3(), _ahead = new THREE.Vector3();
const _prev = new THREE.Vector3(), _next = new THREE.Vector3();

const _joint = new THREE.Vector3(), _va = new THREE.Vector3(), _vb = new THREE.Vector3(), _vd = new THREE.Vector3(), _ve = new THREE.Vector3();

/** Joint k's body length behind the head: the head's 0, then segment k - 1's. */
const jointBody = (k: number): number => (k === 0 ? 0 : segS(k - 1));

/** A path point's way out, into out. */
const normalOf = (p: PathPoint, out: THREE.Vector3): THREE.Vector3 => out.set(p.nx, p.ny, p.nz);

/**
 * The centre of the ball that sets a path point down: PATH_LIFT out from it along its way out, into
 * out. A point the path gives between two of its own carries their way out mixed, not made unit
 * again, so this runs straight between the two balls' centres.
 */
const centreOf = (p: PathPoint, out: THREE.Vector3): THREE.Vector3 =>
  out.set(p.x + p.nx * PATH_LIFT, p.y + p.ny * PATH_LIFT, p.z + p.nz * PATH_LIFT);
const _basis = new THREE.Matrix4();
const _one = new THREE.Vector3(1, 1, 1), _p = new THREE.Vector3();

/**
 * The matrix placing something at a pose: its local x, y and z along the pose's right, up and forward.
 *
 * Args:
 *   pose (Pose): where, and which way round.
 *   m (THREE.Matrix4): written and returned.
 *   q (THREE.Quaternion): written with the pose's rotation.
 *
 * Returns:
 *   THREE.Matrix4: m.
 */
export function poseMatrix(pose: Pose, m: THREE.Matrix4, q: THREE.Quaternion): THREE.Matrix4 {
  q.setFromRotationMatrix(_basis.makeBasis(pose.right, pose.up, pose.fwd));
  _p.set(pose.x, pose.y, pose.z);
  return m.compose(_p, q, _one);
}
