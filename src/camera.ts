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
const _arm = new THREE.Vector3(), _probe = new THREE.Vector3();

/** What the camera keeps clear of: how far a point is from a tree's bark. */
export interface Bark { barkClearance(p: THREE.Vector3): number }

export class OrbitCam {
  /** Remove input subscriptions and release any captured pointers. */
  readonly dispose: () => void;
  private readonly camera: THREE.PerspectiveCamera;
  readonly target = new THREE.Vector3();
  az: number = START.az;
  el: number = START.el;
  dist: number = START.dist;
  /** Whether the target eases toward the followed point each frame. */
  follow = true;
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
   */
  update(dt: number, goal: THREE.Vector3): void {
    // eased as quickly as the centipede lives, so it trails a walk or a dash by the same distance
    if (this.follow) this.target.lerp(goal, Math.min(1, dt * 2.2 * TEMPO));
    // Keep the body legible in a short landscape viewport; the user's zoom remains unchanged.
    const distance = this.dist * clamp(1 / Math.sqrt(this.camera.aspect), 0.65, 1);
    _arm.set(Math.cos(this.el) * Math.sin(this.az), Math.sin(this.el), Math.cos(this.el) * Math.cos(this.az));
    this.camera.position.copy(this.target).addScaledVector(_arm, this.reach(distance));
    this.camera.lookAt(this.target);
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
