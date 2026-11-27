/** Continuous joystick displacement for local games, driven by the shared DOM wiring. */
import { DEAD_ZONE_FRACTION } from "./Joystick.js";

/**
 * Retain a thumb's continuous direction and strength rather than quantising it into key presses.
 * The same dead zone as the WASD joystick rescales the remaining travel to full strength.
 */
export class AnalogJoystick {
  x = 0;
  y = 0;
  active = false;

  /**
   * Record a pointer offset and cap it at the circular rim.
   *
   * Args:
   *   normX: Horizontal displacement divided by the base radius, right positive.
   *   normY: Vertical displacement divided by the base radius, down positive.
   */
  updatePosition(normX: number, normY: number): void {
    const length = Math.hypot(normX, normY);
    const scale = length > 1 ? 1 / length : 1;
    this.x = normX * scale;
    this.y = normY * scale;
    this.active = true;
  }

  /** Return the thumb and its active state to rest. */
  release(): void {
    this.x = 0;
    this.y = 0;
    this.active = false;
  }

  /** Strength beyond the dead zone, from zero to one inclusive. */
  magnitude(): number {
    const length = Math.min(1, Math.hypot(this.x, this.y));
    return length < DEAD_ZONE_FRACTION ? 0 : (length - DEAD_ZONE_FRACTION) / (1 - DEAD_ZONE_FRACTION);
  }
}
