/**
 * Body-relative driving fixtures for steering unit tests: a signed throttle (`> 0` forward,
 * `< 0` reverse) and body-relative steer (`+1` left, `-1` right) with matching raw stick fields.
 */
import type { Drive } from "../src/steering.js";

/** A body-relative drive with steer in [-1, 1] (+left, -right) and throttle in [-1, 1]. */
export const steerDrive = (steer: number, throttle = 1): Drive => ({
  x: -steer,
  y: throttle < 0 ? 1 : -1,
  mag: Math.abs(throttle),
  throttle,
  steer,
});
