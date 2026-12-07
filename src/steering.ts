/**
 * Where the head goes. Two drivers share one set of limits:
 *  - the autopilot: wandering, bursts and pauses, rock avoidance, edge-following along rocks
 *    (centipedes are thigmotactic), escaping when wedged, and keeping off its own body;
 *  - the player: a wanted heading and speed from the joystick or keys, steered toward at the rate
 *    the legs can follow.
 * Either way the head may never come inside an obstacle's clearance ring or onto its own body. Low
 * stones are not obstacles: the centipede walks over them. A tree's bark too tall or steep to stand on
 * is wall, kept WALL_CLEARANCE off; walkable bark is walked over like a stone. The world
 * has no edge (it wraps round), so neither driver is ever held in.
 */
import * as THREE from "three";
import { BUG_SCALE, LEG_SPAN } from "./dimensions.js";
import { PROPULSION_MOST } from "./gait.js";
import type { Obstacle } from "./rocks.js";
import { FLOOR_UP, isClimbSurface, type SurfacePoint } from "./surface.js";
import type { Point2, Point3 } from "./trail.js";
import type { TreeLayout } from "./tree-layout.js";
import { newWallHit } from "./tree-shape.js";
import { clamp } from "./overlay/CursorState.js";
import { angleDiff, makeNoise3, type Noise3, type Uniform } from "./util.js";

export const CLEARANCE = 0.66;               // head path keeps this far outside an obstacle's footprint
export const LOOK = 2.2;                     // how far ahead obstacles start to matter
export const BASE_SPEED = 2.3;   // a wandering walk; the player's full-stick walk is DRIVEN_WALK times it
export const DRIVEN_WALK = 1.65;
/**
 * A dash is as fast as the gait carries the body cleanly, whatever the walk: its strides and duty
 * factor reach their limits at about these speeds.
 */
export const AUTO_DASH = 4.5, DRIVEN_DASH = 5.2;
/** The turn limit is v / MIN_TURN_RADIUS + CREEP_TURN radians a second: a near-stationary head may still turn slowly. */
const MIN_TURN_RADIUS = 0.75, CREEP_TURN = 0.15;
/**
 * The widest circle the head's path draws turning at the turn limit: the limit is read at the speed
 * asked for and the legs push the body at up to PROPULSION_MOST times it, so it goes round no wider
 * than this.
 */
const WIDEST_TURN = MIN_TURN_RADIUS * PROPULSION_MOST;
/**
 * The longest step of its own seconds the centipede lives in one go: the step its legs and steering are
 * tuned and tested at (Centipede.update).
 */
export const OWN_STEP = 1 / 60;
/**
 * The margin by a ring under which the head may turn no nearer it (ringBound): as far as one step can
 * bring the ring nearer the circle turning away from it at the limit, while the head turns no nearer
 * it. That circle moves with the head, at most as fast as the legs push at a dash (DRIVEN_DASH times
 * PROPULSION_MOST) or as its rim swings at the limit (WIDEST_TURN times the limit: PROPULSION_MOST
 * times the speed asked for, plus WIDEST_TURN times CREEP_TURN), over OWN_STEP: 0.1107. Under it, a
 * head whose line ahead goes into the ring must turn away from it, the more the nearer, at no margin
 * at the limit; a head whose line ahead misses the ring keeps that miss going straight on, however
 * fast, so it need only not turn nearer.
 */
const RING_SAFE = (PROPULSION_MOST * DRIVEN_DASH + WIDEST_TURN * CREEP_TURN) * OWN_STEP;
/**
 * How much farther out than RING_SAFE the turn toward a ring is given back, from none to the whole
 * limit: the autopilot runs along a rock's ring 0.18 out of it, past both, free to turn in.
 */
const RING_EASE = 0.05;
export const SELF_CLEAR = 0.42 * BUG_SCALE;  // the head never comes closer than this to a segment's spine
/**
 * The head's path keeps this far off a wall: a trunk's bark rises far above the knees,
 * so the body stays further off it than any leg reaches (LEG_SPAN), and so every segment does, lying
 * on the path; the slack covers a segment drawn on the chord between two of the path's points.
 */
export const WALL_CLEARANCE = LEG_SPAN + 0.05 * BUG_SCALE;
/**
 * A wall is steered from as a circle this wide touching it at its nearest point: wide enough that a
 * straight face reads as straight over the head's look-ahead.
 */
export const WALL_CIRCLE = 40;
/**
 * How near WALL_CLEARANCE a pushed head counts as on it, in world units. A push sets the head exactly
 * WALL_CLEARANCE off its nearest wall, but the distance read back from the pushed point is rounded: a
 * world coordinate up to 1000 has an ulp of 1.1e-13, so the reading can fall 2.2e-15 short, and a push
 * by that much moves nothing, so without this the pushes ran on to WALL_PASSES for every such head
 * (1500 of 5971 heads stepped in from clear round the world's trunks, 2026-11-29). This is ten thousand
 * times that rounding and twenty million times under the bark oracle's 0.02.
 */
export const WALL_ROUNDING = 1e-9;
/**
 * Pushes off walls in turn, for a head in a concave corner of a trunk: each push sets the head
 * WALL_CLEARANCE off its nearest wall and may bring it inside another's, and the pushes stop as soon as
 * it is clear of every wall (to WALL_ROUNDING). Round the world's four trunks, of 20,000 heads each a
 * step of up to half a unit in from where it was clear, 19,940 needed one push and the most needed 16,
 * in narrow wedges of bark (measured 2026-11-29); tests/steering-walls.test.ts holds every one of them
 * clear before the pushes run out. A head is only ever a step in, being constrained every frame: a slot
 * of bark narrower than twice the clearance holds no clear point, and no clear head can step into one.
 */
export const WALL_PASSES = 64;

/**
 * Where the head is, its way out there, and its forward along the surface (the trail's), and where the
 * body rides over it (Trail.overHead), whose movement is the body's travel.
 */
export interface Footing { readonly head: SurfacePoint; readonly fwd: THREE.Vector3; overHead(out: THREE.Vector3): THREE.Vector3 }

/** Whether a point of the path is on bark, boulder rock, or a canopy leaf too steep to stand on: climbed, not walked. */
export const climbing = (p: SurfacePoint): boolean => isClimbSurface(p.kind) && p.ny < FLOOR_UP;

/** What the autopilot or the player is doing. */
export enum Pace { Walk = "walk", Pause = "pause", Dash = "dash" }

/**
 * The player's wish: which way the stick or keys push on the screen (x right, y down), how hard
 * (0..1), and the camera's frame they push in (OrbitCam): its up, which follows the way out of the
 * surface the body rides, and its level way ahead, from the camera toward what it looks at, unit
 * world vectors. wishAlong carries the push onto the surface under the head, so it means the same on
 * the floor, up a trunk and under a limb.
 */
export interface Drive { readonly x: number; readonly y: number; readonly mag: number; readonly up: Point3; readonly ahead: Point3 }

interface Escape { readonly until: number; readonly to: number }
/** A rock being run along, until when, and how far the head was from its centre last frame. */
interface Follow { readonly rock: Obstacle; readonly until: number; dist: number }
/**
 * Where the head was when the wedge check started, and how far it meant to go since: in plan on the
 * floor, where y is 0, and along the surface, height and all, on bark (`bark`).
 */
interface Check { t: number; x: number; y: number; z: number; expected: number; bark: boolean }

/**
 * Which way the player's push runs on a surface whose way out is n, unit. In the camera's frame a
 * push up the screen runs ahead, away from the camera, and a push right along ahead crossed with the
 * frame's up, mixed as the push mixes them, at any height of the camera, looking straight along the
 * frame's up too. That level wish is carried onto the surface by the least rotation from the frame's
 * up to n, as a trunk's forward is carried up onto it. It is continuous in n everywhere but opposite
 * the frame's up, which follows what the body's middle rides (OrbitCam.update, Centipede.groundUp):
 * the head stands near opposite it only on a surface facing away from the body's own, and every n
 * within 1.41e-3 rad of opposite (1 + up.n under 1e-6), not that one direction alone, is refused by
 * name. On the floor, where both are up, the wish is the camera's own level push.
 *
 * Args:
 *   d (Drive): the wish, its push and its camera's frame.
 *   n (THREE.Vector3): the surface's way out, unit.
 *   out (THREE.Vector3): written and returned.
 *
 * Returns:
 *   THREE.Vector3: out.
 *
 * Raises:
 *   Error: STEER_WISH_OPPOSED when 1 + up.n is under 1e-6, n within 1.41e-3 rad of opposite the
 *     frame's up, about where the least rotation turns too fast in n to carry the wish.
 */
export function wishAlong(d: Drive, n: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
  const up = _frameUp.set(d.up.x, d.up.y, d.up.z), ahead = _ahead.set(d.ahead.x, d.ahead.y, d.ahead.z);
  if (1 + up.dot(n) < 1e-6) throw new Error(`STEER_WISH_OPPOSED: the surface's way out (${String(n.x)}, ${String(n.y)}, ${String(n.z)}) is opposite the camera frame's up`);
  out.crossVectors(ahead, up).multiplyScalar(d.x).addScaledVector(ahead, -d.y).normalize();
  return out.applyQuaternion(_carry.setFromUnitVectors(up, n));
}

/**
 * The heading after meeting a wall whose normal (nx, nz) points toward the head: if it was heading
 * into the wall, it runs along it instead.
 */
export function slide(h: number, nx: number, nz: number): number {
  const hx = Math.sin(h), hz = Math.cos(h);
  if (hx * nx + hz * nz >= 0) return h;
  let tx = -nz, tz = nx;
  if (tx * hx + tz * hz < 0) { tx = -tx; tz = -tz; }
  return Math.atan2(tx, tz);
}

/** The least and most turn rate the rings round the head leave it (Steering.clearOfRings). */
interface TurnBounds { lo: number; hi: number }

/**
 * Narrow `b` by one ring the head at (x, z), heading `heading`, stands outside of: a circle of radius
 * `ring` round (cx, cz). The head may pass it two ways, and its margin is the more they leave: going
 * straight on, how far the line ahead of it misses the ring; turning away from the ring at the limit,
 * how far the circle that draws, WIDEST_TURN across, misses it. Away is from the side the ring's
 * centre is on; with the centre dead ahead, the way the asked turn goes, to the left when it asks
 * none, as avoid counts it. At a margin of RING_SAFE + RING_EASE or more the ring bounds nothing;
 * under it the head may turn toward it less, at RING_SAFE not at all, and nearer still, with its line
 * ahead into the ring, it must turn away, at no margin at the limit. With its line ahead missing the
 * ring it need not: between two rings whose lines both miss, it goes straight on, where two demands
 * to turn away, each from its own ring, would swing it from one to the other (0.89 rad in all, 12
 * swings, through a gap 0.04 wide, where straight on turns none; board task 27d49884). A head inside
 * the ring is left to the hard limit.
 */
function ringBound(x: number, z: number, heading: number, cx: number, cz: number, ring: number, turn: number, limit: number, b: TurnBounds): void {
  const hx = Math.sin(heading), hz = Math.cos(heading), rx = hz, rz = -hx;
  const dx = cx - x, dz = cz - z, d = Math.hypot(dx, dz);
  if (d < ring) return;
  const across = dx * rx + dz * rz, away = across > 0 || (across === 0 && turn <= 0) ? -1 : 1;
  const line = (dx * hx + dz * hz > 0 ? Math.abs(across) : d) - ring;
  const arc = Math.hypot(away * WIDEST_TURN * rx - dx, away * WIDEST_TURN * rz - dz) - ring - WIDEST_TURN;
  const margin = Math.max(line, arc);
  const need = margin >= RING_SAFE ? -limit * Math.min(1, (margin - RING_SAFE) / RING_EASE) : line >= 0 ? 0 : limit * (1 - Math.max(arc, 0) / RING_SAFE);
  if (away > 0) b.lo = Math.max(b.lo, need); else b.hi = Math.min(b.hi, -need);
}

export class Steering {
  private readonly bounds: TurnBounds = { lo: 0, hi: 0 };
  private readonly rocks: readonly Obstacle[];
  private readonly noise: Noise3 = makeNoise3(3);
  private readonly rng: Uniform;
  state = Pace.Walk;
  private timer = 6;
  /** The intended speed. */
  v = 0;
  /** The autopilot drives until the player takes over. */
  auto = true;
  /** The player's wish, or null when idle. */
  drive: Drive | null = null;
  /** Sprint held. */
  dash = false;
  /** 1 while the autopilot follows a rock's edge. */
  hugging = 0;
  /** Turn requested by physical antenna contact, in own radians per second. */
  antennaTurn = 0;
  /** Frames the hard limit had to push the head out of an obstacle (soft steering failed). */
  contacts = 0;
  /** Frames the hard limit had to push the head off its own body. */
  selfContacts = 0;
  /** Times the hard limit had to push the head out of a wall's clearance. */
  wallContacts = 0;
  private readonly trees: TreeLayout;
  private readonly hit = newWallHit();
  /**
   * The head's footing while it climbs bark too steep to stand on, set each step by whoever moves it;
   * null on the floor. On bark nothing the floor's steering reads in plan (rocks, walls, the body's
   * plan) is near the head: the player's wish is carried onto the bark and the body kept off along it.
   */
  bark: Footing | null = null;
  /**
   * How far the head stood from its nearest wall after the last hard limit: the autopilot comes no
   * nearer a wall than WALL_CLEARANCE, or than this where it is already nearer (come down off a trunk,
   * or let go of near one), so it walks out rather than being thrown out.
   */
  private near = Infinity;
  private follow: Follow | null = null;
  private lastFollowed: Obstacle | null = null;
  private check: Check = { t: 0, x: 0, y: 0, z: 0, expected: 0, bark: false };
  private escape: Escape | null = null;
  /** Times the autopilot found itself wedged and turned round. */
  escapes = 0;
  private lastSign = 1;

  /**
   * Steering among the given rocks.
   *
   * Args:
   *   rocks (readonly Obstacle[]): what the head must keep clear of.
   *   trees (TreeLayout): the world's trees, whose walls (bark too tall or steep to stand on) the head
   *     must keep clear of.
   *   rng (Uniform): the autopilot's draws in [0, 1), each a chance taken when the draw is under it:
   *     pause or dash, follow a rock or not, how long, and which way to turn round.
   */
  constructor(rocks: readonly Obstacle[], trees: TreeLayout, rng: Uniform) { this.rocks = rocks; this.trees = trees; this.rng = rng; }

  /** Move the wedge check's reference point with the world when it wraps round. */
  shift(dx: number, dz: number): void { this.check.x += dx; this.check.z += dz; }

  /**
   * Choose the speed for this frame, from the autopilot's mood or the player's stick.
   *
   * Args:
   *   dt (number): the frame's length in seconds.
   *   t (number): the clock.
   *
   * Returns:
   *   number: the intended speed, eased toward the target.
   */
  updateBehaviour(dt: number, t: number): number {
    let target: number;
    if (this.auto) {
      this.timer -= dt;
      if (this.timer <= 0) {
        if (this.state === Pace.Walk) {
          this.state = this.rng() < 0.6 ? Pace.Pause : Pace.Dash;
          this.timer = this.state === Pace.Pause ? 1.2 + this.rng() * 2.2 : 0.9 + this.rng() * 1.2;
        } else {
          this.state = Pace.Walk;
          this.timer = 5 + this.rng() * 9;
        }
      }
      const drift = 0.85 + 0.3 * (this.noise(t * 0.21, 1.7, 0) * 0.5 + 0.5);
      target = this.state === Pace.Pause ? 0 : this.state === Pace.Dash ? AUTO_DASH : BASE_SPEED * drift;
      if (this.dash) target = AUTO_DASH;
    } else {
      const d = this.drive;
      target = d ? (this.dash ? DRIVEN_DASH : BASE_SPEED * DRIVEN_WALK) * d.mag : 0;
      this.state = target === 0 ? Pace.Pause : this.dash ? Pace.Dash : Pace.Walk;
    }
    // speeding up by at most 6.5 a second each second, slowing by at most 9
    this.v += clamp(target - this.v, -9 * dt, 6.5 * dt);
    this.check.expected += this.v * dt;
    return this.v;
  }

  /** The turn contribution steering away from an obstacle at (cx, cz) ahead of the head. */
  private avoid(x: number, z: number, heading: number, cx: number, cz: number, radius: number, weight: number): number {
    const hx = Math.sin(heading), hz = Math.cos(heading), rx = Math.cos(heading), rz = -Math.sin(heading);
    const dx = cx - x, dz = cz - z;
    const d = Math.hypot(dx, dz);
    // one centred exactly on the head lies in no direction to steer from
    if (d === 0) return 0;
    const ahead = (dx * hx + dz * hz) / d;
    if (ahead < -0.15) return 0;
    const side = Math.sign(dx * rx + dz * rz) || 1;
    // full weight from the ring in, fading to nothing LOOK beyond it
    const urgency = Math.pow(clamp(1 - (d - radius) / LOOK, 0, 1), 2) * (0.35 + 0.65 * ahead);
    return -side * urgency * 4 * weight;
  }

  /** The turn contribution steering away from the nearest wall, read as a wide circle touching it there. */
  private avoidWall(x: number, z: number, heading: number, weight: number): number {
    const w = this.trees.wall(x, z, true, this.hit);
    // no tree near: no edge point to read
    if (w.dist === Infinity) return 0;
    return this.avoid(x, z, heading, w.x - w.nx * WALL_CIRCLE, w.z - w.nz * WALL_CIRCLE, WALL_CIRCLE + WALL_CLEARANCE, weight);
  }

  /**
   * The turn rate for the head, never tighter than the legs can follow, and on the floor never into a
   * rock's ring (clearOfRings).
   *
   * Args:
   *   x (number): the head's x.
   *   z (number): the head's z.
   *   heading (number): its heading.
   *   t (number): the clock.
   *   body (readonly Point2[]): the segment centres.
   *
   * Returns:
   *   number: radians per second.
   */
  turnRate(x: number, z: number, heading: number, t: number, body: readonly Point3[]): number {
    const limit = this.v / MIN_TURN_RADIUS + CREEP_TURN;
    const turn = clamp((this.auto ? this.autoTurn(x, z, heading, t, body) : this.playerTurn(x, z, heading, t, body)) + this.antennaTurn, -limit, limit);
    return this.bark ? turn : this.clearOfRings(x, z, heading, turn, limit);
  }

  /**
   * The turn, kept within the limit so the head bends round every ring the hard limit (constrain)
   * keeps it out of before it reaches it, and the hard limit has nothing to set straight: each rock's
   * clearance ring, and for the autopilot the nearest wall's, read as the boulder its wide circle is
   * (avoidWall); a driven head meets bark and climbs it. Each ring bounds the turn (ringBound).
   * Against two rings either side that both demand the head turn away, it heeds the one that demands
   * more.
   *
   * Args:
   *   x (number): the head's x.
   *   z (number): the head's z.
   *   heading (number): its heading.
   *   turn (number): the turn asked for, within the limit.
   *   limit (number): the turn limit.
   *
   * Returns:
   *   number: radians per second.
   */
  private clearOfRings(x: number, z: number, heading: number, turn: number, limit: number): number {
    const b = this.bounds;
    b.lo = -limit; b.hi = limit;
    for (const r of this.rocks) ringBound(x, z, heading, r.x, r.z, r.r + CLEARANCE, turn, limit, b);
    if (this.auto) {
      const w = this.trees.wall(x, z, true, this.hit);
      if (w.dist !== Infinity) ringBound(x, z, heading, w.x - w.nx * WALL_CIRCLE, w.z - w.nz * WALL_CIRCLE, WALL_CIRCLE + WALL_CLEARANCE, turn, limit, b);
    }
    if (b.lo <= b.hi) return clamp(turn, b.lo, b.hi);
    return b.lo >= -b.hi ? b.lo : b.hi;
  }

  /**
   * A fresh wedge check from the head at (x, z), or on bark from where the body rides over its footing
   * (Footing.overHead): over a lip the head stays on the edge while the body goes on round it.
   */
  private here(t: number, x: number, z: number): Check {
    const b = this.bark;
    if (b === null) return { t, x, y: 0, z, expected: 0, bark: false };
    const c = b.overHead(_centre);
    return { t, x: c.x, y: c.y, z: c.z, expected: 0, bark: true };
  }

  /**
   * How far the head must turn, about the way out of what it stands on, from its forward to the
   * player's wish carried onto that surface (wishAlong): up on the floor, whose steering is in plan,
   * and the bark's way out on bark. Where the head stands opposite the camera frame's up (on a far-side
   * branch flip), the level screen push is already nearly tangent to n and is projected directly onto n's
   * plane so steering stays continuous instead of throwing STEER_WISH_OPPOSED mid-frame.
   */
  private wishTurn(d: Drive, heading: number): number {
    const b = this.bark;
    const n = b ? _n.set(b.head.nx, b.head.ny, b.head.nz) : _n.copy(_up);
    const fwd = b ? b.fwd : _f.set(Math.sin(heading), 0, Math.cos(heading));
    let w: THREE.Vector3;
    if (1 + d.up.x * n.x + d.up.y * n.y + d.up.z * n.z < 1e-6) {
      w = _w.crossVectors(_ahead.set(d.ahead.x, d.ahead.y, d.ahead.z), _frameUp.set(d.up.x, d.up.y, d.up.z)).multiplyScalar(d.x).addScaledVector(_ahead, -d.y);
      w.addScaledVector(n, -w.dot(n)).normalize();
    } else w = wishAlong(d, n, _w);
    return Math.atan2(_c.crossVectors(fwd, w).dot(n), fwd.dot(w));
  }

  private playerTurn(x: number, z: number, heading: number, t: number, body: readonly Point3[]): number {
    this.hugging = 0; this.follow = null; this.escape = null;
    this.check = this.here(t, x, z);
    const d = this.drive;
    if (!d) return 0;
    let diff = this.wishTurn(d, heading);
    // asked to turn right round: commit to one side rather than dithering across the back
    if (Math.abs(diff) > 2.7) diff = this.lastSign * Math.abs(diff); else this.lastSign = Math.sign(diff) || 1;
    let turn = 3.4 * diff;
    const b = this.bark;
    if (b) {
      const n = _n.set(b.head.nx, b.head.ny, b.head.nz), across = _c.crossVectors(n, b.fwd), o = b.head;
      for (const p of body.slice(6)) {
        const dx = p.x - o.x, dy = p.y - o.y, dz = p.z - o.z;
        if (Math.abs(dx * n.x + dy * n.y + dz * n.z) >= SELF_CLEAR) continue;
        turn += this.avoid(0, 0, 0, dx * across.x + dy * across.y + dz * across.z, dx * b.fwd.x + dy * b.fwd.y + dz * b.fwd.z, 0.95 * BUG_SCALE, 0.8);
      }
      return turn;
    }
    // a little of the autopilot's caution, so it bends round a boulder rather than scraping it
    for (const r of this.rocks) turn += this.avoid(x, z, heading, r.x, r.z, r.r + CLEARANCE, 0.3);
    turn += this.avoidWall(x, z, heading, 0.3);
    for (const p of body.slice(6)) turn += this.avoid(x, z, heading, p.x, p.z, 0.95, 0.5);
    return turn;
  }

  private autoTurn(x: number, z: number, heading: number, t: number, body: readonly Point2[]): number {
    const hx = Math.sin(heading), hz = Math.cos(heading);
    let turn = 1.1 * this.noise(t * 0.23, 0.5, 4.2) + 0.5 * this.noise(t * 0.8, 9.1, 1.3);

    // Wedged: if two seconds of trying to walk moved the head less than a quarter of the way, turn
    // round, away from whatever it was pushing into, for a moment, sharply. A check begun on the floor
    // and read on bark, or the other way, measured two different things: it starts again
    const b = this.bark;
    if (this.check.bark !== (b !== null)) this.check = this.here(t, x, z);
    if (t >= this.check.t + 2) {
      const now = this.here(t, x, z), c = this.check;
      const moved = Math.hypot(now.x - c.x, now.y - c.y, now.z - c.z);
      if (c.expected > 1 && moved < 0.25 * c.expected) {
        // half a circle from the heading, give or take 0.6 either way
        this.escape = { until: t + 1.6, to: Math.PI + heading + this.rng() * 1.2 - 0.6 };
        this.follow = null;
        this.escapes++;
      }
      this.check = now;
    }
    if (this.escape && t < this.escape.until) {
      this.hugging = 0;
      return clamp(3 * angleDiff(this.escape.to, heading), -3, 3);
    }
    // on bark it wanders: no rock, wall or plan of its body is near it there
    if (b) { this.hugging = 0; return turn; }

    // Edge following: on meeting a rock it sometimes decides to run along it for a while, holding a
    // set distance outside its clearance ring; otherwise it just steers clear.
    // it lets go once its time is up or it has drifted 1.2 out from the ring, and takes up a rock
    // whose ring it comes within half a unit of
    const f = this.follow;
    if (f && (t > f.until || f.dist > f.rock.r + CLEARANCE + 1.2)) this.follow = null;
    if (!this.follow) {
      for (const r of this.rocks) {
        const dist = Math.hypot(r.x - x, r.z - z);
        if (dist < r.r + CLEARANCE + 0.5 && r !== this.lastFollowed) {
          this.lastFollowed = r;
          if (this.rng() < 0.45) this.follow = { rock: r, until: t + 2 + this.rng() * 4, dist };
          break;
        }
      }
    }
    const follow = this.follow;
    if (follow) {
      const r = follow.rock;
      const dx = x - r.x, dz = z - r.z, d = Math.hypot(dx, dz);
      const edge = d - r.r - CLEARANCE;
      follow.dist = d;
      const nx = dx / d, nz = dz / d;
      let tx = -nz, tz = nx;
      if (tx * hx + tz * hz < 0) { tx = -tx; tz = -tz; }
      // tangent, leaned in or out to hold the edge 0.18 outside the ring; on top of that, the turn
      // that circling at this distance takes (v / d, toward the rock: right, which is (cos, -sin), when
      // the rock lies that side), or the lean alone could only hold the circle by sitting wide of it
      const lean = clamp((edge - 0.18) * 2.5, -0.7, 0.7);
      const want = Math.atan2(tx - nx * lean, tz - nz * lean);
      const rockSide = -nx * Math.cos(heading) + nz * Math.sin(heading) > 0 ? 1 : -1;
      turn = 0.35 * turn + 3 * angleDiff(want, heading) + rockSide * this.v / d;
    }

    for (const r of this.rocks) if (follow?.rock !== r) turn += this.avoid(x, z, heading, r.x, r.z, r.r + CLEARANCE, 1);
    turn += this.avoidWall(x, z, heading, 1);
    for (const p of body.slice(6)) turn += this.avoid(x, z, heading, p.x, p.z, 0.95, 0.7);
    this.hugging = follow ? 1 : 0;
    return turn;
  }

  /**
   * Hard limits: the head may never come inside an obstacle's clearance ring or onto its own body, and
   * the autopilot never nearer a wall than WALL_CLEARANCE, or than it already was; a driven head meets
   * the bark, and climbs it. Slides along whatever it meets. On bark only the body is near: it is kept
   * off along the bark, in the bark's own plane under the head.
   *
   * Args:
   *   pos (Point3): the head's wanted position, moved out of anything it entered.
   *   heading (number): its heading.
   *   body (readonly Point3[]): the segment centres.
   *
   * Returns:
   *   number: the heading, turned by as far as the head must turn to run along whatever it met (on
   *     bark, about the bark's way out under it).
   */
  constrain(pos: Point3, heading: number, body: readonly Point3[]): number {
    const b = this.bark;
    if (b) {
      const turn = this.offBodyOnBark(pos, b, body);
      this.near = this.trees.wall(pos.x, pos.z, true, this.hit).dist;
      return heading + turn;
    }
    let h = heading;
    for (const r of this.rocks) {
      const dx = pos.x - r.x, dz = pos.z - r.z;
      const d = Math.hypot(dx, dz), min = r.r + CLEARANCE;
      if (d >= min) continue;
      this.contacts++;
      // Exactly at an obstacle's centre has no radial direction: push back along the way the head came (-heading).
      const nx = d > 0 ? dx / d : -Math.sin(h);
      const nz = d > 0 ? dz / d : -Math.cos(h);
      pos.x = r.x + nx * min; pos.z = r.z + nz * min;
      h = slide(h, nx, nz);
    }
    const keep = this.auto ? Math.min(WALL_CLEARANCE, this.near) : -Infinity;
    let w = this.trees.wall(pos.x, pos.z, true, this.hit);
    for (let k = 0; k < WALL_PASSES && w.dist < keep - WALL_ROUNDING; k++) {
      this.wallContacts++;
      pos.x += w.nx * (keep - w.dist); pos.z += w.nz * (keep - w.dist);
      h = slide(h, w.nx, w.nz);
      w = this.trees.wall(pos.x, pos.z, true, this.hit);
    }
    this.near = w.dist;
    return this.offBody(pos, h, body);
  }

  /**
   * Keep the head SELF_CLEAR off its own body's spine in 3D, pushing out in plan and sliding along it:
   * a tail still vertical up a trunk above a head back on the soil is far away in y and never pushes it.
   *
   * Args:
   *   pos (Point3): the head's wanted position, moved out in x and z.
   *   heading (number): its heading.
   *   body (readonly Point3[]): the segment centres.
   *
   * Returns:
   *   number: the heading, turned to run along the body where it met it.
   */
  private offBody(pos: Point3, heading: number, body: readonly Point3[]): number {
    let h = heading;
    for (const p of body.slice(5)) {
      const dx = pos.x - p.x, dz = pos.z - p.z, d = Math.hypot(dx, dz);
      // a head far in 3D (such as under a tail still up a trunk) or exactly on a spine is left alone
      if (Math.hypot(dx, pos.y - p.y, dz) >= SELF_CLEAR || d === 0) continue;
      this.selfContacts++;
      const nx = dx / d, nz = dz / d;
      pos.x = p.x + nx * SELF_CLEAR; pos.z = p.z + nz * SELF_CLEAR;
      h = slide(h, nx, nz);
    }
    return h;
  }

  /**
   * Keep the head off its own body on bark: offBody in the bark's frame under the head, laid out with
   * the head's forward as +z, the way a turn goes (the way out x forward) as +x and the way out as +y,
   * so segments on another face of a sapling or back on the soil stay clear in y.
   *
   * Args:
   *   pos (Point3): the head's wanted position, moved out along the bark.
   *   b (Footing): the head's footing.
   *   body (readonly Point3[]): the segment centres.
   *
   * Returns:
   *   number: how far the head must turn about the bark's way out to run along the body.
   */
  private offBodyOnBark(pos: Point3, b: Footing, body: readonly Point3[]): number {
    const n = _n.set(b.head.nx, b.head.ny, b.head.nz), across = _c.crossVectors(n, b.fwd), o = b.head;
    const plane = (p: Point3): Point3 => {
      const dx = p.x - o.x, dy = p.y - o.y, dz = p.z - o.z;
      return {
        x: dx * across.x + dy * across.y + dz * across.z,
        y: dx * n.x + dy * n.y + dz * n.z,
        z: dx * b.fwd.x + dy * b.fwd.y + dz * b.fwd.z,
      };
    };
    const flat = plane(pos), was = { ...flat };
    const turn = this.offBody(flat, 0, body.map(plane));
    pos.x += across.x * (flat.x - was.x) + b.fwd.x * (flat.z - was.z);
    pos.y += across.y * (flat.x - was.x) + b.fwd.y * (flat.z - was.z);
    pos.z += across.z * (flat.x - was.x) + b.fwd.z * (flat.z - was.z);
    return turn;
  }
}

const _n = new THREE.Vector3(), _w = new THREE.Vector3(), _c = new THREE.Vector3(), _f = new THREE.Vector3(), _ahead = new THREE.Vector3(), _frameUp = new THREE.Vector3();
const _carry = new THREE.Quaternion();
const _up = new THREE.Vector3(0, 1, 0);
/** Where the body rides over the head on bark, for a wedge check (here). */
const _centre = new THREE.Vector3();
