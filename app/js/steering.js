// Where the head goes. Two drivers share one set of limits:
//  - the autopilot: wandering, bursts and pauses, rock avoidance, edge-following along rocks
//    (centipedes are thigmotactic), escaping when wedged, and keeping off its own body;
//  - the player: a wanted heading and speed from the joystick or keys, steered toward at the
//    rate the legs can follow.
// Either way the head may never come inside an obstacle's clearance ring or onto its own body.
// Low stones are not obstacles: the centipede walks over them.
// The world has no edge (it wraps round), so neither driver is ever held in.
import { angleDiff, clamp, makeNoise3, mulberry32 } from "./util.js";

export const CLEARANCE = 0.66;   // head path keeps this far outside an obstacle's footprint
const LOOK = 2.2;              // how far ahead obstacles start to matter
const MIN_TURN_RADIUS = 0.75;const BASE_SPEED = 2.3;          // a wandering walk; the player's full-stick walk is DRIVEN_WALK times it
const DRIVEN_WALK = 1.35;
// a dash is as fast as the gait carries the body cleanly, whatever the walk: its strides and duty
// factor reach their limits at about these speeds
const AUTO_DASH = 4.5, DRIVEN_DASH = 5.2;
const REAR_CREEP = 0.6;        // top speed while reared, as a share of the walk
const SELF_CLEAR = 0.42;       // the head never comes closer than this to a segment's spine

export class Steering {
  constructor(rocks) {
    this.rocks = rocks;
    this.noise = makeNoise3(3);
    this.rng = mulberry32(99);
    this.state = "walk";
    this.timer = 6;
    this.v = 0;
    this.auto = true;       // the autopilot drives until the player takes over
    this.drive = null;      // the player's wish: { heading, mag } in world terms, or null when idle
    this.dash = false;      // sprint held
    this.rearing = false;   // threat posture held: still alone, a slow creep with the stick
    this.hugging = 0;
    this.contacts = 0;      // frames the hard limit had to push the head out (soft steering failed)
    this.selfContacts = 0;
    this.contactsBy = {};   // the same, by what was met (diagnostic)
    this.follow = null;
    this.lastFollowed = null;
    this.check = { t: 0, x: 0, z: 0, expected: 0 };
    this.escape = null;
    this.escapes = 0;
    this.lastSign = 1;
  }

  updateBehaviour(dt, t) {
    let target;
    if (this.auto) {
      this.timer -= dt;
      if (this.timer <= 0) {
        if (this.state === "walk") {
          this.state = this.rng() < 0.6 ? "pause" : "dash";
          this.timer = this.state === "pause" ? 1.2 + this.rng() * 2.2 : 0.9 + this.rng() * 1.2;
        } else {
          this.state = "walk";
          this.timer = 5 + this.rng() * 9;
        }
      }
      const drift = 0.85 + 0.3 * (this.noise(t * 0.21, 1.7, 0) * 0.5 + 0.5);
      target = this.state === "pause" ? 0 : this.state === "dash" ? AUTO_DASH : BASE_SPEED * drift;
      if (this.dash) target = AUTO_DASH;
    } else {
      const d = this.drive;
      target = d ? (this.dash ? DRIVEN_DASH : BASE_SPEED * DRIVEN_WALK) * d.mag : 0;
      this.state = target === 0 ? "pause" : this.dash ? "dash" : "walk";
    }
    // reared up it can still creep forward, slowly and never at a dash, the front held high
    if (this.rearing) target = Math.min(target, BASE_SPEED * REAR_CREEP);
    const accel = target > this.v ? 6.5 : 9;
    this.v += clamp(target - this.v, -accel * dt, accel * dt);
    this.check.expected += this.v * dt;
    return this.v;
  }

  // Turn contribution steering away from an obstacle at (cx, cz) ahead of the head.
  avoid(x, z, heading, cx, cz, radius, weight) {
    const hx = Math.sin(heading), hz = Math.cos(heading), rx = Math.cos(heading), rz = -Math.sin(heading);
    const dx = cx - x, dz = cz - z;
    const d = Math.hypot(dx, dz);
    const edge = d - radius;
    if (edge > LOOK || d < 1e-6) return 0;
    const ahead = (dx * hx + dz * hz) / d;
    if (ahead < -0.15) return 0;
    const side = Math.sign(dx * rx + dz * rz) || 1;
    const urgency = Math.pow(1 - Math.max(edge, 0) / LOOK, 2) * (0.35 + 0.65 * ahead);
    return -side * urgency * 4 * weight;
  }

  // Turn rate (rad/s) for the head at (x, z) facing `heading`; `body` holds segment centres.
  turnRate(x, z, heading, t, body) {
    // the path may never curl tighter than the legs can follow; a near-stationary head may still turn slowly
    const limit = this.v / MIN_TURN_RADIUS + 0.15;
    return clamp(this.auto ? this.autoTurn(x, z, heading, t, body) : this.playerTurn(x, z, heading, t, body), -limit, limit);
  }

  playerTurn(x, z, heading, t, body) {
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
    for (let i = 6; i < body.length; i++) turn += this.avoid(x, z, heading, body[i].x, body[i].z, 0.95, 0.5);
    return turn;
  }

  autoTurn(x, z, heading, t, body) {
    const hx = Math.sin(heading), hz = Math.cos(heading);
    let turn = 1.1 * this.noise(t * 0.23, 0.5, 4.2) + 0.5 * this.noise(t * 0.8, 9.1, 1.3);

    // Wedged: if two seconds of trying to walk moved the head less than a quarter of the way,
    // turn round, away from whatever it was pushing into, for a moment, sharply.
    if (t >= this.check.t + 2) {
      const moved = Math.hypot(x - this.check.x, z - this.check.z);
      if (this.check.expected > 1 && moved < 0.25 * this.check.expected) {
        this.escape = { until: t + 1.6, to: heading + Math.PI + (this.rng() - 0.5) * 1.2 };
        this.follow = null;
        this.escapes++;
      }
      this.check = { t, x, z, expected: 0 };
    }
    if (this.escape && t < this.escape.until) {
      this.hugging = 0;
      return clamp(3 * angleDiff(this.escape.to, heading), -3, 3);
    }

    // Edge following: on meeting a rock it sometimes decides to run along it for a while,
    // holding a set distance outside its clearance ring; otherwise it just steers clear.
    if (this.follow && (t > this.follow.until || this.follow.edge > 1.2)) this.follow = null;
    if (!this.follow) {
      for (const r of this.rocks) {
        const edge = Math.hypot(r.x - x, r.z - z) - r.r - CLEARANCE;
        if (edge < 0.5 && r !== this.lastFollowed) {
          this.lastFollowed = r;
          if (this.rng() < 0.45) this.follow = { rock: r, until: t + 2 + this.rng() * 4, edge };
          break;
        }
      }
    }
    if (this.follow) {
      const r = this.follow.rock;
      const dx = x - r.x, dz = z - r.z, d = Math.hypot(dx, dz);
      const edge = d - r.r - CLEARANCE;
      this.follow.edge = edge;
      const nx = dx / d, nz = dz / d;
      let tx = -nz, tz = nx;
      if (tx * hx + tz * hz < 0) { tx = -tx; tz = -tz; }
      // tangent, leaned in or out to hold the edge 0.18 outside the ring
      const lean = clamp((edge - 0.18) * 2.5, -0.7, 0.7);
      const want = Math.atan2(tx - nx * lean, tz - nz * lean);
      turn = 0.35 * turn + 3 * angleDiff(want, heading);
    }

    for (const r of this.rocks) if (!this.follow || this.follow.rock !== r) turn += this.avoid(x, z, heading, r.x, r.z, r.r + CLEARANCE, 1);
    for (let i = 6; i < body.length; i++) turn += this.avoid(x, z, heading, body[i].x, body[i].z, 0.95, 0.7);
    this.hugging = this.follow ? 1 : 0;
    return turn;
  }

  // Hard limits: the head may never come inside an obstacle's clearance ring or onto its own body.
  // Slides along whatever it meets.
  constrain(pos, heading, body) {
    let h = heading;
    for (const r of this.rocks) {
      const dx = pos.x - r.x, dz = pos.z - r.z;
      const d = Math.hypot(dx, dz), min = r.r + CLEARANCE;
      if (d >= min) continue;
      this.contacts++;
      this.contactsBy[r.kind + (this.auto ? "" : "Player") + (this.follow?.rock === r ? "Follow" : "")] =
        (this.contactsBy[r.kind + (this.auto ? "" : "Player") + (this.follow?.rock === r ? "Follow" : "")] ?? 0) + 1;
      const nx = dx / d, nz = dz / d;
      pos.x = r.x + nx * min; pos.z = r.z + nz * min;
      h = slide(h, nx, nz);
    }
    for (let i = 5; i < body.length; i++) {
      const p = body[i], dx = pos.x - p.x, dz = pos.z - p.z, d = Math.hypot(dx, dz);
      if (d >= SELF_CLEAR || d < 1e-9) continue;
      this.selfContacts++;
      const nx = dx / d, nz = dz / d;
      pos.x = p.x + nx * SELF_CLEAR; pos.z = p.z + nz * SELF_CLEAR;
      h = slide(h, nx, nz);
    }
    return h;
  }
}

// Heading after meeting a wall with normal (nx, nz) pointing toward the head: if it was heading
// into the wall, run along it instead.
function slide(h, nx, nz) {
  const hx = Math.sin(h), hz = Math.cos(h);
  if (hx * nx + hz * nz >= 0) return h;
  let tx = -nz, tz = nx;
  if (tx * hx + tz * hz < 0) { tx = -tx; tz = -tz; }
  return Math.atan2(tx, tz);
}
