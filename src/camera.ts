/**
 * Touch orbit camera: one finger orbits, two fingers pinch to zoom, the wheel zooms; follows the
 * body's middle, and draws in along its arm rather than sit in a tree's bark.
 */
import * as THREE from "three";
import { TEMPO } from "./centipede.js";
import { clamp } from "./overlay/CursorState.js";
import { releaseWhenInactive } from "./overlay/input-lifecycle.js";

/**
 * Behind and above the tail, a little to one side: on a portrait phone the body runs up the screen,
 * all of it in view, walking away from the camera as the stick's "up" does.
 */
export const START: Readonly<{ az: number; el: number; dist: number }> = { az: 2.8, el: 0.66, dist: 17 };
export const MIN_DIST = 0.8;
export const MAX_DIST = 26;   // furthest pinch-out: the whole walk area with the backdrop behind it
const MIN_EL = 0.06, MAX_EL = 1.45;
/** The camera keeps this far clear of a tree's bark, measured along its arm. */
export const BARK_MARGIN = 0.25;
/** The arm is tested for bark from this far out (the followed body's own footing nearer in), in steps of this. */
const ARM_START = 1, ARM_STEP = 0.2;
/** Wall-time rate (per second) at which the camera frame's up eases toward the climbed surface normal (1/32 per 60 Hz frame). */
export const FRAME_EASE_RATE = 1.875;
/**
 * The most of the gap to the surface's way out that the frame's up closes in one update: a sixth,
 * keeping 1 - 2 FRAME_EASE_MOST = 2/3 of the old up so a large step never whips or inverts the frame.
 */
export const FRAME_EASE_MOST = 1 / 6;
/** Wall-time rate (per second) at which a bark-shortened camera arm eases back out once bark clears. */
export const REACH_EASE_RATE = 3;
const _arm = new THREE.Vector3(), _probe = new THREE.Vector3(), _eased = new THREE.Vector3(), _across = new THREE.Vector3();
const _turn = new THREE.Quaternion();

/** What the camera keeps clear of: how far a point is from a tree's bark. */
export interface Bark { barkClearance(p: THREE.Vector3): number }

export class OrbitCam {
  /** Remove input subscriptions and release any captured pointers. */
  readonly dispose: () => void;
  private readonly camera: THREE.PerspectiveCamera;
  readonly target = new THREE.Vector3();
  /**
   * The frame the camera orbits in: its up, which eases toward the way out of the surface the followed
   * body rides, and the way az counts from, square to it. Each frame the way is carried by the least
   * rotation from the last up to the new one, so the orbit turns with the body up a trunk and under a
   * limb, and the camera's own up is the frame's. World up and +z until the body leaves the level.
   */
  readonly up = new THREE.Vector3(0, 1, 0);
  private readonly ref = new THREE.Vector3(0, 0, 1);
  az: number = START.az;
  el: number = START.el;
  dist: number = START.dist;
  /** Whether the target eases toward the followed point each frame. */
  follow = true;
  /** Current distance along the arm: pulls in at once to stay out of bark, eases back out when clear. */
  private armReach = NaN;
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
    const up = (e: PointerEvent): void => { pointers.delete(e.pointerId); };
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

  /**
   * Place the camera for this frame.
   *
   * Args:
   *   dt (number): the frame's length.
   *   goal (THREE.Vector3): what to look at when following.
   *   goalUp (THREE.Vector3): the way out of the surface there, unit, which the frame's up eases toward when following.
   */
  update(dt: number, goal: THREE.Vector3, goalUp: THREE.Vector3): void {
    // eased as quickly as the centipede lives, so it trails a walk or a dash by the same distance
    if (this.follow) {
      const k = Math.min(1, dt * 2.2 * TEMPO);
      this.target.lerp(goal, k);
      // the frame's up eases smoothly in wall time, capped at FRAME_EASE_MOST so bumpy bark and large
      // steps never whip the horizon; the eased sum keeps at least 1 - 2 FRAME_EASE_MOST = 2/3 of the
      // old up whatever goalUp is, so it is never zero and turns by under a right angle
      const eased = _eased.copy(this.up).lerp(goalUp, Math.min(dt * FRAME_EASE_RATE, FRAME_EASE_MOST)).normalize();
      this.ref.applyQuaternion(_turn.setFromUnitVectors(this.up, eased));
      this.ref.addScaledVector(eased, -this.ref.dot(eased)).normalize();
      this.up.copy(eased);
    }
    // Keep the body legible in a short landscape viewport; the user's zoom remains unchanged.
    const distance = this.dist * clamp(1 / Math.sqrt(this.camera.aspect), 0.65, 1);
    this.arm(_arm);
    const clear = this.reach(distance);
    if (!this.follow || Number.isNaN(this.armReach) || clear <= this.armReach) this.armReach = clear;
    else this.armReach += (clear - this.armReach) * Math.min(1, dt * REACH_EASE_RATE);
    this.camera.position.copy(this.target).addScaledVector(_arm, this.armReach);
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

  /** The unit way from the target out to the camera: el above the frame's level, az round its up from its way. */
  private arm(out: THREE.Vector3): THREE.Vector3 {
    const across = _across.crossVectors(this.up, this.ref), c = Math.cos(this.el);
    return out.copy(across).multiplyScalar(c * Math.sin(this.az)).addScaledVector(this.up, Math.sin(this.el)).addScaledVector(this.ref, c * Math.cos(this.az));
  }

  /**
   * The frame's level way ahead, unit: square to its up, from the camera toward the target, at any el.
   *
   * Args:
   *   out (THREE.Vector3): written and returned.
   *
   * Returns:
   *   THREE.Vector3: out.
   */
  ahead(out: THREE.Vector3): THREE.Vector3 {
    const across = _across.crossVectors(this.up, this.ref);
    return out.copy(across).multiplyScalar(-Math.sin(this.az)).addScaledVector(this.ref, -Math.cos(this.az));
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
