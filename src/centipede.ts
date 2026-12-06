/**
 * The animal: moves the head, steps the legs (gait.ts), and poses plates, flank, legs, head and
 * feelers. Feet stand on the real surface (soil or stone); the body rides the ground's smoothed body
 * surface, so it climbs over low stones. Holding the threat posture raises the front of the body with
 * its first legs off the ground, opens the forcipules and lifts the ultimate legs.
 */
import * as THREE from "three";
import { AntennalSensing } from "./antenna-sensing.js";
import { Body } from "./body.js";
import { BODY, BODY_H, SEGMENTS, legScale, segS, segWidth } from "./dimensions.js";
import { FEELER_STEP, type FeelerFrame, type Feelers } from "./feeler-motion.js";
import { ANTENNA_POINTS, settleFeelers, stepFeelers, writeAntennae, writeUltimate } from "./feelers.js";
import { Gait, duty, stride } from "./gait.js";
import { measure } from "./measure.js";
import type { Model } from "./model.js";
import type { Obstacle } from "./rocks.js";
import { writeBody, writeLegs } from "./skeleton.js";
import { newStats, type BugStats } from "./stats.js";
import { OWN_STEP, Pace, Steering, climbing } from "./steering.js";
import { SurfaceKind } from "./surface.js";
import type { Ground } from "./ground.js";
import type { StartPose } from "./start.js";
import type { Stone } from "./stones.js";
import { terrainHeight } from "./terrain.js";
import { newPathPoint, newPose, poseMatrix, swayAt, type PathPoint, type Pose } from "./trail.js";
import { clamp } from "./overlay/CursorState.js";
import { angleDiff, held, lerp } from "./util.js";
import { seededRandom } from "./world/random.js";

/** Where the body rides over the head before and after a step (Trail.overHead). */
const _before = new THREE.Vector3(), _after = new THREE.Vector3(), _centreUp = new THREE.Vector3(), _mid = newPathPoint();

/**
 * How many of its own seconds the centipede lives through in each second of the wall clock. Its walk,
 * gait and steering are tuned in its own seconds; at 3 every speed, step, turn and pause they make is
 * three times as quick on screen, while every path it draws on the ground keeps its shape. What keeps
 * pace with it from outside (the camera, a companion butterfly) scales by the same. Its feelers do not:
 * they move on the game's clock (feeler-motion.ts).
 */
export const TEMPO = 3;

/** The centipede's own seconds between two of its feelers' steps: FEELER_STEP of the game's clock. */
const FEEL_SPAN = TEMPO * FEELER_STEP;
/** Bark this far above the soil (past CONTACT_CAP walkable root flares) steers in 3D even on flat branch tops. */
const ELEVATED_BARK = 6;
/** Rescue creep share on bark when every leg loses foothold at a thin tip so the head can still turn and back off. */
const BARK_RESCUE_PROPULSION = 0.15;
/** Whether the head steers in 3D bark mode: steep climbed bark, or flat branch tops well above ground obstacles. */
const onTreeBark = (p: PathPoint): boolean => climbing(p) || (p.kind === SurfaceKind.Bark && p.y > terrainHeight(p.x, p.z) + ELEVATED_BARK);

export class Centipede {
  private readonly m: Model;
  readonly body: Body;
  readonly gait: Gait;
  readonly steer: Steering;
  /** Its own clock, in its own seconds: TEMPO of them to each second of the wall clock. */
  t = 0;
  /** The gait clock, in step cycles. */
  private phi = 0;
  readonly headPose: Pose = newPose();
  private readonly headMat = new THREE.Matrix4();
  private readonly headQuat = new THREE.Quaternion();
  readonly antennaTips: readonly THREE.Vector3[] = [new THREE.Vector3(), new THREE.Vector3()];
  /** Points spaced out along both antennae, what touches a butterfly. */
  readonly antennaPoints: readonly THREE.Vector3[] = Array.from({ length: ANTENNA_POINTS }, () => new THREE.Vector3());
  /** The antennae's and ultimate legs' motion, carried from step to step. */
  readonly feelers: Feelers;
  readonly sensing = new AntennalSensing();
  /** The head's side-to-side scanning. */
  private scan = 0;
  /** How many steps of FEELER_STEP the feelers have taken since it was made. */
  private feelerSteps = 0;
  readonly stats: BugStats = newStats();
  private lastStone: Stone | null = null;

  /**
   * A centipede lying straight behind its head.
   *
   * Args:
   *   model (Model): its meshes.
   *   ground (Ground): soil, stones and trees.
   *   rocks (readonly Obstacle[]): the obstacles, shared with the world.
   *   start (StartPose): where its head is and which way it faces.
   *   feelers (Feelers): motion on the game's clock, settled here on the starting head.
   */
  constructor(model: Model, ground: Ground, rocks: readonly Obstacle[], start: StartPose, feelers: Feelers) {
    this.m = model;
    this.body = new Body(ground, rocks, start);
    this.steer = new Steering(rocks, ground.trees, seededRandom(99));
    this.gait = new Gait(this.body);
    this.feelers = feelers;
    this.poseHead();
    settleFeelers(feelers, this.feelerFrame(), this.body, this.headMat);
  }

  /** What the feelers reach from, as the head and tail now are. */
  private feelerFrame(): FeelerFrame {
    return { head: this.headPose, headQuat: this.headQuat, tailQuat: held(this.body.segQuats[SEGMENTS - 1], SEGMENTS - 1, this.body.segQuats.length),
      v: this.steer.v, rear: this.body.trail.rear };
  }

  /** The head's path. */
  get trail(): Body["trail"] { return this.body.trail; }

  /** Every segment's pose. */
  get segPoses(): readonly Pose[] { return this.body.segPoses; }

  /** Count of walking legs currently planted on a surface. */
  plantedCount(): number {
    let n = 0;
    for (const leg of this.gait.legs) if (leg.step.kind === "planted") n++;
    return n;
  }

  /** Place the centipede fresh on the floor at `start`, replanting every leg and settling feelers. */
  reset(start: StartPose): void {
    this.phi = 0;
    this.scan = 0;
    this.lastStone = null;
    this.body.trail.place({ x: start.x, y: this.body.ground.body(start.x, start.z), z: start.z }, start.heading);
    this.body.refreshPoses();
    this.body.findNearRocks();
    this.gait.reset();
    this.steer.bark = null;
    this.steer.v = 0;
    this.steer.drive = null;
    this.steer.auto = false;
    this.poseHead();
    settleFeelers(this.feelers, this.feelerFrame(), this.body, this.headMat);
  }

  /**
   * Carry the whole animal by (dx, dz): the world wrapped round, and everything under it moved too.
   * The head goes with it, so the feelers socketed in it are laid from where it now is; their motion
   * is directions alone and needs no carrying.
   */
  shift(dx: number, dz: number): void {
    this.body.trail.shift(dx, dz);
    this.gait.shift(dx, dz);
    this.steer.shift(dx, dz);
    this.body.refreshPoses();
    this.headPose.x += dx;
    this.headPose.z += dz;
    poseMatrix(this.headPose, this.headMat, this.headQuat);
  }

  /**
   * Advance one frame and pose it: the frame's own seconds lived in equal sub-steps of at most
   * OWN_STEP (each split where the feelers step inside it, see live), then the meshes written and the
   * frame measured once.
   *
   * Args:
   *   wallDt (number): the frame's length in seconds of the wall clock, which the centipede lives
   *     through as TEMPO times as many of its own.
   */
  update(wallDt: number): void {
    const own = wallDt * TEMPO, steps = Math.ceil(own / OWN_STEP);
    for (let k = 0; k < steps; k++) this.live(own / steps);
    writeBody(this.m, this.body);
    writeLegs(this.m, this.body, this.gait.legs, this.stats);
    writeAntennae(this.m.antennae, this.headMat, this.body, this.feelers, { points: this.antennaPoints, tips: this.antennaTips });
    writeUltimate(this.m.ultimate, this.body, this.feelers);
    this.lastStone = measure(this.stats, this.body, this.gait.legs, this.lastStone);
  }

  /**
   * Live one sub-step of dt of its own seconds, the feelers stepping in it wherever a step of theirs
   * falls due. They live on the game's clock in steps of exactly FEELER_STEP, whatever the frame rate,
   * as their motion depends on the step, one every FEEL_SPAN of the centipede's own clock, each taken
   * from the head as it stands at exactly that instant. So a step falling due inside the sub-step
   * splits it there; one falling due at its end is taken at its end, which a millionth of a step
   * either side of it counts as, so that the sub-steps' own rounding never splits a sub-step a hair
   * from its end nor leaves a step a sub-step late.
   *
   * Args:
   *   dt (number): own seconds, more than 0.
   */
  private live(dt: number): void {
    let left = dt;
    const inside = Math.floor((this.t + dt) / FEEL_SPAN - 1e-6);
    while (this.feelerSteps < inside) {
      const part = (this.feelerSteps + 1) * FEEL_SPAN - this.t;
      this.step(part);
      left -= part;
      this.feel();
    }
    this.step(left);
    const due = Math.floor(this.t / FEEL_SPAN + 1e-6);
    while (this.feelerSteps < due) this.feel();
  }

  /** Take the feelers' next step, from the head and the last segment as they stand. */
  private feel(): void {
    stepFeelers(this.feelers, FEELER_STEP, this.feelerFrame(), this.body, this.headMat, this.sensing);
    this.feelerSteps++;
  }

  /**
   * Live dt of its own seconds. The legs drive the body, not the other way round: the intended speed
   * sets how fast the legs step (the gait clock); the body then moves only as far as its planted legs
   * push it, each stroke strongest mid-stance and weak as a foot loads at touchdown and unloads at lift-off.
   */
  private step(dt: number): void {
    this.t += dt;
    const st = this.steer;
    const wasPaused = st.state === Pace.Pause;
    const vWant = st.updateBehaviour(dt, this.t);
    if (!wasPaused && st.state === Pace.Pause) this.stats.pauses++;
    const S = stride(vWant), D = duty(vWant);
    const freq = vWant / S;                       // steps per second
    const tr = this.body.trail;
    const prop = this.gait.propulsion(D);
    const v = vWant * (prop === 0 && tr.head.kind === SurfaceKind.Bark ? BARK_RESCUE_PROPULSION : prop);
    // the threat posture rears up in under half a second and settles back a little slower
    const rearGoal = st.rearing ? 1 : 0;
    const rearRate = rearGoal > tr.rear ? 2.3 : 1.8;
    tr.rear += clamp(rearGoal - tr.rear, -rearRate * dt, rearRate * dt);
    let stepRate = freq;
    if (v > 1e-4) {
      st.bark = onTreeBark(tr.head) ? tr : null;
      st.antennaTurn = this.sensing.response(st.auto);
      tr.turn(st.turnRate(tr.head.x, tr.head.z, tr.heading, this.t, this.body.segPoses) * dt);
      // a step along the head's forward, which runs along the surface
      const h = tr.head, f = tr.fwd, np = { x: h.x + f.x * v * dt, y: h.y + f.y * v * dt, z: h.z + f.z * v * dt };
      const was = tr.heading;
      tr.turn(angleDiff(st.constrain(np, was, this.body.segPoses), was));
      tr.overHead(_before);
      tr.advance(np);
      // held back (pressed against something): the legs step no faster than the body goes, as far as
      // the body over the head moved, not the step asked for nor the head's touch
      stepRate = freq * Math.min(1, tr.overHead(_after).distanceTo(_before) / (v * dt));
    }
    if (st.hugging > 0.2) this.stats.hugFrames++;
    this.phi += stepRate * dt;
    tr.undA = lerp(tr.undA, swayAt(v), Math.min(1, dt * 3));
    tr.undPhase = this.phi * Math.PI;
    this.body.refreshPoses();
    this.body.findNearRocks();

    this.gait.update(dt, this.t, this.phi, stepRate * dt, v, S, D, this.stats);
    this.updateHead(dt, v);
  }

  /** Step the head's scanning (about when stopped) on by dt at speed v, then pose the head with it. */
  private updateHead(dt: number, v: number): void {
    const paused = v < 0.2;
    const target = paused ? 0.32 * Math.sin(this.t * 1.4) + 0.1 * Math.sin(this.t * 3.7) : 0.07 * Math.sin(this.t * 2.2);
    this.scan = lerp(this.scan, target, Math.min(1, dt * 4));
    this.poseHead();
  }

  /** Pose the head on the trail, turned by its scanning, and its forcipules (spread open when reared). */
  private poseHead(): void {
    const rear = this.body.trail.rear;
    const hp = this.body.trail.pose(0, this.headPose);
    hp.fwd.applyAxisAngle(hp.up, this.scan * (1 - 0.6 * rear));
    hp.right.crossVectors(hp.up, hp.fwd);
    // the raised trunk points steeply up; the head bends back down off it, so the open forcipules face
    // forward: nose down about right, as a pitch is
    const nod = -0.05 + 0.6 * rear * rear * (3 - 2 * rear);
    hp.fwd.applyAxisAngle(hp.right, nod);
    hp.up.applyAxisAngle(hp.right, nod);
    poseMatrix(hp, this.headMat, this.headQuat);
    // its world matrix follows when the scene's own update, every render, recomputes its children's
    this.m.head.matrix.copy(this.headMat);
    this.m.forcipules.forEach((f, k) => {
      const side = k === 0 ? -1 : 1;
      f.rotation.y = side * (0.05 + 0.06 * Math.sin(this.t * 0.9 + k) + 0.55 * rear * (0.9 + 0.1 * Math.sin(this.t * 9 + k)));
      f.rotation.x = -0.25 * rear;
    });
  }

  /**
   * What of the animal presses grass aside: the body a swath as wide as its legs are close to it,
   * each foot a little round its foothold, and the antenna tips what they brush.
   *
   * Args:
   *   out (readonly THREE.Vector4[]): written in turn as (x, bottom y, z, reach), as many as fit.
   *
   * Returns:
   *   number: how many were written.
   */
  pressers(out: readonly THREE.Vector4[]): number {
    const all = [
      ...this.body.segPoses.map((p, i) => [p.x, p.y - BODY.coreHalfHeight - 0.02, p.z, segWidth(i) + 0.22] as const),
      ...this.gait.legs.map(l => [l.foot.x, l.foot.y, l.foot.z, 0.1 + 0.05 * legScale(l.i)] as const),
      ...this.antennaTips.map(tip => [tip.x, tip.y - 0.02, tip.z, 0.12] as const),
    ];
    const n = Math.min(all.length, out.length);
    out.slice(0, n).forEach((o, k) => { const [x, y, z, w] = held(all[k], k, all.length); o.set(x, y, z, w); });
    return n;
  }

  /**
   * The body's middle on the ground, so the whole body stays in view: BODY_H in from it against the
   * way out of what it rides (groundUp), straight down on the floor.
   */
  centre(out: THREE.Vector3): THREE.Vector3 {
    const p = this.body.seg(Math.floor(SEGMENTS / 2)), up = this.groundUp(_centreUp);
    return out.set(p.x, p.y, p.z).addScaledVector(up, -BODY_H);
  }

  /**
   * The way out of what the body rides, unit: each segment contributes its pose's ground normal while
   * climbing and world up on the floor, averaged across the whole trunk and normalised. On the floor
   * every segment contributes world up so the result is exact (0, 1, 0); transitioning onto a trunk
   * or crossing bumpy bark ridges tilts the camera frame smoothly across the full body length instead
   * of snapping at one segment.
   */
  groundUp(out: THREE.Vector3): THREE.Vector3 {
    out.set(0, 0, 0);
    for (let i = 0; i < SEGMENTS; i++) {
      if (climbing(this.body.trail.under(segS(i), _mid))) out.add(this.body.seg(i).ground);
      else out.y += 1;
    }
    return out.normalize();
  }
}
