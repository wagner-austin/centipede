/**
 * Touch orbit camera (board task eea0ced1): one finger orbits, two fingers pinch to zoom, the wheel
 * zooms; stays strictly relative to world gravity (0, 1, 0) with slow exponential target tracking
 * and never rotates azimuth or flips elevation from the surface under the centipede. Only when the
 * camera eye itself would sit inside solid bark or rock does it step gently out to the exterior.
 */
import * as THREE from "three";
import { clamp } from "./overlay/CursorState.js";
import { releaseWhenInactive } from "./overlay/input-lifecycle.js";
import { terrainHeight } from "./terrain.js";

/**
 * Behind and above the tail, pulled comfortably back with a low enough elevation that the trees,
 * horizon and blue skybox sit in view from the first frame.
 */
export const START: Readonly<{ az: number; el: number; dist: number }> = { az: 2.8, el: 0.28, dist: 52 };
export const MIN_DIST = 0.8;
export const MAX_DIST = 96;   // furthest pinch-out: wide view of the clearing and surrounding saplings
const MIN_EL = -0.75, MAX_EL = 1.45;
/** The camera eye keeps this far clear of solid bark or rock. */
export const BARK_MARGIN = 0.25;
/** The arm steps inward in ARM_STEP increments down to ARM_START only when the camera eye sits in wood. */
const ARM_START = 1, ARM_STEP = 0.2;
/** Smooth exponential wall-time rate (per second) for tracking the centipede's center. */
export const FOLLOW_RATE = 5.5;
/** Maximum distance the camera target may lag behind the centipede so it never runs off-screen. */
export const MAX_FOLLOW_LAG = 3.5;
/** Wall-time rates (per second) for easing eye pull-in and release when clearing solid wood/rock. */
export const PULL_IN_RATE = 10;
export const REACH_EASE_RATE = 3;

const _arm = new THREE.Vector3(), _probe = new THREE.Vector3(), _lag = new THREE.Vector3();

/** What the camera keeps clear of: how far a point is from a tree's bark. */
export interface Bark { barkClearance(p: THREE.Vector3): number }

export class OrbitCam {
  /** Remove input subscriptions and release any captured pointers. */
  readonly dispose: () => void;
  private readonly camera: THREE.PerspectiveCamera;
  readonly target = new THREE.Vector3();
  /** Permanent level world up (gravity): the horizon never tilts or rolls against tree bark normals. */
  readonly up = new THREE.Vector3(0, 1, 0);
  az: number = START.az;
  el: number = START.el;
  dist: number = START.dist;
  /** Whether the target eases slowly toward the followed point each frame. */
  follow = true;
  /** Current distance along the arm: eases smoothly in and out only when clearing solid wood/rock. */
  private armReach = NaN;
  /** Told of every touch on the view. */
  private readonly onTouch: () => void;
  private readonly bark: Bark;

  /**
   * Args:
   *   camera (THREE.PerspectiveCamera): the camera it places.
   *   el (HTMLElement): the element whose pointer and wheel events drive it.
   *   onTouch (() => void): told of every touch on it.
   *   bark (Bark): the trees' bark, which the camera eye never sits in.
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
      this.onTouch();
    }, options);
    el.addEventListener("pointermove", e => {
      const p = pointers.get(e.pointerId);
      if (!p) return;
      const before = spread();
      if (pointers.size === 1) {
        this.az -= (e.clientX - p.x) * 0.008;
        this.el = clamp(this.el + (e.clientY - p.y) * 0.006, MIN_EL, MAX_EL);
      }
      p.x = e.clientX; p.y = e.clientY;
      const after = spread();
      if (pointers.size === 2 && before > 0 && after > 0) this.dist = clamp(this.dist * before / after, MIN_DIST, MAX_DIST);
    }, options);
    const up = (e: PointerEvent): void => {
      pointers.delete(e.pointerId);
    };
    el.addEventListener("pointerup", up, options);
    el.addEventListener("pointercancel", up, options);
    el.addEventListener("lostpointercapture", up, options);
    const release = (): void => {
      const ids = [...pointers.keys()];
      pointers.clear();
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
    this.el = clamp(el, MIN_EL, MAX_EL);
    this.dist = clamp(dist, MIN_DIST, MAX_DIST);
  }

  /**
   * Place the camera for this frame, always strictly relative to gravity (world up (0, 1, 0)).
   *
   * Args:
   *   dt (number): the frame's length in wall seconds.
   *   goal (THREE.Vector3): what to track slowly when following.
   */
  update(dt: number, goal: THREE.Vector3): void {
    if (this.follow) {
      this.target.lerp(goal, 1 - Math.exp(-FOLLOW_RATE * dt));
      const lag = _lag.subVectors(this.target, goal).length();
      if (lag > MAX_FOLLOW_LAG) this.target.copy(goal).addScaledVector(_lag, MAX_FOLLOW_LAG / lag);
    }
    const distance = this.dist;
    this.arm(_arm);
    const clear = this.eyeClearDistance(distance);
    if (!this.follow || Number.isNaN(this.armReach)) this.armReach = clear;
    else {
      const rate = clear < this.armReach ? PULL_IN_RATE : REACH_EASE_RATE;
      this.armReach += (clear - this.armReach) * (1 - Math.exp(-rate * dt));
      if (clear < this.armReach && this.bark.barkClearance(_probe.copy(this.target).addScaledVector(_arm, this.armReach)) < BARK_MARGIN) {
        this.armReach = clear;
      }
    }
    this.camera.position.copy(this.target).addScaledVector(_arm, this.armReach);
    if (this.follow && this.el < 0) {
      const floor = terrainHeight(this.camera.position.x, this.camera.position.z) + 0.4;
      if (this.camera.position.y < floor) this.camera.position.y = floor;
    }
    if (this.follow) {
      // Gently lift the camera eye along world up (+y) only if the eye itself still sits in wood
      let lifted = 0;
      while (lifted < distance - 1e-9) {
        const c = this.bark.barkClearance(this.camera.position);
        if (c >= BARK_MARGIN) break;
        const step = Math.min(ARM_STEP, distance - lifted, Math.max(1e-3, BARK_MARGIN - c));
        this.camera.position.y += step;
        lifted += step;
      }
    }
    this.camera.up.copy(this.up);
    this.camera.lookAt(this.target);
  }

  /** The arm's elevation above the level, always equal to the player's gravity-relative `el`. */
  elevation(): number {
    return this.el;
  }

  /** The unit way from the target out to the camera: el above the level, az round world up from +z. */
  arm(out: THREE.Vector3): THREE.Vector3 {
    const e = this.el, c = Math.cos(e);
    return out.set(c * Math.sin(this.az), Math.sin(e), c * Math.cos(this.az));
  }

  /** The camera's screen-up direction, unit and square to arm and screen-right. */
  screenUp(out: THREE.Vector3): THREE.Vector3 {
    const e = this.el, s = Math.sin(e);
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
   * Calm eye clearance along the arm: keeps the full desired `distance` whenever the camera eye
   * itself sits in open air. Only when the eye itself lands inside bark or rock does it step
   * inward to the nearest exterior point along the arm.
   */
  private eyeClearDistance(distance: number): number {
    if (this.bark.barkClearance(_probe.copy(this.target).addScaledVector(_arm, distance)) >= BARK_MARGIN) {
      return distance;
    }
    for (let t = distance - ARM_STEP; t >= ARM_START - 1e-9; t -= ARM_STEP) {
      if (this.bark.barkClearance(_probe.copy(this.target).addScaledVector(_arm, t)) >= BARK_MARGIN) {
        if (!this.follow) return t;
        let lo = t, hi = Math.min(distance, t + ARM_STEP);
        for (let k = 0; k < 6; k++) {
          const mid = 0.5 * (lo + hi);
          if (this.bark.barkClearance(_probe.copy(this.target).addScaledVector(_arm, mid)) < BARK_MARGIN) hi = mid;
          else lo = mid;
        }
        return lo;
      }
    }
    return ARM_START - ARM_STEP;
  }
}
