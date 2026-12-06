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
import { angleDiff } from "./util.js";

/**
 * Behind and above the tail, pulled comfortably back with a low enough elevation that the trees,
 * horizon and blue skybox sit in view from the first frame.
 */
export const START: Readonly<{ az: number; el: number; dist: number }> = { az: 2.8, el: 0.28, dist: 24 };
export const MIN_DIST = 0.8;
export const MAX_DIST = 34;   // furthest pinch-out: wide view of the clearing and surrounding saplings
const MIN_EL = -0.75, MAX_EL = 1.45;
/** The camera keeps this far clear of a tree's bark, measured along its arm. */
export const BARK_MARGIN = 0.25;
/** The arm is tested for bark from this far out (the followed body's own footing nearer in), in steps of this. */
const ARM_START = 1, ARM_STEP = 0.2;
/** Wall-time rate (per second) at which a bark-shortened camera arm eases back out once bark clears. */
export const REACH_EASE_RATE = 3;
/**
 * When bark shortens the following camera arm below this share of its desired distance on steep bark,
 * or the arm drifts past ORBIT_OPEN_ANGLE from the trunk's outward side, orbit azimuth smoothly toward
 * the open side at up to ORBIT_CLEAR_RATE (rad/s) instead of zooming in close.
 */
export const ORBIT_CLEAR_SHARE = 0.75;
export const ORBIT_OPEN_ANGLE = Math.PI / 3;
export const ORBIT_CLEAR_RATE = 2.5;
const _arm = new THREE.Vector3(), _probe = new THREE.Vector3();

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
  /** Current distance along the arm: pulls in at once to stay out of bark, eases back out when clear. */
  private armReach = NaN;
  /** Whether the user currently holds a pointer on the view (pauses automatic trunk-avoidance orbit). */
  private dragging = false;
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
    const steep = Math.hypot(goalUp.x, goalUp.z) > 0.35;
    if (this.follow && steep) {
      // On a curved sapling trunk the lagged target can cut inside wood; lift it onto the open side
      // before probing the arm so shallow angles never trip the first probe and snap the arm in.
      for (let lift = ARM_STEP; lift <= ARM_START && this.bark.barkClearance(this.target) < BARK_MARGIN; lift += ARM_STEP) {
        this.target.addScaledVector(goalUp, ARM_STEP);
      }
    }
    const distance = this.dist;
    this.arm(_arm);
    let clear = this.reach(distance);
    if (this.follow && !this.dragging && steep) {
      const want = Math.atan2(goalUp.x, goalUp.z), off = angleDiff(want, this.az);
      if (clear < distance * ORBIT_CLEAR_SHARE) {
        const maxTurn = dt * ORBIT_CLEAR_RATE;
        this.az += clamp(off, -maxTurn, maxTurn);
        this.arm(_arm);
        clear = this.reach(distance);
      } else if (Math.abs(off) > ORBIT_OPEN_ANGLE) {
        const edge = angleDiff(want - Math.sign(off) * ORBIT_OPEN_ANGLE, this.az);
        const maxTurn = dt * ORBIT_CLEAR_RATE * 0.5;
        this.az += clamp(edge, -maxTurn, maxTurn);
        this.arm(_arm);
        clear = this.reach(distance);
      }
    }
    if (!this.follow || Number.isNaN(this.armReach) || clear <= this.armReach) this.armReach = clear;
    else this.armReach += (clear - this.armReach) * Math.min(1, dt * REACH_EASE_RATE);
    this.camera.position.copy(this.target).addScaledVector(_arm, this.armReach);
    if (this.follow && this.el < 0) {
      const floor = terrainHeight(this.camera.position.x, this.camera.position.z) + 0.4;
      if (this.camera.position.y < floor) this.camera.position.y = floor;
    }
    if (this.follow) {
      // On a curved sapling trunk the lagged target or first arm step can sit in bark; lift out along
      // the live surface normal until clear so the camera never enters wood.
      for (let lift = ARM_STEP; lift <= distance && this.bark.barkClearance(this.camera.position) < BARK_MARGIN; lift += ARM_STEP) {
        this.camera.position.addScaledVector(goalUp, ARM_STEP);
      }
    }
    this.camera.up.copy(this.up);
    this.camera.lookAt(this.target);
  }

  /** The unit way from the target out to the camera: el above the level, az round world up from +z. */
  arm(out: THREE.Vector3): THREE.Vector3 {
    const c = Math.cos(this.el);
    return out.set(c * Math.sin(this.az), Math.sin(this.el), c * Math.cos(this.az));
  }

  /** The camera's screen-up direction, unit and square to arm and screen-right. */
  screenUp(out: THREE.Vector3): THREE.Vector3 {
    const s = Math.sin(this.el);
    return out.set(-s * Math.sin(this.az), Math.cos(this.el), -s * Math.cos(this.az));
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
      if (this.bark.barkClearance(_probe.copy(this.target).addScaledVector(_arm, t)) < BARK_MARGIN) return t - ARM_STEP;
    }
    return distance;
  }
}
