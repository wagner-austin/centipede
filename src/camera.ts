/**
 * Touch orbit camera: one finger orbits, two fingers pinch to zoom, the wheel zooms; keeps a level
 * world-up horizon while following the body's middle, swings around an obstructing trunk rather than
 * zooming in close, and draws in along its arm rather than sit in bark.
 */
import * as THREE from "three";
import { TEMPO } from "./centipede.js";
import { clamp } from "./overlay/CursorState.js";
import { releaseWhenInactive } from "./overlay/input-lifecycle.js";
import { terrainHeight } from "./terrain.js";
import { angleDiff, smoothstep } from "./util.js";

/**
 * Behind and above the tail, pulled comfortably back with a low enough elevation that the trees,
 * horizon and blue skybox sit in view from the first frame.
 */
export const START: Readonly<{ az: number; el: number; dist: number }> = { az: 2.8, el: 0.28, dist: 36 };
export const MIN_DIST = 0.8;
export const MAX_DIST = 72;   // furthest pinch-out: wide view of the clearing and surrounding saplings
const MIN_EL = -0.75, MAX_EL = 1.45;
/** The camera keeps this far clear of a tree's bark, measured along its arm. */
export const BARK_MARGIN = 0.25;
/** Steep climbing targets lift this far clear of bark so cresting bulges do not clip the first arm probe. */
export const TARGET_CLEAR = 0.55;
/** The arm is tested for bark from this far out (the followed body's own footing nearer in), in steps of this. */
const ARM_START = 1, ARM_STEP = 0.2;
/** Wall-time rates (per second) for easing arm pull-in, arm release, and steep-bark normal smoothing. */
export const PULL_IN_RATE = 10;
export const REACH_EASE_RATE = 3;
export const UP_SMOOTH_RATE = 6;
/** Two unit directions whose angle has a sine under this are in line: the same way, or exactly opposite. */
const IN_LINE = 1e-9;
/**
 * When bark shortens the following camera arm below this share of its desired distance on steep bark,
 * orbit azimuth smoothly toward the open side at up to ORBIT_CLEAR_RATE (rad/s), bounded within
 * ORBIT_MAX_SWING of the player's chosen azimuth so climbing never winds the camera around a tree.
 */
export const ORBIT_CLEAR_SHARE = 0.55;
/** Maximum camera distance scaled by ORBIT_CLEAR_SHARE so wider default/zoom-out views do not auto-orbit on distant limbs. */
export const ORBIT_CLEAR_CAP = 24;
export const ORBIT_CLEAR_RATE = 2;
export const ORBIT_MAX_SWING = Math.PI / 2;
/**
 * Under a limb the arm's elevation swings over to the other side of the level: unchanged while the
 * followed surface's way out has a world y of UNDER_START or more (the floor, a trunk and its bulges),
 * mirrored once it is UNDER_FULL or less (the body hangs upside down, and the camera chosen above it
 * would sit in the limb's wood, so it stands as far below instead), and eased between.
 */
export const UNDER_START = -0.2, UNDER_FULL = -0.7;

/**
 * The share of its chosen elevation the arm keeps over a surface whose way out has world y `upY`:
 * 1 down to UNDER_START, -1 from UNDER_FULL down, a smooth step between, level halfway.
 *
 * Args:
 *   upY (number): the world y of the surface's unit way out.
 *
 * Returns:
 *   number: the share, from -1 to 1.
 */
export function elevationShare(upY: number): number {
  return 1 - 2 * smoothstep(UNDER_START, UNDER_FULL, upY);
}
const _arm = new THREE.Vector3(), _probe = new THREE.Vector3(), _across = new THREE.Vector3(), _aside = new THREE.Vector3();

/**
 * Turn a unit direction toward a unit goal by a share of the angle between them, along the great
 * circle through both, so the angle left shrinks by that share whatever its size (a straight-line
 * blend of the two, made unit again, does not move at all toward a goal exactly opposite, and barely
 * toward one nearly so). A goal exactly opposite names no great circle of its own: the turn then
 * swings past `aside`, or past world up where `aside` is itself in line with the direction.
 *
 * Args:
 *   up (THREE.Vector3): the direction, unit; turned in place.
 *   goal (THREE.Vector3): where it is turning to, unit.
 *   share (number): how much of the angle between them to turn through, 0 to 1.
 *   aside (THREE.Vector3): a level unit direction, which a turn right round swings past.
 *
 * Returns:
 *   THREE.Vector3: `up`, turned.
 */
export function turnToward(up: THREE.Vector3, goal: THREE.Vector3, share: number, aside: THREE.Vector3): THREE.Vector3 {
  // the goal's part square to the direction is the way to turn, and as long as the sine of the angle between
  const along = up.dot(goal), sine = _across.copy(goal).addScaledVector(up, -along).length();
  let across = sine;
  if (sine < IN_LINE) {
    if (along > 0) return up.copy(goal);
    across = _across.copy(aside).addScaledVector(up, -aside.dot(up)).length();
    // a level `aside` in line with the direction leaves the direction level, so world up is square to it
    if (across < IN_LINE) across = _across.set(0, 1, 0).addScaledVector(up, -up.y).length();
  }
  const by = share * Math.atan2(sine, along);
  return up.multiplyScalar(Math.cos(by)).addScaledVector(_across, Math.sin(by) / across).normalize();
}

/** What the camera keeps clear of: how far a point is from a tree's bark. */
export interface Bark { barkClearance(p: THREE.Vector3): number }

export class OrbitCam {
  /** Remove input subscriptions and release any captured pointers. */
  readonly dispose: () => void;
  private readonly camera: THREE.PerspectiveCamera;
  readonly target = new THREE.Vector3();
  /** Permanent level world up: the horizon never tilts or rolls against tree bark normals. */
  readonly up = new THREE.Vector3(0, 1, 0);
  az: number = START.az;
  el: number = START.el;
  dist: number = START.dist;
  /** Whether the target eases toward the followed point each frame. */
  follow = true;
  /** Current distance along the arm: eases smoothly in and out while following to prevent bulge snaps. */
  private armReach = NaN;
  /** Smoothed surface normal so per-triangle bark bumps do not jitter open-side orbit or target lift. */
  private readonly smoothUp = new THREE.Vector3(0, 1, 0);
  private hasUp = false;
  /** The share of `el` the arm stands at this frame (elevationShare of the smoothed way out). */
  private share = 1;
  /**
   * How far below its swung elevation the arm has sunk under a limb whose wood blocked it: it grows
   * toward straight below while the limb shortens the arm under ORBIT_CLEAR_SHARE of its distance,
   * stays while the body hangs there, and eases back out once the body is no longer under a limb.
   */
  private dip = 0;
  /** Whether the user currently holds a pointer on the view (pauses automatic trunk-avoidance orbit). */
  private dragging = false;
  /** Player-chosen azimuth anchor: automatic trunk avoidance stays within +/-ORBIT_MAX_SWING of this. */
  private anchorAz = NaN;
  /** Told of every touch on the view. */
  private readonly onTouch: () => void;
  private readonly bark: Bark;

  /**
   * Args:
   *   camera (THREE.PerspectiveCamera): the camera it places.
   *   el (HTMLElement): the element whose pointer and wheel events drive it.
   *   onTouch (() => void): told of every touch on it.
   *   bark (Bark): the trees' bark, which the camera never sits in.
   */
  constructor(camera: THREE.PerspectiveCamera, el: HTMLElement, onTouch: () => void, bark: Bark) {
    this.camera = camera;
    this.onTouch = onTouch;
    this.bark = bark;
    const controller = new AbortController();
    const options = { signal: controller.signal };
    const pointers = new Map<number, { x: number; y: number }>();
    const spread = (): number => {
      const [a, b] = [...pointers.values()];
      return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
    };
    el.addEventListener("pointerdown", e => {
      if (e.button !== 0 || pointers.size >= 2) return;
      el.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      this.dragging = true;
      this.onTouch();
    }, options);
    el.addEventListener("pointermove", e => {
      const p = pointers.get(e.pointerId);
      if (!p) return;
      const before = spread();
      if (pointers.size === 1) {
        this.az -= (e.clientX - p.x) * 0.008;
        this.anchorAz = this.az;
        this.el = clamp(this.el + (e.clientY - p.y) * 0.006, MIN_EL, MAX_EL);
      }
      p.x = e.clientX; p.y = e.clientY;
      const after = spread();
      if (pointers.size === 2 && before > 0 && after > 0) this.dist = clamp(this.dist * before / after, MIN_DIST, MAX_DIST);
    }, options);
    const up = (e: PointerEvent): void => {
      pointers.delete(e.pointerId);
      this.dragging = pointers.size > 0;
    };
    el.addEventListener("pointerup", up, options);
    el.addEventListener("pointercancel", up, options);
    el.addEventListener("lostpointercapture", up, options);
    const release = (): void => {
      const ids = [...pointers.keys()];
      pointers.clear();
      this.dragging = false;
      for (const id of ids) if (el.hasPointerCapture(id)) el.releasePointerCapture(id);
    };
    const unsubscribe = releaseWhenInactive(el.ownerDocument, release);
    el.addEventListener("wheel", e => {
      this.dist = clamp(this.dist * Math.exp(e.deltaY * 0.001), MIN_DIST, MAX_DIST);
      e.preventDefault();
    }, { passive: false, signal: controller.signal });
    this.dispose = (): void => {
      controller.abort();
      unsubscribe();
      release();
    };
  }

  /** Restore a saved orbit view, clamped to valid elevation and zoom bounds. */
  setView(az: number, el: number, dist: number): void {
    this.az = az;
    this.anchorAz = az;
    this.el = clamp(el, MIN_EL, MAX_EL);
    this.dist = clamp(dist, MIN_DIST, MAX_DIST);
  }

  /**
   * Place the camera for this frame.
   *
   * Args:
   *   dt (number): the frame's length.
   *   goal (THREE.Vector3): what to look at when following.
   *   goalUp (THREE.Vector3): the outward normal of the surface under the body, unit, used to keep
   *     the camera on the open side of a climbed trunk without ever tilting the horizon.
   */
  update(dt: number, goal: THREE.Vector3, goalUp: THREE.Vector3): void {
    // eased as quickly as the centipede lives, so it trails a walk or a dash by the same distance
    if (this.follow) this.target.lerp(goal, Math.min(1, dt * 2.2 * TEMPO));
    if (!this.follow || !this.hasUp || dt <= 0) {
      this.smoothUp.copy(goalUp);
      this.hasUp = true;
    } else {
      // right round, it swings past the side the camera stands on
      turnToward(this.smoothUp, goalUp, 1 - Math.exp(-UP_SMOOTH_RATE * dt), _aside.set(Math.sin(this.az), 0, Math.cos(this.az)));
    }
    this.share = elevationShare(this.smoothUp.y);
    const steep = Math.hypot(this.smoothUp.x, this.smoothUp.z) > 0.35;
    if (this.follow && steep) {
      // On a curved sapling trunk or cresting bulge, lift the lagged target continuously onto the
      // open side so shallow angles never clip the first arm probe or sawtooth by ARM_STEP.
      let lifted = 0;
      while (lifted < ARM_START - 1e-9) {
        const c = this.bark.barkClearance(this.target);
        if (c >= TARGET_CLEAR) break;
        const step = Math.min(ARM_STEP, ARM_START - lifted, Math.max(1e-3, TARGET_CLEAR - c));
        this.target.addScaledVector(this.smoothUp, step);
        lifted += step;
      }
    }
    if (Number.isNaN(this.anchorAz)) this.anchorAz = this.az;
    const distance = this.dist;
    const clearLimit = Math.min(distance, ORBIT_CLEAR_CAP) * ORBIT_CLEAR_SHARE;
    this.arm(_arm);
    let clear = this.reach(distance);
    if (this.follow && !this.dragging && steep && clear < clearLimit) {
      const want = Math.atan2(this.smoothUp.x, this.smoothUp.z);
      const goalAz = this.anchorAz + clamp(angleDiff(want, this.anchorAz), -ORBIT_MAX_SWING, ORBIT_MAX_SWING);
      this.az += angleDiff(goalAz, this.az) * (1 - Math.exp(-ORBIT_CLEAR_RATE * dt));
      this.arm(_arm);
      clear = this.reach(distance);
    }
    // under a limb the open side is below: sink toward it while the limb's wood shortens the arm
    const under = this.share < 0, ease = 1 - Math.exp(-ORBIT_CLEAR_RATE * dt);
    if (!this.follow || !under) this.dip -= this.dip * (this.follow ? ease : 1);
    else if (!this.dragging && clear < clearLimit) {
      this.dip += (MAX_EL + this.el * this.share - this.dip) * ease;
      this.arm(_arm);
      clear = this.reach(distance);
    }
    if (!this.follow || Number.isNaN(this.armReach)) this.armReach = clear;
    else {
      const rate = clear < this.armReach ? PULL_IN_RATE : REACH_EASE_RATE;
      this.armReach += (clear - this.armReach) * (1 - Math.exp(-rate * dt));
      if (clear < this.armReach && this.bark.barkClearance(_probe.copy(this.target).addScaledVector(_arm, this.armReach)) < BARK_MARGIN) {
        this.armReach = clear;
      }
    }
    this.camera.position.copy(this.target).addScaledVector(_arm, this.armReach);
    if (this.follow && this.elevation() < 0) {
      const floor = terrainHeight(this.camera.position.x, this.camera.position.z) + 0.4;
      if (this.camera.position.y < floor) this.camera.position.y = floor;
    }
    if (this.follow) {
      // Continuously lift the camera out along the smoothed normal if bark intrudes, guaranteeing
      // strict outside-wood clearance on every frame without discrete ARM_STEP sawtooth jumps.
      let lifted = 0;
      while (lifted < distance - 1e-9) {
        const c = this.bark.barkClearance(this.camera.position);
        if (c >= BARK_MARGIN) break;
        const step = Math.min(ARM_STEP, distance - lifted, Math.max(1e-3, BARK_MARGIN - c));
        this.camera.position.addScaledVector(this.smoothUp, step);
        lifted += step;
      }
    }
    this.camera.up.copy(this.up);
    this.camera.lookAt(this.target);
  }

  /**
   * The arm's elevation above the level as of the last update: el, swung to the other side of the
   * level under a limb (elevationShare) and sunk by what the limb's wood made it sink (dip), never
   * past MAX_EL below.
   */
  elevation(): number {
    return Math.max(-MAX_EL, this.el * this.share - this.dip);
  }

  /** The unit way from the target out to the camera: elevation() above the level, az round world up from +z. */
  arm(out: THREE.Vector3): THREE.Vector3 {
    const e = this.elevation(), c = Math.cos(e);
    return out.set(c * Math.sin(this.az), Math.sin(e), c * Math.cos(this.az));
  }

  /** The camera's screen-up direction, unit and square to arm and screen-right. */
  screenUp(out: THREE.Vector3): THREE.Vector3 {
    const e = this.elevation(), s = Math.sin(e);
    return out.set(-s * Math.sin(this.az), Math.cos(e), -s * Math.cos(this.az));
  }

  /**
   * The level way ahead, unit: horizontal from the camera toward the target, at any el.
   *
   * Args:
   *   out (THREE.Vector3): written and returned.
   *
   * Returns:
   *   THREE.Vector3: out.
   */
  ahead(out: THREE.Vector3): THREE.Vector3 {
    return out.set(-Math.sin(this.az), 0, -Math.cos(this.az));
  }

  /**
   * How far out along the arm the camera may sit, up to `distance`: short of the first point where
   * it would come within BARK_MARGIN of a tree's bark, the arm's first unit (the followed body's
   * own footing) aside.
   */
  private reach(distance: number): number {
    for (let t = ARM_START; t <= distance; t += ARM_STEP) {
      if (this.bark.barkClearance(_probe.copy(this.target).addScaledVector(_arm, t)) < BARK_MARGIN) {
        if (!this.follow || t === ARM_START) return t - ARM_STEP;
        let lo = t - ARM_STEP, hi = t;
        for (let k = 0; k < 6; k++) {
          const mid = 0.5 * (lo + hi);
          if (this.bark.barkClearance(_probe.copy(this.target).addScaledVector(_arm, mid)) < BARK_MARGIN) hi = mid;
          else lo = mid;
        }
        return lo;
      }
    }
    return distance;
  }
}
