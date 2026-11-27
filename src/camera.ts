/**
 * Touch orbit camera: one finger orbits, two fingers pinch to zoom, the wheel zooms; follows the
 * body's middle.
 */
import * as THREE from "three";
import { clamp } from "./util.ts";

/**
 * Behind and above the tail, a little to one side: on a portrait phone the body runs up the screen,
 * all of it in view, walking away from the camera as the stick's "up" does.
 */
export const START = { az: 2.8, el: 0.66, dist: 17 } as const;
export const MIN_DIST = 0.8;
export const MAX_DIST = 26;   // furthest pinch-out: the whole walk area with the backdrop behind it
const MIN_EL = 0.06, MAX_EL = 1.45;

export class OrbitCam {
  private readonly camera: THREE.PerspectiveCamera;
  readonly target = new THREE.Vector3();
  az: number = START.az;
  el: number = START.el;
  dist: number = START.dist;
  /** Whether the target eases toward the followed point each frame. */
  follow = true;
  /** Told of every touch on the view. */
  private readonly onTouch: () => void;

  /**
   * Args:
   *   camera (THREE.PerspectiveCamera): the camera it places.
   *   el (HTMLElement): the element whose pointer and wheel events drive it.
   *   onTouch (() => void): told of every touch on it.
   */
  constructor(camera: THREE.PerspectiveCamera, el: HTMLElement, onTouch: () => void) {
    this.camera = camera;
    this.onTouch = onTouch;
    const pointers = new Map<number, { x: number; y: number }>();
    let pinch0 = 0, dist0 = this.dist;
    const spread = (): number => {
      const [a, b] = [...pointers.values()];
      return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
    };
    el.addEventListener("pointerdown", e => {
      el.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 2) { pinch0 = spread(); dist0 = this.dist; }
      this.onTouch();
    });
    el.addEventListener("pointermove", e => {
      const p = pointers.get(e.pointerId);
      if (!p) return;
      if (pointers.size === 1) {
        this.az -= (e.clientX - p.x) * 0.008;
        this.el = clamp(this.el + (e.clientY - p.y) * 0.006, MIN_EL, MAX_EL);
      }
      p.x = e.clientX; p.y = e.clientY;
      if (pointers.size === 2) this.dist = clamp(dist0 * pinch0 / Math.max(spread(), 1), MIN_DIST, MAX_DIST);
    });
    const up = (e: PointerEvent): void => { pointers.delete(e.pointerId); };
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
    el.addEventListener("wheel", e => {
      this.dist = clamp(this.dist * (1 + e.deltaY * 0.001), MIN_DIST, MAX_DIST);
      e.preventDefault();
    }, { passive: false });
  }

  /**
   * Place the camera for this frame.
   *
   * Args:
   *   dt (number): the frame's length.
   *   goal (THREE.Vector3): what to look at when following.
   */
  update(dt: number, goal: THREE.Vector3): void {
    if (this.follow) this.target.lerp(goal, Math.min(1, dt * 2.2));
    this.camera.position.set(
      this.target.x + this.dist * Math.cos(this.el) * Math.sin(this.az),
      this.target.y + this.dist * Math.sin(this.el),
      this.target.z + this.dist * Math.cos(this.el) * Math.cos(this.az));
    this.camera.lookAt(this.target);
  }
}
