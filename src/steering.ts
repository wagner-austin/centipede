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
import { LEG_SPAN } from "./dimensions.js";
import type { Obstacle } from "./rocks.js";
import type { Point2 } from "./trail.js";
import type { TreeLayout } from "./tree-layout.js";
import { newWallHit } from "./tree-shape.js";
import { clamp } from "./overlay/CursorState.js";
import { angleDiff, makeNoise3, type Noise3, type Uniform } from "./util.js";

export const CLEARANCE = 0.66;   // head path keeps this far outside an obstacle's footprint
const LOOK = 2.2;                // how far ahead obstacles start to matter
const MIN_TURN_RADIUS = 0.75;
export const BASE_SPEED = 2.3;   // a wandering walk; the player's full-stick walk is DRIVEN_WALK times it
export const DRIVEN_WALK = 1.35;
/**
 * A dash is as fast as the gait carries the body cleanly, whatever the walk: its strides and duty
 * factor reach their limits at about these speeds.
 */
export const AUTO_DASH = 4.5, DRIVEN_DASH = 5.2;
export const REAR_CREEP = 0.6;         // top speed while reared, as a share of the walk
const SELF_CLEAR = 0.42;         // the head never comes closer than this to a segment's spine
/**
 * The head's path keeps this far off a wall: a trunk's bark rises far above the knees,
 * so the body stays further off it than any leg reaches (LEG_SPAN), and so every segment does, lying
 * on the path; the slack covers a segment drawn on the chord between two of the path's points.
 */
export const WALL_CLEARANCE = LEG_SPAN + 0.05;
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

/** What the autopilot or the player is doing. */
export enum Pace { Walk = "walk", Pause = "pause", Dash = "dash" }

/** The player's wish: a heading in world terms and how hard the stick is pushed (0..1). */
export interface Drive { readonly heading: number; readonly mag: number }

interface Escape { readonly until: number; readonly to: number }
/** A rock being run along, until when, and how far the head was from its centre last frame. */
interface Follow { readonly rock: Obstacle; readonly until: number; dist: number }
interface Check { t: number; x: number; z: number; expected: number }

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

export class Steering {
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
  /** Threat posture held: still alone, a slow creep with the stick. */
  rearing = false;
  /** 1 while the autopilot follows a rock's edge. */
  hugging = 0;
  /** Frames the hard limit had to push the head out of an obstacle (soft steering failed). */
  contacts = 0;
  /** Frames the hard limit had to push the head off its own body. */
  selfContacts = 0;
  /** Times the hard limit had to push the head out of a wall's clearance. */
  wallContacts = 0;
  private readonly trees: TreeLayout;
  private readonly hit = newWallHit();
  private follow: Follow | null = null;
  private lastFollowed: Obstacle | null = null;
  private check: Check = { t: 0, x: 0, z: 0, expected: 0 };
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
    // reared up it can still creep forward, slowly and never at a dash, the front held high
    if (this.rearing) target = Math.min(target, BASE_SPEED * REAR_CREEP);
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
   * The turn rate for the head, never tighter than the legs can follow.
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
  turnRate(x: number, z: number, heading: number, t: number, body: readonly Point2[]): number {
    // a near-stationary head may still turn slowly
    const limit = this.v / MIN_TURN_RADIUS + 0.15;
    return clamp(this.auto ? this.autoTurn(x, z, heading, t, body) : this.playerTurn(x, z, heading, t, body), -limit, limit);
  }

  private playerTurn(x: number, z: number, heading: number, t: number, body: readonly Point2[]): number {
    this.hugging = 0; this.follow = null; this.escape = null;
    this.check = { t, x, z, expected: 0 };
    const d = this.drive;
    if (!d) return 0;
    let diff = angleDiff(d.heading, heading);
    // asked to turn right round: commit to one side rather than dithering across the back
    if (Math.abs(diff) > 2.7) diff = this.lastSign * Math.abs(diff); else this.lastSign = Math.sign(diff) || 1;
    let turn = 3.4 * diff;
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
    // round, away from whatever it was pushing into, for a moment, sharply.
    if (t >= this.check.t + 2) {
      const moved = Math.hypot(x - this.check.x, z - this.check.z);
      if (this.check.expected > 1 && moved < 0.25 * this.check.expected) {
        // half a circle from the heading, give or take 0.6 either way
        this.escape = { until: t + 1.6, to: Math.PI + heading + this.rng() * 1.2 - 0.6 };
        this.follow = null;
        this.escapes++;
      }
      this.check = { t, x, z, expected: 0 };
    }
    if (this.escape && t < this.escape.until) {
      this.hugging = 0;
      return clamp(3 * angleDiff(this.escape.to, heading), -3, 3);
    }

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
   * Hard limits: the head may never come inside an obstacle's clearance ring or onto its own body.
   * Slides along whatever it meets.
   *
   * Args:
   *   pos (Point2): the head's wanted position, moved out of anything it entered.
   *   heading (number): its heading.
   *   body (readonly Point2[]): the segment centres.
   *
   * Returns:
   *   number: the heading, turned to run along whatever it met.
   */
  constrain(pos: Point2, heading: number, body: readonly Point2[]): number {
    let h = heading;
    for (const r of this.rocks) {
      const dx = pos.x - r.x, dz = pos.z - r.z;
      const d = Math.hypot(dx, dz), min = r.r + CLEARANCE;
      if (d >= min) continue;
      this.contacts++;
      const nx = dx / d, nz = dz / d;
      pos.x = r.x + nx * min; pos.z = r.z + nz * min;
      h = slide(h, nx, nz);
    }
    for (let k = 0; k < WALL_PASSES; k++) {
      const w = this.trees.wall(pos.x, pos.z, true, this.hit);
      if (w.dist >= WALL_CLEARANCE - WALL_ROUNDING) break;
      this.wallContacts++;
      pos.x += w.nx * (WALL_CLEARANCE - w.dist); pos.z += w.nz * (WALL_CLEARANCE - w.dist);
      h = slide(h, w.nx, w.nz);
    }
    for (const p of body.slice(5)) {
      const dx = pos.x - p.x, dz = pos.z - p.z, d = Math.hypot(dx, dz);
      // a head exactly on a spine has no direction to be pushed out along
      if (d >= SELF_CLEAR || d === 0) continue;
      this.selfContacts++;
      const nx = dx / d, nz = dz / d;
      pos.x = p.x + nx * SELF_CLEAR; pos.z = p.z + nz * SELF_CLEAR;
      h = slide(h, nx, nz);
    }
    return h;
  }
}
