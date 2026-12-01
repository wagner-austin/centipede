/**
 * A player's wish for a world heading on the floor, as the steering cases ask for one: the stick
 * pushed straight up the screen, at `mag`, under a camera whose frame is the world's, up +y, looking
 * along the heading. Steering's wishAlong runs that push ahead, along the heading itself, so the
 * wish turns the head toward `heading` (tests/input.test.ts holds the camera's own wishes).
 */
import type { Drive } from "../src/steering.js";

/** The wish to head `heading` (radians, 0 along +z, pi / 2 along +x) at `mag` (0..1). */
export const headingDrive = (heading: number, mag: number): Drive =>
  ({ x: 0, y: -1, mag, up: { x: 0, y: 1, z: 0 }, ahead: { x: Math.sin(heading), y: 0, z: Math.cos(heading) } });
