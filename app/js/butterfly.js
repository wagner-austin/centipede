// A butterfly, in one of two lives.
//
// Wild: it flutters about a home spot over the forest floor, now and then settling on the top of a
// grass tuft or the soil to rest with its wings opening and closing, and it is wary: when the
// centipede's head comes within a couple of body widths it flies off, a little slower than the centipede walks. Touched by
// the head or an antenna tip, it is caught, and joins the flock.
//
// Companion: it keeps the centipede company, flitting about over the body, landing on a back plate
// and riding along, hopping from plate to plate, and taking off again; it is startled off when its
// plate rears up. While on the body its position is read from that plate's pose every frame, so it
// moves exactly with the centipede.
import * as THREE from "three";
import { BODY, PLATES, SEGMENTS, plateS } from "./model.js";
import { clamp, lerp, mulberry32 } from "./util.js";
import { buildButterfly } from "./wings.js";

const PERCH_Y = BODY.tergiteY + BODY.tergiteHalfThick + 0.004;   // the crown of a back plate, in the plate frame
const FLAP_HZ = 8;
const MAX_SPEED = 6.4;             // faster than the centipede at a dash, so a companion never falls behind
const FLEE_SPEED = 2.0;            // a startled wild one: slower than the centipede's walk, so it can be run down
const CLOSED = 1.45, BASK = 0.22;  // wing angles above level: held together over the back, spread to the sun
const BODY_BERTH = 0.6;            // in flight a companion keeps this far from any segment's middle
const WARY = 2.6, WARY_RESTING = 2.0;   // how close the head may come before a wild one flies off
// Caught by a touch: within this of the head or of any point along an antenna, or the body walking
// under it (within this of a segment across, and no higher than BODY_REACH above it). Each grows a
// little with the butterfly's own size; heights count for half, so a low flier over the path is reached.
const CATCH_HEAD = 1.0, CATCH_ANTENNA = 0.45, CATCH_BODY = 0.55, BODY_REACH = 1.1, CATCH_PER_SIZE = 0.2;

export class Butterfly {
  // opts: { wild: bool, home: Vector3 (wild), seed, flock (shares plates among companions) }
  constructor(scene, bug, world, species, opts = {}) {
    this.bug = bug;
    this.world = world;
    this.ground = world.ground;
    this.rocks = world.rocks;
    this.species = species;
    this.flock = opts.flock ?? null;
    this.rng = mulberry32(opts.seed ?? 23);
    const { root, hinges } = buildButterfly(species);
    this.root = root; this.hinges = hinges;
    this.scene = scene;
    scene.add(root);
    this.wild = !!opts.wild;
    this.leaving = false;          // a companion let go to make room: flies away, never caught again
    this.home = new THREE.Vector3();
    this.pos = new THREE.Vector3();
    if (this.wild) {
      this.home.copy(opts.home);
      this.pos.copy(opts.home).add(new THREE.Vector3(0, 0.9, 0));
    } else {
      // it arrives from off to one side of the head
      const h = bug.segPoses[0];
      this.pos.set(h.x + 3, h.y + 1.4, h.z + 1.5);
    }
    this.vel = new THREE.Vector3();
    this.yaw = this.rng() * 6.28; this.pitch = 0; this.roll = 0;
    this.state = this.wild ? "roam" : "fly";
    this.timer = 3 + this.rng() * 3;          // until it next decides to land
    this.goal = new THREE.Vector3();
    this.goalTimer = 0;
    this.aroundSeg = 4;
    this.flapPhase = this.rng() * 6;
    this.wing = 0.3;
    this.glide = 0;
    this.plate = 0; this.perch = new THREE.Vector3(); this.perchYaw = 0;
    this.hopFrom = 0; this.hopTo = 0; this.hopT = 0; this.hopYaw = 0;
    this.bask = 0;                             // seconds left of wings spread
    this.perchTime = 0; this.stay = 0;
    this.airborne = 10;                        // seconds since it last left a plate
    this.landTime = 0; this.lastSpot = new THREE.Vector3();
    this.restSpot = new THREE.Vector3();
    this.noise = Array.from({ length: 6 }, () => ({ f: 0.6 + this.rng() * 1.8, ph: this.rng() * 6.3 }));
    this.t = 0;
    this.stats = { landings: 0, hops: 0, takeoffs: 0, startled: 0, flyFrames: 0, perchFrames: 0, flees: 0, rests: 0,
      maxDist: 0, groundHits: 0, bodyHits: 0, minBodyGap: Infinity, nonFinite: 0 };
  }

  dispose() { this.scene.remove(this.root); }

  // the world wrapped round under it: carried by (dx, dz) with everything else
  shift(dx, dz) {
    for (const v of [this.pos, this.goal, this.lastSpot, this.home, this.restSpot]) { v.x += dx; v.z += dz; }
    this.root.position.x += dx; this.root.position.z += dz;
  }

  // Caught: from now on it keeps the centipede company.
  tame() {
    this.wild = false;
    this.state = "fly";
    this.timer = 2 + this.rng() * 3;
    this.goalTimer = 0;
    this.airborne = 0;
    this.vel.y = Math.max(this.vel.y, 1.2);
  }

  // the world position of a perch point on plate k
  perchWorld(k, local, out) { return out.copy(local).applyMatrix4(this.bug.plateMats[k]); }

  taken(k) { return this.flock ? this.flock.plateTaken(k, this) : false; }

  pickGoal() {
    const r = this.rng;
    if (this.wild) {
      const a = r() * Math.PI * 2, d = r() * 2.4;
      const x = this.home.x + Math.cos(a) * d, z = this.home.z + Math.sin(a) * d;
      this.goal.set(x, this.ground.surface(x, z) + 0.35 + r() * 0.8, z);
      this.goalTimer = 0.6 + r() * 1.2;
      return;
    }
    this.aroundSeg = clamp(Math.round(this.aroundSeg + (r() - 0.5) * 6), 0, SEGMENTS - 1);
    const p = this.bug.segPoses[this.aroundSeg];
    const side = r() < 0.5 ? -1 : 1, out = 0.4 + r() * 0.9, up = 0.5 + r() * 0.9;
    this.goal.set(p.x + Math.cos(p.yaw) * side * out, p.y + up, p.z - Math.sin(p.yaw) * side * out);
    this.goalTimer = 0.5 + r() * 0.9;
  }

  // Flying toward a point: steer at it with a flutter on top, then keep off the ground, rocks and body.
  // `carry` is how fast the target itself is moving: matched, so it can settle on a walking body.
  fly(dt, target, speed, flutter, carry = null) {
    const want = _v.subVectors(target, this.pos).multiplyScalar(2.6);
    if (carry) want.add(carry);
    if (want.length() > speed) want.setLength(speed);
    const n = this.noise, t = this.t;
    want.x += flutter * Math.sin(t * n[0].f * 6.28 + n[0].ph) * 0.8;
    want.y += flutter * Math.sin(t * n[1].f * 6.28 + n[1].ph) * 0.6;
    want.z += flutter * Math.sin(t * n[2].f * 6.28 + n[2].ph) * 0.8;
    this.vel.lerp(want, Math.min(1, dt * 5));
    this.pos.addScaledVector(this.vel, dt);
    this.keepClear(!this.wild && this.state === "fly", this.state === "rest-land" ? 0.02 : 0.12);
  }

  keepClear(avoidBody, floorGap) {
    const p = this.pos;
    const floor = this.ground.surface(p.x, p.z) + floorGap;
    if (p.y < floor) { p.y = floor; this.vel.y = Math.max(this.vel.y, 0); }
    for (const r of this.rocks) {
      if (Math.abs(p.x - r.x) > r.r + 0.2 || Math.abs(p.z - r.z) > r.r + 0.2) continue;
      if (Math.hypot(p.x - r.x, p.z - r.z) < r.r + 0.18) {
        const top = r.y + r.env[0] + 0.14;
        if (p.y < top) { p.y = top; this.vel.y = Math.max(this.vel.y, 0); }
      }
    }
    if (!avoidBody) return;
    let gap = Infinity;
    for (const s of this.bug.segPoses) {
      const d = Math.hypot(p.x - s.x, p.y - s.y, p.z - s.z);
      gap = Math.min(gap, d);
      if (d < BODY_BERTH) {
        // the body walked into it: lift up and away from the plate, and climb
        // (leaving a plate it starts on the body; only a brush once clear of it counts)
        if (d < 0.2 && this.airborne > 0.4) this.stats.bodyHits++;
        _w.set(p.x - s.x, Math.abs(p.y - s.y) + 0.15, p.z - s.z).setLength(BODY_BERTH - d);
        p.add(_w);
        this.vel.y = Math.max(this.vel.y, 0.9);
      }
    }
    if (this.airborne > 0.4) this.stats.minBodyGap = Math.min(this.stats.minBodyGap, gap);
  }

  // on a plate, just landed or after a hop; how long it stays on the body counts from the landing
  startPerch(k, landed) {
    this.plate = k;
    this.state = "perch";
    if (landed) { this.perchTime = 0; this.stay = 12 + this.rng() * 12; }
    this.timer = 3 + this.rng() * 3;          // until the next hop or take-off decision
  }

  takeOff(startled) {
    this.state = this.wild ? "roam" : "fly";
    this.stats.takeoffs++;
    if (startled) this.stats.startled++;
    this.airborne = 0;
    this.vel.set((this.rng() - 0.5) * 1.5, 1.6 + this.rng() * 0.6, (this.rng() - 0.5) * 1.5);
    this.timer = 2 + this.rng() * 2.5;
    this.goalTimer = 0;
  }

  // How near the centipede's head is, heights counting for half.
  headDistance() {
    const h = this.bug.headPose, p = this.pos;
    return Math.hypot(p.x - h.x, (p.y - h.y) * 0.5, p.z - h.z);
  }

  // A wild one is caught when the head or an antenna touches it, or the body walks under it.
  caught() {
    if (!this.wild || this.leaving) return false;
    const p = this.pos, bug = this.bug, grow = CATCH_PER_SIZE * this.species.size;
    if (this.headDistance() < CATCH_HEAD + grow) return true;
    const ant = CATCH_ANTENNA + grow;
    for (const a of bug.antennaPoints) {
      if (Math.hypot(p.x - a.x, (p.y - a.y) * 0.5, p.z - a.z) < ant) return true;
    }
    const body = CATCH_BODY + grow;
    for (const s of bug.segPoses) {
      const up = p.y - s.y;
      if (up > -0.3 && up < BODY_REACH && Math.hypot(p.x - s.x, p.z - s.z) < body) return true;
    }
    return false;
  }

  updateWild(dt) {
    const r = this.rng, st = this.stats;
    const head = this.headDistance();
    const h = this.bug.headPose;
    let flapping = true, wingGoal = 0.3;
    if (this.state !== "flee" && head < (this.state === "rest" ? WARY_RESTING : WARY)) {
      this.state = "flee"; this.timer = 1.4 + r() * 0.8; st.flees++;
      this.vel.y = Math.max(this.vel.y, 0.8);
    }
    if (this.state === "roam") {
      st.flyFrames++;
      this.goalTimer -= dt;
      if (this.goalTimer <= 0) this.pickGoal();
      this.fly(dt, this.goal, 1.8, 1);
      this.timer -= dt;
      if (this.timer <= 0) {
        // settle a while: on the top of a nearby grass tuft if there is one, else on the soil
        const tuft = this.world.chunks.tuftsNear(this.home.x, this.home.z, 4)[0];
        if (tuft && r() < 0.75) {
          const a = r() * Math.PI * 2, d = r() * tuft.r * 0.6;
          this.restSpot.set(tuft.x + Math.cos(a) * d, tuft.y + tuft.h * 0.62, tuft.z + Math.sin(a) * d);
        } else {
          const a = r() * Math.PI * 2, d = r() * 2;
          const x = this.home.x + Math.cos(a) * d, z = this.home.z + Math.sin(a) * d;
          this.restSpot.set(x, this.ground.surface(x, z) + 0.02, z);
        }
        this.state = "rest-land"; this.landTime = 0;
      }
    } else if (this.state === "rest-land") {
      st.flyFrames++;
      this.landTime += dt;
      const flat = Math.hypot(this.restSpot.x - this.pos.x, this.restSpot.z - this.pos.z);
      _b.copy(this.restSpot); _b.y += flat > 0.15 ? 0.35 : 0;
      this.fly(dt, _b, 1.8, flat > 0.4 ? 0.6 : 0.1);
      wingGoal = 0.5;
      if (this.pos.distanceTo(this.restSpot) < 0.05) {
        this.state = "rest"; this.timer = 6 + r() * 8; st.rests++;
        this.pos.copy(this.restSpot); this.vel.set(0, 0, 0);
        this.perchYaw = r() * Math.PI * 2;
      } else if (this.landTime > 5) { this.state = "roam"; this.timer = 2; }
    } else if (this.state === "rest") {
      st.perchFrames++;
      flapping = false;
      this.vel.set(0, 0, 0);
      if (this.bask > 0) this.bask -= dt; else if (r() < dt * 0.6) this.bask = 0.8 + r() * 1.5;
      wingGoal = this.bask > 0 ? BASK : CLOSED;
      this.timer -= dt;
      if (this.timer <= 0) { this.state = "roam"; this.timer = 4 + r() * 5; this.vel.y = 1.2; }
    } else if (this.state === "flee") {
      st.flyFrames++;
      // away from the head and up, then it settles where it ended up
      _a.set(this.pos.x - h.x, 0, this.pos.z - h.z);
      if (_a.lengthSq() < 1e-6) _a.set(1, 0, 0);
      _a.setLength(3);
      _b.copy(this.pos).add(_a);
      _b.y = this.ground.surface(_b.x, _b.z) + (this.leaving ? 2 : 0.7) + 0.3 * Math.sin(this.t * 3);
      this.fly(dt, _b, FLEE_SPEED, 0.8);
      this.timer -= dt;
      if (this.timer <= 0) {
        this.home.set(this.pos.x, 0, this.pos.z);
        this.state = "roam"; this.timer = 3 + r() * 4; this.goalTimer = 0;
      }
    }
    return { flapping, wingGoal, onBody: false, resting: this.state === "rest" };
  }

  updateCompanion(dt) {
    const r = this.rng, st = this.stats, bug = this.bug;
    const raisedUnder = k => bug.trail.liftAt(plateS(k)) > 0.03;
    let flapping = true, wingGoal = 0.3;
    if (this.state === "fly") {
      st.flyFrames++;
      this.goalTimer -= dt;
      if (this.goalTimer <= 0) this.pickGoal();
      this.fly(dt, this.goal, MAX_SPEED, 1);
      this.timer -= dt;
      if (this.timer <= 0) {
        // choose a back plate that is on the ground and free, not the first behind the head
        const k = 1 + Math.floor(r() * (PLATES - 1));
        if (!raisedUnder(k) && !this.taken(k)) {
          this.plate = k;
          this.perch.set((r() - 0.5) * 0.08, PERCH_Y, (r() - 0.5) * 0.16);
          this.perchYaw = r() < 0.7 ? (r() - 0.5) * 0.8 : Math.PI + (r() - 0.5) * 0.8;
          this.state = "land";
          this.landTime = 0;
        } else this.timer = 1;
      }
    } else if (this.state === "land") {
      st.flyFrames++;
      const spot = this.perchWorld(this.plate, this.perch, _a);
      // the plate's own velocity, so it can match a walking centipede's pace as it comes down
      if (this.landTime > 0) _c.subVectors(spot, this.lastSpot).divideScalar(dt); else _c.set(0, 0, 0);
      this.lastSpot.copy(spot);
      this.landTime += dt;
      const flat = Math.hypot(spot.x - this.pos.x, spot.z - this.pos.z);
      // come in from above: hover over the plate first, then drop on to it
      _b.copy(spot); _b.y += flat > 0.1 ? 0.3 : 0;
      this.fly(dt, _b, MAX_SPEED, flat > 0.4 ? 0.6 : 0.15, _c);
      if (raisedUnder(this.plate) || this.landTime > 6 || this.taken(this.plate)) { this.state = "fly"; this.timer = 2; }
      else if (this.pos.distanceTo(spot) < 0.04) { st.landings++; this.startPerch(this.plate, true); }
      wingGoal = 0.5;
    } else if (this.state === "perch") {
      st.perchFrames++;
      this.perchTime += dt;
      this.perchWorld(this.plate, this.perch, this.pos);
      this.vel.set(0, 0, 0);
      flapping = false;
      if (this.bask > 0) this.bask -= dt; else if (r() < dt * 0.25) this.bask = 1 + r() * 1.8;
      wingGoal = this.bask > 0 ? BASK : CLOSED;
      this.timer -= dt;
      if (raisedUnder(this.plate)) this.takeOff(true);
      else if (this.timer <= 0) {
        if (this.perchTime > this.stay) this.takeOff(false);
        else {
          // walk on along the body: a short fluttering hop to a neighbouring plate
          const to = clamp(this.plate + (r() < 0.5 ? -1 : 1), 1, PLATES - 1);
          if (to !== this.plate && !raisedUnder(to) && !this.taken(to)) {
            this.hopFrom = this.plate; this.hopTo = to; this.hopT = 0;
            this.hopYaw = to < this.plate ? (r() - 0.5) * 0.5 : Math.PI + (r() - 0.5) * 0.5;
            this.state = "hop";
          } else this.timer = 0.6;
        }
      }
    } else if (this.state === "hop") {
      st.perchFrames++;
      this.hopT += dt / 0.42;
      const k = clamp(this.hopT, 0, 1);
      this.perchWorld(this.hopFrom, this.perch, _a);
      this.perchWorld(this.hopTo, this.perch, _b);
      this.pos.lerpVectors(_a, _b, k);
      this.pos.y += 0.13 * Math.sin(Math.PI * k);
      this.perchYaw = lerp(this.perchYaw, this.hopYaw, Math.min(1, dt * 12));
      if (this.hopT >= 1) { st.hops++; this.startPerch(this.hopTo, false); }
    }
    return { flapping, wingGoal, onBody: this.state === "perch" || this.state === "hop", resting: false };
  }

  // the plate it sits on, or is landing on or hopping to (for sharing plates in a flock)
  claimedPlate() {
    if (this.wild) return -1;
    if (this.state === "perch" || this.state === "land") return this.plate;
    if (this.state === "hop") return this.hopTo;
    return -1;
  }

  update(dt) {
    this.t += dt;
    const r = this.rng, st = this.stats, bug = this.bug;
    this.airborne += dt;
    const { flapping, wingGoal, onBody, resting } = this.wild ? this.updateWild(dt) : this.updateCompanion(dt);

    // the wings: a quick flap in flight with the odd glide; closed or basking at rest
    if (flapping) {
      if (this.glide > 0) this.glide -= dt;
      else if ((this.state === "fly" || this.state === "roam") && r() < dt * 0.5) this.glide = 0.25 + r() * 0.35;
      this.flapPhase += dt * FLAP_HZ * Math.PI * 2 * (this.glide > 0 ? 0 : 1);
      this.wing = this.glide > 0 ? lerp(this.wing, 0.12, Math.min(1, dt * 10)) : 0.35 + 0.95 * Math.sin(this.flapPhase);
    } else {
      this.wing = lerp(this.wing, wingGoal, Math.min(1, dt * 3));
    }
    for (const h of this.hinges) h.rotation.z = this.wing;

    // the body: on a plate it takes the plate's attitude; at rest on the ground it sits level; in the
    // air it faces where it flies, tilted nose-up, banking into turns, bobbing with each wing beat
    if (onBody) {
      const k = this.state === "hop" && this.hopT > 0.5 ? this.hopTo : this.state === "hop" ? this.hopFrom : this.plate;
      this.root.quaternion.copy(bug.plateQuats[k]).multiply(_q.setFromAxisAngle(_up, this.perchYaw));
      this.root.position.copy(this.pos);
    } else if (resting) {
      this.root.quaternion.setFromAxisAngle(_up, this.perchYaw);
      this.root.position.copy(this.pos);
    } else {
      const sp = Math.hypot(this.vel.x, this.vel.z);
      if (sp > 0.05) {
        const want = Math.atan2(this.vel.x, this.vel.z);
        const turn = Math.atan2(Math.sin(want - this.yaw), Math.cos(want - this.yaw));
        this.yaw += turn * Math.min(1, dt * 6);
        this.roll = lerp(this.roll, clamp(-turn * 1.2, -0.6, 0.6), Math.min(1, dt * 5));
      }
      this.pitch = lerp(this.pitch, -0.35 - clamp(this.vel.y * 0.2, -0.3, 0.3), Math.min(1, dt * 4));
      _e.set(this.pitch, this.yaw, this.roll, "YXZ");
      this.root.quaternion.setFromEuler(_e);
      this.root.position.copy(this.pos);
      if (this.glide <= 0) this.root.position.y -= 0.02 * Math.sin(this.flapPhase);
    }

    const head = bug.segPoses[0];
    st.maxDist = Math.max(st.maxDist, Math.hypot(this.pos.x - head.x, this.pos.z - head.z));
    if (!onBody && !resting && this.state !== "rest-land" && this.pos.y < this.ground.surface(this.pos.x, this.pos.z) + 0.05) st.groundHits++;
    if (!Number.isFinite(this.pos.x + this.pos.y + this.pos.z)) st.nonFinite++;
  }
}

const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3();
const _q = new THREE.Quaternion(), _up = new THREE.Vector3(0, 1, 0);
const _e = new THREE.Euler(0, 0, 0, "YXZ");
