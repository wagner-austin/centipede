/**
 * The animal: moves the head, steps the legs (gait.ts), and poses plates, flank, legs, head and
 * feelers. Feet stand on the real surface (soil or stone); the body rides the ground's smoothed body
 * surface, so it climbs over low stones. Holding the threat posture raises the front of the body with
 * its first legs off the ground, opens the forcipules and lifts the ultimate legs.
 */
import * as THREE from "three";
import { Body } from "./body.js";
import { BODY, BODY_H, SEGMENTS, legScale, segWidth } from "./dimensions.js";
import { ANTENNA_POINTS, writeAntennae, writeUltimate } from "./feelers.js";
import { Gait, duty, stride } from "./gait.js";
import { measure } from "./measure.js";
import type { Model } from "./model.js";
import type { Obstacle } from "./rocks.js";
import { writeBody, writeLegs } from "./skeleton.js";
import { newStats, type BugStats } from "./stats.js";
import { Pace, Steering } from "./steering.js";
import type { Ground } from "./ground.js";
import type { StartPose } from "./start.js";
import type { Stone } from "./stones.js";
import { newPose, poseMatrix, type Pose } from "./trail.js";
import { clamp } from "./overlay/CursorState.js";
import { at, lerp, smoothstep } from "./util.js";
import { seededRandom } from "./world/random.js";

/**
 * How many of its own seconds the centipede lives through in each second of the wall clock. Its walk,
 * gait, steering and feelers are tuned in its own seconds; at 3 every speed, step, turn, pause and wave
 * they make is three times as quick on screen, while every path it draws on the ground keeps its shape.
 * What keeps pace with it from outside (the camera, a companion butterfly) scales by the same.
 */
export const TEMPO = 3;

/** The longest step of its own seconds it lives in one go: the step its legs and steering are tuned and tested at. */
export const OWN_STEP = 1 / 60;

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
  /** The head's side-to-side scanning. */
  private scan = 0;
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
   */
  constructor(model: Model, ground: Ground, rocks: readonly Obstacle[], start: StartPose) {
    this.m = model;
    this.body = new Body(ground, rocks, start);
    this.steer = new Steering(rocks, ground.trees, seededRandom(99));
    this.gait = new Gait(this.body);
  }

  /** The head's path. */
  get trail(): Body["trail"] { return this.body.trail; }

  /** Every segment's pose. */
  get segPoses(): readonly Pose[] { return this.body.segPoses; }

  /** Carry the whole animal by (dx, dz): the world wrapped round, and everything under it moved too. */
  shift(dx: number, dz: number): void {
    this.body.trail.shift(dx, dz);
    this.gait.shift(dx, dz);
    this.steer.shift(dx, dz);
    this.body.refreshPoses();
  }

  /**
   * Advance one frame and pose it: the frame's own seconds lived in equal steps of at most OWN_STEP,
   * then the meshes written and the frame measured once.
   *
   * Args:
   *   wallDt (number): the frame's length in seconds of the wall clock, which the centipede lives
   *     through as TEMPO times as many of its own.
   */
  update(wallDt: number): void {
    const own = wallDt * TEMPO, steps = Math.ceil(own / OWN_STEP);
    for (let k = 0; k < steps; k++) this.step(own / steps);
    writeBody(this.m, this.body);
    writeLegs(this.m, this.body, this.gait.legs, this.stats);
    writeAntennae({ mesh: this.m.antennae, body: this.body, headPose: this.headPose, headMat: this.headMat,
      headQuat: this.headQuat, t: this.t, v: this.steer.v, points: this.antennaPoints, tips: this.antennaTips });
    writeUltimate(this.m.ultimate, this.body, this.t);
    this.lastStone = measure(this.stats, this.body, this.gait.legs, this.lastStone);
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
    const v = vWant * this.gait.propulsion(D);
    const tr = this.body.trail;
    // the threat posture rears up in under half a second and settles back a little slower
    const rearGoal = st.rearing ? 1 : 0;
    const rearRate = rearGoal > tr.rear ? 2.3 : 1.8;
    tr.rear += clamp(rearGoal - tr.rear, -rearRate * dt, rearRate * dt);
    let stepRate = freq;
    if (v > 1e-4) {
      tr.heading += st.turnRate(tr.head.x, tr.head.z, tr.heading, this.t, this.body.segPoses) * dt;
      const np = { x: tr.head.x + Math.sin(tr.heading) * v * dt, z: tr.head.z + Math.cos(tr.heading) * v * dt };
      tr.heading = st.constrain(np, tr.heading, this.body.segPoses);
      const dHead = Math.hypot(np.x - tr.head.x, np.z - tr.head.z);
      tr.advance(np.x, np.z);
      // held back (pressed against something): the legs step no faster than the body goes
      stepRate = freq * Math.min(1, dHead / (v * dt));
    }
    if (st.hugging > 0.2) this.stats.hugFrames++;
    this.phi += stepRate * dt;
    tr.undA = lerp(tr.undA, 0.045 * smoothstep(1.4, 3.2, v), Math.min(1, dt * 3));
    tr.undPhase = this.phi * Math.PI;
    this.body.refreshPoses();
    this.body.findNearRocks();

    this.gait.update(dt, this.t, this.phi, stepRate * dt, v, S, D, this.stats);
    this.updateHead(dt, v);
  }

  /** Pose the head (scanning about when stopped) and its forcipules (spread open when reared). */
  private updateHead(dt: number, v: number): void {
    const paused = v < 0.2;
    const target = paused ? 0.32 * Math.sin(this.t * 1.4) + 0.1 * Math.sin(this.t * 3.7) : 0.07 * Math.sin(this.t * 2.2);
    this.scan = lerp(this.scan, target, Math.min(1, dt * 4));
    const rear = this.body.trail.rear;
    const hp = this.body.trail.pose(0, this.headPose);
    hp.yaw += this.scan * (1 - 0.6 * rear);
    // the raised trunk points steeply up; the head bends back down off it, so the open forcipules face forward
    hp.pitch += -0.05 + 0.6 * rear * rear * (3 - 2 * rear);
    poseMatrix(hp, this.headMat, this.headQuat);
    this.m.head.matrix.copy(this.headMat);
    this.m.head.matrixWorldNeedsUpdate = true;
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
    out.slice(0, n).forEach((o, k) => { const [x, y, z, w] = at(all, k); o.set(x, y, z, w); });
    return n;
  }

  /** The body's middle on the ground, so the whole body stays in view. */
  centre(out: THREE.Vector3): THREE.Vector3 {
    const p = this.body.seg(Math.floor(SEGMENTS / 2));
    return out.set(p.x, p.y - BODY_H, p.z);
  }
}
