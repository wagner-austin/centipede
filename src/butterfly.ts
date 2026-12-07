/**
 * A butterfly, in one of two lives.
 *
 * Wild: it flutters about a home spot over the forest floor, now and then settling on the top of a
 * grass tuft or the soil to rest with its wings opening and closing, and it is wary: when the
 * centipede's head comes within a couple of body widths it flies off, a little slower than the
 * centipede walks. Touched by the head, an antenna or the body walking under it, it is caught.
 *
 * Companion: it keeps the centipede company, flitting about over the body, landing on a back plate
 * and riding along, hopping from plate to plate, and taking off again. While on the body its position
 * is read from that plate's pose every frame, so it moves exactly with the centipede.
 */
import * as THREE from "three";
import { newBarkHit } from "./bark-nearest.js";
import { TEMPO } from "./centipede.js";
import { BODY, PLATES, SEGMENTS } from "./dimensions.js";
import type { Species } from "./species.js";
import type { Pose } from "./trail.js";
import type { TreeLayout } from "./tree-layout.js";
import { newWallHit } from "./tree-shape.js";
import { clamp } from "./overlay/CursorState.js";
import { held, lerp, type Uniform } from "./util.js";
import { seededRandom } from "./world/random.js";
import { buildButterfly } from "./wings.js";
import type { World } from "./world.js";

const PERCH_Y = BODY.tergiteY + BODY.tergiteHalfThick + 0.004;   // the crown of a back plate, in the plate frame
const FLAP_HZ = 8;
// the centipede's own speeds are TEMPO times quicker on the wall clock, and these keep their place
// beside them: 6.4 of its seconds is faster than its dash, and 2.0 slower than its walk
const MAX_SPEED = 6.4 * TEMPO;     // faster than the centipede at a dash, so a companion never falls behind
const FLEE_SPEED = 2.0 * TEMPO;    // a startled wild one: slower than the centipede's walk, so it can be run down
/** Lively cruising speed for wild butterflies roaming clearings and tree canopies. */
export const ROAM_SPEED = 3.2;
/** Wild butterflies in the world are larger and easier to spot; caught companions shrink to the current 1.0x size. */
export const WILD_SCALE = 2.4, COMPANION_SCALE = 1.0;
export const CLOSED = 1.45, BASK = 0.22;   // wing angles above level: held together over the back, spread to the sun
const BODY_BERTH = 0.6;            // in flight a companion keeps this far from any segment's middle
/** A butterfly keeps this far off a trunk's foot or a root's steep face, as off a boulder's side. */
export const WALL_BERTH = 0.18;
export const WARY = 2.6, WARY_RESTING = 2.0;   // how close the head may come before a wild one flies off
/**
 * Caught by a touch: within this of the head or of any point along an antenna, or the body walking
 * under it (within this of a segment across, and no higher than BODY_REACH above it). Each grows a
 * little with the butterfly's own size; heights count for half, so a low flier over the path is reached.
 */
export const CATCH_HEAD = 1.0, CATCH_ANTENNA = 0.45, CATCH_BODY = 0.55, BODY_REACH = 1.1, CATCH_PER_SIZE = 0.2;

/** What a butterfly reads of the centipede. */
export interface Host {
  readonly headPose: Pose;
  readonly segPoses: readonly Pose[];
  readonly antennaPoints: readonly THREE.Vector3[];
  readonly body: {
    readonly plateMats: readonly THREE.Matrix4[];
    readonly plateQuats: readonly THREE.Quaternion[];
  };
}

/** Who else is on which plate, so two companions never share one. */
export interface PlateClaims { plateTaken(k: number, me: Butterfly): boolean }

/**
 * What a butterfly is doing. A wild one roams, comes down to rest (RestLand, then Rest) and flees;
 * a companion flies about the centipede, lands on a back plate, perches there and hops plate to plate.
 */
export enum Flight {
  Roam = "roam", RestLand = "rest-land", Rest = "rest", Flee = "flee",
  Fly = "fly", Land = "land", Perch = "perch", Hop = "hop",
}

export interface ButterflyStats {
  landings: number; hops: number; takeoffs: number; flees: number; rests: number; bodyHits: number; nonFinite: number;
}

/** How the wings and body are held this frame. */
interface Posture { readonly flapping: boolean; readonly wingGoal: number; readonly onBody: boolean; readonly resting: boolean }

const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3();
const _q = new THREE.Quaternion(), _up = new THREE.Vector3(0, 1, 0);
const _e = new THREE.Euler(0, 0, 0, "YXZ");
const _hit = newWallHit();
const _bark = newBarkHit();

/**
 * Slide p sideways off a trunk's foot or a root's steep face, to WALL_BERTH outside it, as off a
 * boulder's side.
 *
 * Args:
 *   trees (TreeLayout): the world's trees.
 *   p (THREE.Vector3): point to keep clear of walls, modified in place.
 *
 * Returns:
 *   boolean: true when p stood inside WALL_BERTH and was moved out.
 */
export function keepOffWall(trees: TreeLayout, p: THREE.Vector3): boolean {
  const w = trees.wall(p.x, p.z, true, _hit);
  if (w.dist >= WALL_BERTH) return false;
  p.x += w.nx * (WALL_BERTH - w.dist); p.z += w.nz * (WALL_BERTH - w.dist);
  return true;
}

/**
 * Push a 3D flight point outside tree bark/wood to WALL_BERTH along the nearest surface normal
 * so elevated canopy butterflies never clip into branches or upper trunks.
 */
export function keepOffWood(trees: TreeLayout, p: THREE.Vector3): boolean {
  if (!trees.insideWood(p.x, p.y, p.z, WALL_BERTH)) return false;
  const bh = trees.woodNearest(p.x, p.y, p.z, trees.woodReach, null, _bark);
  if (bh.gap >= WALL_BERTH) return false;
  const push = WALL_BERTH - bh.gap;
  p.x += bh.nx * push; p.y += bh.ny * push; p.z += bh.nz * push;
  return true;
}

export class Butterfly {
  private readonly bug: Host;
  private readonly world: World;
  readonly species: Species;
  private readonly claims: PlateClaims;
  private readonly rng: Uniform;
  private readonly root: THREE.Group;
  private readonly hinges: readonly THREE.Group[];
  private readonly scene: THREE.Scene;
  wild: boolean;
  /** Current linear visual scale: WILD_SCALE while wild in the world, easing to COMPANION_SCALE (1.0) on the centipede. */
  scale: number;
  /** A companion let go to make room: flies away, never caught again. */
  leaving = false;
  readonly home = new THREE.Vector3();
  readonly pos = new THREE.Vector3();
  readonly vel = new THREE.Vector3();
  private yaw: number;
  private pitch = 0;
  private roll = 0;
  state: Flight;
  /** Until its next decision. */
  timer: number;
  readonly goal = new THREE.Vector3();
  goalTimer = 0;
  private aroundSeg = 4;
  private flapPhase: number;
  private wing = 0.3;
  private glide = 0;
  plate = 0;
  private readonly perch = new THREE.Vector3();
  perchYaw = 0;
  private hopFrom = 0;
  private hopTo = 0;
  private hopT = 0;
  private hopYaw = 0;
  /** Seconds left of wings spread. */
  bask = 0;
  private perchTime = 0;
  private stay = 0;
  /** Seconds since it last left a plate. */
  private airborne = 10;
  private landTime = 0;
  private readonly lastSpot = new THREE.Vector3();
  readonly restSpot = new THREE.Vector3();
  private readonly noise: readonly { readonly f: number; readonly ph: number }[];
  private t = 0;
  readonly stats: ButterflyStats = { landings: 0, hops: 0, takeoffs: 0, flees: 0, rests: 0, bodyHits: 0, nonFinite: 0 };

  /**
   * Args:
   *   scene (THREE.Scene): where its model goes.
   *   bug (Host): the centipede.
   *   world (World): the ground, rocks and tufts.
   *   species (Species): what it is.
   *   home (THREE.Vector3 | null): a wild one's home spot; null for a companion, which arrives from off to one side of the head.
   *   seed (number): its own generator's seed.
   *   claims (PlateClaims): the flock, sharing out the plates.
   */
  constructor(scene: THREE.Scene, bug: Host, world: World, species: Species, home: THREE.Vector3 | null, seed: number, claims: PlateClaims) {
    this.bug = bug;
    this.world = world;
    this.species = species;
    this.claims = claims;
    this.rng = seededRandom(seed);
    const { root, hinges } = buildButterfly(species);
    this.root = root; this.hinges = hinges;
    this.scene = scene;
    scene.add(root);
    this.wild = home !== null;
    this.scale = this.wild ? WILD_SCALE : COMPANION_SCALE;
    root.scale.setScalar(this.scale);
    if (home) {
      this.home.copy(home);
      this.pos.copy(home);
      if (home.y <= 0) this.pos.y = world.ground.surface(home.x, home.z) + 0.9;
    } else {
      const h = held(bug.segPoses[0], 0, bug.segPoses.length);
      this.pos.set(h.x + 3, h.y + 1.4, h.z + 1.5);
    }
    this.yaw = this.rng() * 6.28;
    this.state = this.wild ? Flight.Roam : Flight.Fly;
    this.timer = 3 + this.rng() * 3;
    this.flapPhase = this.rng() * 6;
    this.noise = Array.from({ length: 3 }, () => ({ f: 0.6 + this.rng() * 1.8, ph: this.rng() * 6.3 }));
  }

  dispose(): void { this.scene.remove(this.root); }

  /** The world wrapped round under it: carried by (dx, dz) with everything else. */
  shift(dx: number, dz: number): void {
    for (const v of [this.pos, this.goal, this.lastSpot, this.home, this.restSpot]) { v.x += dx; v.z += dz; }
    this.root.position.x += dx; this.root.position.z += dz;
  }

  /** Caught: from now on it keeps the centipede company. */
  tame(): void {
    this.wild = false;
    this.state = Flight.Fly;
    this.timer = 2 + this.rng() * 3;
    this.goalTimer = 0;
    this.airborne = 0;
    this.vel.y = Math.max(this.vel.y, 1.2);
  }

  /**
   * Let go to make room: it flies off and away, out of reach of catching. One on the body, perched or
   * hopping, takes off from its plate to go, and that is counted as any takeoff is.
   */
  release(): void {
    if (this.state === Flight.Perch || this.state === Flight.Hop) this.stats.takeoffs++;
    this.wild = true;
    this.leaving = true;
    this.state = Flight.Flee;
    this.timer = Infinity;
  }

  /** The world position of a perch point on plate k. */
  private perchWorld(k: number, local: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
    return out.copy(local).applyMatrix4(held(this.bug.body.plateMats[k], k, this.bug.body.plateMats.length));
  }

  private taken(k: number): boolean { return this.claims.plateTaken(k, this); }

  /** A new place to flutter toward: about its home (floor clearing or tree canopy) when wild, about a segment when a companion. */
  private pickGoal(): void {
    const r = this.rng;
    if (this.wild) {
      if (this.home.y > 0) {
        const a = r() * Math.PI * 2, d = 2 + r() * 8;
        const x = this.home.x + Math.cos(a) * d, z = this.home.z + Math.sin(a) * d;
        const floor = this.world.ground.surface(x, z) + 2;
        this.goal.set(x, Math.max(floor, this.home.y + (r() - 0.5) * 10), z);
        keepOffWall(this.world.ground.trees, this.goal);
        keepOffWood(this.world.ground.trees, this.goal);
        this.goalTimer = 1.0 + r() * 1.8;
        return;
      }
      const a = r() * Math.PI * 2, d = 2 + r() * 6.5;
      const x = this.home.x + Math.cos(a) * d, z = this.home.z + Math.sin(a) * d;
      this.goal.set(x, 0, z);
      keepOffWall(this.world.ground.trees, this.goal);
      this.goal.y = this.world.ground.surface(this.goal.x, this.goal.z) + 0.5 + r() * 2.2;
      this.goalTimer = 1.0 + r() * 1.8;
      return;
    }
    this.aroundSeg = clamp(Math.round(this.aroundSeg + (r() - 0.5) * 6), 0, SEGMENTS - 1);
    const p = held(this.bug.segPoses[this.aroundSeg], this.aroundSeg, this.bug.segPoses.length);
    const side = r() < 0.5 ? -1 : 1, out = 0.4 + r() * 0.9, up = 0.5 + r() * 0.9;
    this.goal.set(p.x + p.right.x * side * out, p.y + up, p.z + p.right.z * side * out);
    this.goalTimer = 0.5 + r() * 0.9;
  }

  /**
   * Fly toward a point: steer at it with a flutter on top, then keep off the ground, rocks and body.
   * `carry` is how fast the target itself is moving: matched, so it can settle on a walking body.
   */
  private fly(dt: number, target: THREE.Vector3, speed: number, flutter: number, carry: THREE.Vector3 | null = null): void {
    // a companion closes on the centipede's moving plates as quickly as the centipede lives
    const quick = this.wild ? 1 : TEMPO;
    const want = _v.subVectors(target, this.pos).multiplyScalar(2.6 * quick);
    if (carry) want.add(carry);
    if (want.length() > speed) want.setLength(speed);
    const t = this.t, [n0, n1, n2] = [held(this.noise[0], 0, this.noise.length), held(this.noise[1], 1, this.noise.length), held(this.noise[2], 2, this.noise.length)];
    want.x += flutter * Math.sin(t * n0.f * 6.28 + n0.ph) * 0.8;
    want.y += flutter * Math.sin(t * n1.f * 6.28 + n1.ph) * 0.6;
    want.z += flutter * Math.sin(t * n2.f * 6.28 + n2.ph) * 0.8;
    this.vel.lerp(want, Math.min(1, dt * 5 * quick));
    this.pos.addScaledVector(this.vel, dt);
    this.keepClear(!this.wild && this.state === Flight.Fly, this.state === Flight.RestLand ? 0.02 : 0.12);
  }

  private keepClear(avoidBody: boolean, floorGap: number): void {
    const p = this.pos;
    keepOffWall(this.world.ground.trees, p);
    keepOffWood(this.world.ground.trees, p);
    const floor = this.world.ground.surface(p.x, p.z) + floorGap;
    if (p.y < floor) { p.y = floor; this.vel.y = Math.max(this.vel.y, 0); }
    for (const r of this.world.rocks) {
      if (Math.hypot(p.x - r.x, p.z - r.z) >= r.r + 0.18) continue;
      const top = r.y + held(r.env[0], 0, r.env.length) + 0.14;
      if (p.y < top) { p.y = top; this.vel.y = Math.max(this.vel.y, 0); }
    }
    if (!avoidBody) return;
    for (const s of this.bug.segPoses) {
      const d = Math.hypot(p.x - s.x, p.y - s.y, p.z - s.z);
      if (d < BODY_BERTH) {
        // the body walked into it: lift up and away, and climb (leaving a plate it starts on the
        // body; only a brush once clear of it counts)
        if (d < 0.2 && this.airborne > 0.4) this.stats.bodyHits++;
        _w.set(p.x - s.x, Math.abs(p.y - s.y) + 0.15, p.z - s.z).setLength(BODY_BERTH - d);
        p.add(_w);
        this.vel.y = Math.max(this.vel.y, 0.9);
      }
    }
  }

  /** On a plate, just landed or after a hop; how long it stays on the body counts from the landing. */
  private startPerch(k: number, landed: boolean): void {
    this.plate = k;
    this.state = Flight.Perch;
    if (landed) { this.perchTime = 0; this.stay = 12 + this.rng() * 12; }
    this.timer = 3 + this.rng() * 3;
  }

  private takeOff(): void {
    this.state = Flight.Fly;
    this.stats.takeoffs++;
    this.airborne = 0;
    this.vel.set((this.rng() - 0.5) * 1.5, 1.6 + this.rng() * 0.6, (this.rng() - 0.5) * 1.5);
    this.timer = 2 + this.rng() * 2.5;
    this.goalTimer = 0;
  }

  /** How near the centipede's head is, heights counting for half. */
  headDistance(): number {
    const h = this.bug.headPose, p = this.pos;
    return Math.hypot(p.x - h.x, (p.y - h.y) * 0.5, p.z - h.z);
  }

  /** Whether the head or an antenna touches it, or the body walks under it. */
  caught(): boolean {
    const p = this.pos, grow = CATCH_PER_SIZE * this.species.size;
    if (this.headDistance() < CATCH_HEAD + grow) return true;
    const ant = CATCH_ANTENNA + grow;
    if (this.bug.antennaPoints.some(a => Math.hypot(p.x - a.x, (p.y - a.y) * 0.5, p.z - a.z) < ant)) return true;
    const body = CATCH_BODY + grow;
    return this.bug.segPoses.some(s => {
      const up = p.y - s.y;
      return up > -0.3 && up < BODY_REACH && Math.hypot(p.x - s.x, p.z - s.z) < body;
    });
  }

  private updateWild(dt: number): Posture {
    const r = this.rng, st = this.stats;
    let flapping = true, wingGoal = 0.3;
    if (this.state !== Flight.Flee && this.headDistance() < (this.state === Flight.Rest ? WARY_RESTING : WARY)) {
      this.state = Flight.Flee; this.timer = 1.4 + r() * 0.8; st.flees++;
      this.vel.y = Math.max(this.vel.y, 0.8);
    }
    if (this.state === Flight.Roam) {
      this.goalTimer -= dt;
      if (this.goalTimer <= 0) this.pickGoal();
      this.fly(dt, this.goal, ROAM_SPEED, 1);
      this.timer -= dt;
      if (this.timer <= 0) this.chooseRest();
    } else if (this.state === Flight.RestLand) {
      this.landTime += dt;
      const flat = Math.hypot(this.restSpot.x - this.pos.x, this.restSpot.z - this.pos.z);
      _b.copy(this.restSpot); _b.y += flat > 0.15 ? 0.35 : 0;
      this.fly(dt, _b, ROAM_SPEED, flat > 0.4 ? 0.6 : 0.1);
      wingGoal = 0.5;
      if (this.pos.distanceTo(this.restSpot) < 0.05) {
        this.state = Flight.Rest; this.timer = 6 + r() * 8; st.rests++;
        this.pos.copy(this.restSpot); this.vel.set(0, 0, 0);
        this.perchYaw = r() * Math.PI * 2;
      } else if (this.landTime > 5) { this.state = Flight.Roam; this.timer = 2; }
    } else if (this.state === Flight.Rest) {
      flapping = false;
      this.vel.set(0, 0, 0);
      if (this.bask > 0) this.bask -= dt; else if (r() < dt * 0.6) this.bask = 0.8 + r() * 1.5;
      wingGoal = this.bask > 0 ? BASK : CLOSED;
      this.timer -= dt;
      if (this.timer <= 0) { this.state = Flight.Roam; this.timer = 4 + r() * 5; this.vel.y = 1.2; }
    } else {
      this.flee(dt);
    }
    return { flapping, wingGoal, onBody: false, resting: this.state === Flight.Rest };
  }

  /** Settle a while: on nearby tree bark when tree-dwelling, else on a nearby grass tuft or the soil. */
  private chooseRest(): void {
    const r = this.rng;
    if (this.home.y > 0) {
      const trees = this.world.ground.trees;
      const bh = trees.woodNearest(this.pos.x, this.pos.y, this.pos.z, trees.woodReach, null, _bark);
      if (Number.isFinite(bh.gap)) {
        const off = WALL_BERTH + 0.04;
        this.restSpot.set(bh.x + bh.nx * off, bh.y + bh.ny * off, bh.z + bh.nz * off);
        this.state = Flight.RestLand; this.landTime = 0;
        return;
      }
    }
    const tuft = this.world.chunks.tuftsNear(this.home.x, this.home.z, 4)[0];
    if (tuft && r() < 0.75) {
      const a = r() * Math.PI * 2, d = r() * tuft.r * 0.6;
      this.restSpot.set(tuft.x + Math.cos(a) * d, tuft.y + tuft.h * 0.62, tuft.z + Math.sin(a) * d);
    } else {
      const a = r() * Math.PI * 2, d = r() * 2;
      const x = this.home.x + Math.cos(a) * d, z = this.home.z + Math.sin(a) * d;
      this.restSpot.set(x, 0, z);
      keepOffWall(this.world.ground.trees, this.restSpot);
      this.restSpot.y = this.world.ground.surface(this.restSpot.x, this.restSpot.z) + 0.02;
    }
    this.state = Flight.RestLand; this.landTime = 0;
  }

  /** Away from the head and up, then it settles where it ended up (one let go never does). */
  private flee(dt: number): void {
    const h = this.bug.headPose;
    _a.set(this.pos.x - h.x, 0, this.pos.z - h.z);
    if (_a.lengthSq() < 1e-6) _a.set(1, 0, 0);
    _a.setLength(3);
    _b.copy(this.pos).add(_a);
    const floorY = this.world.ground.surface(_b.x, _b.z);
    const baseY = this.home.y > 0 ? Math.max(floorY + 2, this.home.y) : floorY;
    _b.y = baseY + (this.leaving ? 2 : 0.7) + 0.3 * Math.sin(this.t * 3);
    this.fly(dt, _b, FLEE_SPEED, 0.8);
    this.timer -= dt;
    if (this.timer <= 0) {
      this.home.set(this.pos.x, this.home.y > 0 ? this.pos.y : 0, this.pos.z);
      this.state = Flight.Roam; this.timer = 3 + this.rng() * 4; this.goalTimer = 0;
    }
  }

  private updateCompanion(dt: number): Posture {
    const r = this.rng, st = this.stats;
    let flapping = true, wingGoal = 0.3;
    if (this.state === Flight.Fly) {
      this.goalTimer -= dt;
      if (this.goalTimer <= 0) this.pickGoal();
      this.fly(dt, this.goal, MAX_SPEED, 1);
      this.timer -= dt;
      if (this.timer <= 0) {
        // choose a back plate that is free, not the first behind the head
        const k = 1 + Math.floor(r() * (PLATES - 1));
        if (!this.taken(k)) {
          this.plate = k;
          this.perch.set((r() - 0.5) * 0.08, PERCH_Y, (r() - 0.5) * 0.16);
          this.perchYaw = r() < 0.7 ? (r() - 0.5) * 0.8 : Math.PI + (r() - 0.5) * 0.8;
          this.state = Flight.Land;
          this.landTime = 0;
        } else this.timer = 1;
      }
    } else if (this.state === Flight.Land) {
      const spot = this.perchWorld(this.plate, this.perch, _a);
      // the plate's own velocity, so it can match a walking centipede's pace as it comes down
      if (this.landTime > 0) _c.subVectors(spot, this.lastSpot).divideScalar(dt); else _c.set(0, 0, 0);
      this.lastSpot.copy(spot);
      this.landTime += dt;
      const flat = Math.hypot(spot.x - this.pos.x, spot.z - this.pos.z);
      // come in from above: hover over the plate first, then drop on to it
      _b.copy(spot); _b.y += flat > 0.1 ? 0.3 : 0;
      this.fly(dt, _b, MAX_SPEED, flat > 0.4 ? 0.6 : 0.15, _c);
      if (this.landTime > 6 || this.taken(this.plate)) { this.state = Flight.Fly; this.timer = 2; }
      else if (this.pos.distanceTo(spot) < 0.04) { st.landings++; this.startPerch(this.plate, true); }
      wingGoal = 0.5;
    } else if (this.state === Flight.Perch) {
      this.perchTime += dt;
      this.perchWorld(this.plate, this.perch, this.pos);
      this.vel.set(0, 0, 0);
      flapping = false;
      if (this.bask > 0) this.bask -= dt; else if (r() < dt * 0.25) this.bask = 1 + r() * 1.8;
      wingGoal = this.bask > 0 ? BASK : CLOSED;
      this.timer -= dt;
      if (this.timer <= 0) {
        if (this.perchTime > this.stay) this.takeOff();
        else this.tryHop();
      }
    } else {
      this.hopT += dt / 0.42;
      const k = clamp(this.hopT, 0, 1);
      this.perchWorld(this.hopFrom, this.perch, _a);
      this.perchWorld(this.hopTo, this.perch, _b);
      this.pos.lerpVectors(_a, _b, k);
      this.pos.y += 0.13 * Math.sin(Math.PI * k);
      this.perchYaw = lerp(this.perchYaw, this.hopYaw, Math.min(1, dt * 12));
      if (this.hopT >= 1) { st.hops++; this.startPerch(this.hopTo, false); }
    }
    return { flapping, wingGoal, onBody: this.state === Flight.Perch || this.state === Flight.Hop, resting: false };
  }

  /** Walk on along the body: a short fluttering hop to a neighbouring plate, if it is down and free. */
  private tryHop(): void {
    const r = this.rng;
    const to = clamp(this.plate + (r() < 0.5 ? -1 : 1), 1, PLATES - 1);
    if (to !== this.plate && !this.taken(to)) {
      this.hopFrom = this.plate; this.hopTo = to; this.hopT = 0;
      this.hopYaw = to < this.plate ? (r() - 0.5) * 0.5 : Math.PI + (r() - 0.5) * 0.5;
      this.state = Flight.Hop;
    } else this.timer = 0.6;
  }

  /** The plate it sits on, or is landing on or hopping to (for sharing plates in a flock), or -1. */
  claimedPlate(): number {
    if (this.state === Flight.Perch || this.state === Flight.Land) return this.plate;
    if (this.state === Flight.Hop) return this.hopTo;
    return -1;
  }

  /** Advance one frame: behaviour, wings and the model's pose. */
  update(dt: number): void {
    this.t += dt;
    const r = this.rng, st = this.stats;
    this.airborne += dt;
    const { flapping, wingGoal, onBody, resting } = this.wild ? this.updateWild(dt) : this.updateCompanion(dt);

    // the wings: a quick flap in flight with the odd glide; closed or basking at rest
    if (flapping) {
      if (this.glide > 0) this.glide -= dt;
      else if ((this.state === Flight.Fly || this.state === Flight.Roam) && r() < dt * 0.5) this.glide = 0.25 + r() * 0.35;
      this.flapPhase += dt * FLAP_HZ * Math.PI * 2 * (this.glide > 0 ? 0 : 1);
      this.wing = this.glide > 0 ? lerp(this.wing, 0.12, Math.min(1, dt * 10)) : 0.35 + 0.95 * Math.sin(this.flapPhase);
    } else {
      this.wing = lerp(this.wing, wingGoal, Math.min(1, dt * 3));
    }
    for (const h of this.hinges) h.rotation.z = this.wing;

    // the body: scale smoothly between larger wild world size and smaller 1.0x companion size
    this.scale = lerp(this.scale, this.wild ? WILD_SCALE : COMPANION_SCALE, Math.min(1, dt * 3.5));
    this.root.scale.setScalar(this.scale);
    // on a plate it takes the plate's attitude; at rest on the ground it sits level; in the
    // air it faces where it flies, tilted nose-up, banking into turns, bobbing with each wing beat
    this.root.position.copy(this.pos);
    if (onBody) {
      const k = this.state === Flight.Hop ? (this.hopT > 0.5 ? this.hopTo : this.hopFrom) : this.plate;
      this.root.quaternion.copy(held(this.bug.body.plateQuats[k], k, this.bug.body.plateQuats.length)).multiply(_q.setFromAxisAngle(_up, this.perchYaw));
    } else if (resting) {
      this.root.quaternion.setFromAxisAngle(_up, this.perchYaw);
    } else {
      this.attitude(dt);
    }

    if (!Number.isFinite(this.pos.x + this.pos.y + this.pos.z)) st.nonFinite++;
  }

  /** In flight: facing where it flies, nose up, banked into turns, bobbing with each beat. */
  private attitude(dt: number): void {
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
    if (this.glide <= 0) this.root.position.y -= 0.02 * Math.sin(this.flapPhase);
  }
}
