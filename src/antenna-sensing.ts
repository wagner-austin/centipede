/** Active antenna sensing on the feelers' clock, distinct from their compliant rope dynamics. */
import * as THREE from "three";
import type { Body } from "./body.js";
import { newBarkHit } from "./bark-nearest.js";
import { BUG_SCALE, segWidth } from "./dimensions.js";
import { FEELER_RATE, type Exploration, type FeelerFrame, type Feelers } from "./feeler-motion.js";
import { antennaLength, antennaRadius, antennaSockets, CLEAR_MARGIN } from "./feelers.js";
import { clamp } from "./overlay/CursorState.js";
import { rockClears } from "./rocks.js";
import { isClimbSurface, newCastHit } from "./surface.js";
import { held, smoothstep } from "./util.js";

/** Calm stationary seconds before the first subtle antenna grooming bout begins. */
export const GROOM_DELAY = 1.8;
/** Duration of one slow grooming pass along the front legs, in game seconds. */
export const GROOM_DURATION = 2.2;
/** Calm rest gap between alternating grooming bouts, in game seconds. */
export const GROOM_GAP = 3.2;
const GROOM_PERIOD = GROOM_DURATION + GROOM_GAP;

/** What a tip physically met, at the stepped endpoint the renderer also draws. */
export interface AntennaContact {
  readonly point: THREE.Vector3;
  readonly normal: THREE.Vector3;
  readonly bark: boolean;
}

/** What kind of nearby object an antenna is actively probing. */
export enum ProbeKind {
  None = "none",
  Bark = "bark",
  Rock = "rock",
  Butterfly = "butterfly",
  Groom = "groom",
}

export class AntennalSensing {
  /** Exploratory spread after stopping: three seconds, measured on the game clock. */
  search = 0;
  readonly grounded = [false, false];
  /** A nearby probe target is not contact and cannot supply a turn. */
  readonly contacts: (AntennaContact | null)[] = [null, null];
  readonly probeDistances = [0, 0];
  readonly probeKinds: ProbeKind[] = [ProbeKind.None, ProbeKind.None];
  /** Short tactile recoil-and-reprobe pulse after physical rock or bark contact on each side. */
  readonly contactReactions = [0, 0];
  /** The turn caused by actual rock contact, in own radians per second. */
  turn = 0;
  private barkTurn = 0;
  private moving = false;
  private stopped = 3;
  private rested = false;
  private phase = 0;
  private butterflies: readonly THREE.Vector3[] = [];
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

  /** Update the wild butterfly positions the antennae may reach out to inspect. */
  setButterflies(positions: readonly THREE.Vector3[]): void { this.butterflies = positions; }

  /** Shift saved world-space probe targets and contact points when the world wraps. */
  shift(dx: number, dz: number): void {
    for (const t of this.targets) { t.x += dx; t.z += dz; }
    for (const c of this.contacts) if (c !== null) { c.point.x += dx; c.point.z += dz; }
  }

  /**
   * Alternate a lively distal lift and press on the ordinary cleared target curve, probe reachable
   * bark, rocks, and nearby butterflies from the actual head frame, widen into an active scan on
   * stopping, and recoil-probe briefly after real physical contact while leaving all bend, lag and
   * solid clearance enforcement to the existing rope.
   */
  prepare(dt: number, f: FeelerFrame, body: Body, feelers: Feelers, headMat: THREE.Matrix4): void {
    const moving = f.v > 0.2;
    if (this.moving && !moving) {
      this.stopped = 0;
      this.rested = true;
    }
    if (moving) this.rested = false;
    this.moving = moving;
    this.stopped += dt;
    this.search = moving ? 0 : 1 - smoothstep(0, 3, this.stopped);
    this.phase += dt * 2.4 * FEELER_RATE;
    const walking = smoothstep(0.2, 0.6, f.v);
    const groomElapsed = this.rested ? this.stopped - GROOM_DELAY : -1;
    const groomCycle = groomElapsed >= 0 ? Math.floor(groomElapsed / GROOM_PERIOD) : -1;
    const groomOffset = groomCycle >= 0 ? groomElapsed - groomCycle * GROOM_PERIOD : -1;
    const groomActive = groomCycle >= 0 && groomOffset < GROOM_DURATION;
    const groomSide = groomActive ? groomCycle % 2 : -1;
    const groomPhase = groomActive ? groomOffset / GROOM_DURATION : 0;
    const groomEnvelope = groomActive ? Math.sin(Math.PI * groomPhase) : 0;
    antennaSockets(headMat, feelers, (chain, side, socket) => {
      const sign = side * 2 - 1;
      const touchingObstacle = held(this.contacts[side], side, this.contacts.length) !== null;
      const prevReaction = held(this.contactReactions[side], side, this.contactReactions.length);
      const reaction = touchingObstacle ? Math.min(1, prevReaction + dt * 6) : Math.max(0, prevReaction - dt * 1.8);
      this.contactReactions[side] = reaction;
      const tapWave = Math.sin(this.phase + side * Math.PI);
      const spans = chain.reaches(antennaLength);
      const { outer: reach } = held(spans[0], 0, spans.length);
      const { inner: innerReach, outer: freeReach } = held(spans[1], 1, spans.length);
      this.point.copy(socket);
      this.end.copy(socket).addScaledVector(held(chain.targets[0], 0, chain.targets.length), antennaLength(0));
      let found = this.probe(body, f, side, sign, reach, freeReach, innerReach, tapWave > 0);
      if (found === 0 && side === groomSide) found = this.groom(body, side, sign, groomPhase, freeReach);
      this.probeDistances[side] = found;
      const grooming = held(this.probeKinds[side], side, this.probeKinds.length) === ProbeKind.Groom;
      const goal = held(this.goals[side], side, this.goals.length);
      goal.socket.copy(this.point);
      const prevWeight = held(this.reachWeights[side], side, this.reachWeights.length);
      const saved = held(this.targets[side], side, this.targets.length);
      const savedFwd = (saved.x - this.point.x) * f.head.fwd.x
        + (saved.y - this.point.y) * f.head.fwd.y
        + (saved.z - this.point.z) * f.head.fwd.z;
      const keepSaved = held(this.hasTarget[side], side, this.hasTarget.length)
        && (grooming || savedFwd > 0.1);
      if (found > 0) {
        const targetWeight = grooming ? 0.72 * groomEnvelope : 1;
        const step = dt * (grooming ? 0.55 : 1.8);
        const nextWeight = prevWeight + clamp(targetWeight - prevWeight, -step, step);
        if (!keepSaved) {
          saved.copy(this.target);
          this.hasTarget[side] = true;
        } else {
          saved.lerp(this.target, Math.min(1, dt * (grooming ? 4 : moving ? 12 : 8)));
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
          if (!keepSaved) saved.addScaledVector(f.head.fwd, 0.1 - savedFwd);
          this.clampReach(saved, freeReach);
          goal.target = saved;
        } else {
          this.hasTarget[side] = false;
          goal.target = null;
        }
      }
      // Positive right-axis rotation presses down; opposite phases lift the other side.
      goal.tap = (0.16 * walking + 0.12 * this.search) * tapWave - 0.06 * reaction;
      goal.spread = sign * ((0.85 + 0.15 * Math.sin(this.phase * 1.5 + side * Math.PI)) * this.search + 0.1 * reaction);
    });
    feelers.explore(f, this.goals, antennaLength);
  }

  /** Find a reachable bark surface, rock, or nearby butterfly ahead on this side. */
  private probe(body: Body, f: FeelerFrame, sideIndex: number, side: number, reach: number, freeReach: number, innerReach: number, tapping: boolean): number {
    const h = f.head;
    const onBark = isClimbSurface(body.trail.head.kind);
    this.ray.origin.copy(this.point);
    let distance = reach, kind = ProbeKind.None;
    // Roots and climbed bark ridges can stand below the head's forward plane. Sample downward as
    // well as ahead and to the side, using the same surface cast; outer bearings sweep between taps.
    // Skip the bark-only ray fan when the antenna socket itself grazes inside bark/ground or no wood can reach within `reach`.
    if (!body.ground.inside(this.point, 0) && body.ground.trees.mayHoldWood(this.point.x, this.point.y, this.point.z, reach)) {
      for (const bearing of [0, 0.3, 0.6]) {
        const sweep = bearing === 0 ? 0 : 0.12 * Math.sin(this.phase);
        for (const down of [0, 0.15, 0.3]) {
          this.ray.direction.copy(h.fwd).applyAxisAngle(h.right, down).applyAxisAngle(h.up, side * (bearing + sweep));
          const hit = body.surface.cast(this.ray, reach, this.cast);
          if (hit !== null && isClimbSurface(hit.kind) && hit.t < distance) {
            const facing = hit.nx * h.fwd.x + hit.ny * h.fwd.y + hit.nz * h.fwd.z < -0.1;
            const surfaceTap = onBark && tapping && down > 0 && hit.nx * h.up.x + hit.ny * h.up.y + hit.nz * h.up.z > 0.4;
            if (facing || surfaceTap) {
              this.candidate.set(hit.x, hit.y, hit.z);
              const fromRoot = this.candidate.distanceTo(this.end);
              if (fromRoot <= freeReach && fromRoot >= innerReach) {
                this.target.copy(this.candidate); distance = hit.t; kind = ProbeKind.Bark;
              }
            }
          }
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
      distance = fromSocket; kind = ProbeKind.Rock;
    }
    for (const bp of this.butterflies) {
      this.toward.subVectors(bp, this.point);
      const fromSocket = this.toward.length();
      if (fromSocket >= Math.min(distance, freeReach * 0.78) || this.toward.dot(h.fwd) <= 0.2 * fromSocket) continue;
      if (side * this.toward.dot(h.right) < -0.35 * fromSocket) continue;
      this.target.copy(bp);
      distance = fromSocket; kind = ProbeKind.Butterfly;
    }
    this.probeKinds[sideIndex] = kind;
    return kind !== ProbeKind.None ? distance : 0;
  }

  /** Subtle self-grooming target sweeping slowly across the raised front-leg knees on this side while resting. */
  private groom(body: Body, sideIndex: number, side: number, phase: number, freeReach: number): number {
    const along = 0.5 - 0.5 * Math.cos(Math.PI * 2 * phase);
    const a = body.seg(1), b = body.seg(2);
    const out = side * (segWidth(1) + 0.45 * BUG_SCALE);
    const lift = 0.28 * BUG_SCALE;
    this.candidate.set(
      a.x + (b.x - a.x) * along + a.right.x * out + a.up.x * lift,
      a.y + (b.y - a.y) * along + a.right.y * out + a.up.y * lift,
      a.z + (b.z - a.z) * along + a.right.z * out + a.up.z * lift,
    );
    if (body.ground.inside(this.candidate, 0)) return 0;
    this.target.copy(this.candidate);
    this.clampReach(this.target, freeReach);
    this.probeKinds[sideIndex] = ProbeKind.Groom;
    return this.target.distanceTo(this.point);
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
