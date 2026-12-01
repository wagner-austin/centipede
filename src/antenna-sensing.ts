/** Active antenna sensing on the feelers' clock, distinct from their compliant rope dynamics. */
import * as THREE from "three";
import type { Body } from "./body.js";
import { newBarkHit } from "./bark-nearest.js";
import { FEELER_RATE, type Exploration, type FeelerFrame, type Feelers } from "./feeler-motion.js";
import { antennaLength, antennaRadius, antennaSockets, CLEAR_MARGIN } from "./feelers.js";
import { rockClears } from "./rocks.js";
import { newCastHit, SurfaceKind } from "./surface.js";
import { held, smoothstep } from "./util.js";

/** What a tip physically met, at the stepped endpoint the renderer also draws. */
export interface AntennaContact {
  readonly point: THREE.Vector3;
  readonly normal: THREE.Vector3;
  readonly bark: boolean;
}

export class AntennalSensing {
  /** Exploratory spread after stopping: three seconds, measured on the game clock. */
  search = 0;
  readonly grounded = [false, false];
  /** A nearby probe target is not contact and cannot supply a turn. */
  readonly contacts: (AntennaContact | null)[] = [null, null];
  readonly probeDistances = [0, 0];
  /** The turn caused by actual rock contact, in own radians per second. */
  turn = 0;
  private barkTurn = 0;
  private moving = false;
  private stopped = 3;
  private phase = 0;
  private readonly ray = new THREE.Ray();
  private readonly cast = newCastHit();
  private readonly bark = newBarkHit();
  private readonly point = new THREE.Vector3();
  private readonly toward = new THREE.Vector3();
  private readonly target = new THREE.Vector3();
  private readonly candidate = new THREE.Vector3();
  private readonly end = new THREE.Vector3();
  private readonly goals: readonly Exploration[] = [0, 1].map(() => ({ socket: new THREE.Vector3(), target: null, weight: 0, tap: 0, spread: 0 }));
  private readonly targets = [new THREE.Vector3(), new THREE.Vector3()];
  private readonly hasTarget = [false, false];
  private readonly reachWeights = [0, 0];

  /** Player input can enter bark to climb; autonomous bark contact can turn away. */
  response(auto: boolean): number { return this.turn + (auto ? this.barkTurn : 0); }

  /**
   * Alternate a small distal lift and press on the ordinary cleared target curve. On stopping, widen it for
   * three seconds. Probe reachable obstacles from the actual head frame, preserving the oscillator
   * rates and leaving every physical bend, lag and clearance correction to the existing rope.
   */
  prepare(dt: number, f: FeelerFrame, body: Body, feelers: Feelers, headMat: THREE.Matrix4): void {
    const moving = f.v > 0.2;
    if (this.moving && !moving) this.stopped = 0;
    this.moving = moving;
    this.stopped += dt;
    this.search = moving ? 0 : 1 - smoothstep(0, 3, this.stopped);
    this.phase += dt * 2.4 * FEELER_RATE;
    const walking = smoothstep(0.2, 0.6, f.v) * (1 - f.rear);
    antennaSockets(headMat, feelers, (chain, side, socket) => {
      const sign = side * 2 - 1;
      const spans = chain.reaches(antennaLength);
      const { outer: reach } = held(spans[0], 0, spans.length);
      const { inner: innerReach, outer: freeReach } = held(spans[1], 1, spans.length);
      this.point.copy(socket);
      this.end.copy(socket).addScaledVector(held(chain.targets[0], 0, chain.targets.length), antennaLength(0));
      const found = this.probe(body, f, sign, reach, freeReach, innerReach);
      this.probeDistances[side] = found;
      const goal = held(this.goals[side], side, this.goals.length);
      goal.socket.copy(this.point);
      const prevWeight = held(this.reachWeights[side], side, this.reachWeights.length);
      const saved = held(this.targets[side], side, this.targets.length);
      if (found > 0) {
        const nextWeight = Math.min(1, prevWeight + dt * 1.8);
        if (!held(this.hasTarget[side], side, this.hasTarget.length)) {
          saved.copy(this.target);
          this.hasTarget[side] = true;
        } else {
          saved.lerp(this.target, Math.min(1, dt * 8));
        }
        this.clampReach(saved, freeReach);
        this.reachWeights[side] = nextWeight;
        goal.weight = smoothstep(0, 1, nextWeight);
        goal.target = saved;
      } else {
        const nextWeight = Math.max(0, prevWeight - dt * 1.6);
        this.reachWeights[side] = nextWeight;
        goal.weight = smoothstep(0, 1, nextWeight);
        if (nextWeight > 0 && held(this.hasTarget[side], side, this.hasTarget.length)) {
          this.clampReach(saved, freeReach);
          goal.target = saved;
        } else {
          this.hasTarget[side] = false;
          goal.target = null;
        }
      }
      // Positive right-axis rotation presses down; opposite phases lift the other side.
      goal.tap = 0.16 * walking * Math.sin(this.phase + side * Math.PI);
      goal.spread = sign * 0.85 * this.search;
    });
    feelers.explore(f, this.goals, antennaLength);
  }

  /** Find a reachable surface ahead on this side, using the surface cast and rock envelope owners. */
  private probe(body: Body, f: FeelerFrame, side: number, reach: number, freeReach: number, innerReach: number): number {
    const h = f.head;
    this.ray.origin.copy(this.point);
    let distance = reach, found = false;
    // Roots can stand below the head's forward plane. Sample downward as well as ahead and to the
    // side, using the same surface cast; the outer bearings sweep between taps.
    for (const bearing of [0, 0.3, 0.6]) {
      const sweep = bearing === 0 ? 0 : 0.12 * Math.sin(this.phase);
      for (const down of [0, 0.15, 0.3]) {
        this.ray.direction.copy(h.fwd).applyAxisAngle(h.right, down).applyAxisAngle(h.up, side * (bearing + sweep));
        const hit = body.surface.cast(this.ray, reach, this.cast);
        if (hit !== null && hit.kind === SurfaceKind.Bark && hit.t < distance && hit.nx * h.fwd.x + hit.ny * h.fwd.y + hit.nz * h.fwd.z < -0.1) {
          this.candidate.set(hit.x, hit.y, hit.z);
          const fromRoot = this.candidate.distanceTo(this.end);
          if (fromRoot > freeReach || fromRoot < innerReach) continue;
          this.target.copy(this.candidate); distance = hit.t; found = true;
        }
      }
    }
    for (const r of body.rocks) {
      this.toward.set(r.x - this.point.x, 0, r.z - this.point.z);
      const centre = this.toward.length(), edge = centre - r.r;
      if (edge <= 0 || edge >= distance || this.toward.dot(h.fwd) <= 0) continue;
      if (side * this.toward.dot(h.right) < -0.25) continue;
      const y = Math.min(this.point.y, r.y + held(r.env[0], 0, r.env.length) * 0.8);
      this.candidate.set(r.x - this.toward.x * r.r / centre, y, r.z - this.toward.z * r.r / centre);
      const fromSocket = this.candidate.distanceTo(this.point);
      const fromRoot = this.candidate.distanceTo(this.end);
      // The first article is held by the ordinary curve; only the remaining articles can bend
      // toward the candidate. A planar footprint distance cannot establish this 3D reach.
      if (fromSocket >= distance || fromRoot > freeReach || fromRoot < innerReach) continue;
      // Aim slightly past the mathematical rock face so the compliant tip presses into light
      // contact while moveChain's physical clearance holds every drawn tube strictly outside it.
      const press = Math.min(0.03, r.r * 0.5);
      this.target.set(r.x - this.toward.x * (r.r - press) / centre, y, r.z - this.toward.z * (r.r - press) / centre);
      this.clampReach(this.target, freeReach);
      distance = fromSocket; found = true;
    }
    return found ? distance : 0;
  }

  /** Keep a smoothed or fading goal within reach; the canonical 39 free antenna links have inner radius zero. */
  private clampReach(p: THREE.Vector3, freeReach: number): void {
    this.toward.subVectors(p, this.end);
    const d = this.toward.length();
    if (d > freeReach && d > 0) p.copy(this.end).addScaledVector(this.toward, freeReach / d);
  }

  /**
   * Read the ends after the physical step. Only the small contact shell around the drawn tube can
   * signal touch; selecting a distant target above never supplies contact or a steering impulse.
   */
  observe(f: FeelerFrame, body: Body, feelers: Feelers): void {
    this.turn = 0; this.barkTurn = 0;
    const h = f.head;
    feelers.antennae.forEach((chain, side) => {
      this.point.copy(chain.socket);
      chain.dirs.forEach((dir, k) => this.point.addScaledVector(dir, antennaLength(k)));
      const p = this.point, shell = antennaRadius(chain.dirs.length - 1) + CLEAR_MARGIN + 0.012;
      this.grounded[side] = false;
      this.contacts[side] = null;
      if (!held(chain.touching[chain.dirs.length - 1], chain.dirs.length - 1, chain.touching.length)) return;
      this.grounded[side] = p.y - body.ground.stones.surface(p.x, p.z) <= shell;
      for (const r of body.rocks) {
        this.toward.set(r.x - p.x, 0, r.z - p.z).normalize();
        // This inward ray already covers the horizontal shell; do not enlarge that reach twice.
        if (rockClears(r, p, this.toward, shell, shell, 0)) continue;
        const normal = this.toward.clone().negate();
        this.contacts[side] = { point: p.clone(), normal, bark: false };
        this.turn += this.away(f, p, normal, side);
        break;
      }
      const b = body.ground.trees.woodNearest(p.x, p.y, p.z, shell, null, this.bark);
      if (b.gap <= shell) {
        const normal = new THREE.Vector3(b.nx, b.ny, b.nz);
        if (normal.dot(h.ground) > 0.7) this.grounded[side] = true;
        if (normal.dot(h.fwd) < -0.1) {
          this.contacts[side] = { point: p.clone(), normal, bark: true };
          this.barkTurn += this.away(f, p, normal, side);
        }
      }
    });
  }

  /** Turn from a contacted obstacle ahead; substrate beneath or behind the head is not an obstruction. */
  private away(f: FeelerFrame, p: THREE.Vector3, normal: THREE.Vector3, side: number): number {
    const h = f.head;
    this.end.set(p.x - h.x, p.y - h.y, p.z - h.z);
    if (this.end.dot(h.fwd) < 0.4 || normal.dot(h.fwd) >= -0.05) return 0;
    const across = normal.dot(h.right);
    return (Math.abs(across) > 0.05 ? Math.sign(across) : side === 0 ? 1 : -1) * 0.8;
  }
}
