// Touch orbit camera: one finger orbits, two fingers pinch to zoom; follows the body's middle.
import * as THREE from "three";
import { clamp } from "./util.js";

// behind and above the tail, a little to one side: on a portrait phone the body runs up the screen,
// all of it in view, walking away from the camera as the stick's "up" does
export const START = { az: 2.8, el: 0.66, dist: 17 };
const MIN_DIST = 0.8;
const MAX_DIST = 26;   // furthest pinch-out: the whole walk area with the backdrop behind it

export class OrbitCam {
  constructor(camera, el) {
    this.camera = camera;
    this.target = new THREE.Vector3();
    this.az = START.az; this.el = START.el; this.dist = START.dist;
    this.follow = true;
    const pointers = new Map();
    let pinch0 = 0, dist0 = this.dist;
    el.addEventListener("pointerdown", e => {
      el.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        pinch0 = Math.hypot(a.x - b.x, a.y - b.y); dist0 = this.dist;
      }
      this.onTouch?.();
    });
    el.addEventListener("pointermove", e => {
      const p = pointers.get(e.pointerId);
      if (!p) return;
      if (pointers.size === 1) {
        this.az -= (e.clientX - p.x) * 0.008;
        this.el = clamp(this.el + (e.clientY - p.y) * 0.006, 0.06, 1.45);
      }
      p.x = e.clientX; p.y = e.clientY;
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        this.dist = clamp(dist0 * pinch0 / Math.max(Math.hypot(a.x - b.x, a.y - b.y), 1), MIN_DIST, MAX_DIST);
      }
    });
    const up = e => pointers.delete(e.pointerId);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
    el.addEventListener("wheel", e => {
      this.dist = clamp(this.dist * (1 + e.deltaY * 0.001), MIN_DIST, MAX_DIST);
      e.preventDefault();
    }, { passive: false });
  }

  update(dt, goal) {
    if (this.follow) this.target.lerp(goal, Math.min(1, dt * 2.2));
    const c = this.camera;
    c.position.set(
      this.target.x + this.dist * Math.cos(this.el) * Math.sin(this.az),
      this.target.y + this.dist * Math.sin(this.el),
      this.target.z + this.dist * Math.cos(this.el) * Math.cos(this.az));
    c.lookAt(this.target);
  }
}
