import { describe, expect, it } from "vitest";
import { AnalogJoystick } from "../../src/overlay/AnalogJoystick.js";

describe("continuous joystick", () => {
  it("keeps direction while limiting travel and scaling the shared dead zone", (): void => {
    const stick = new AnalogJoystick();
    for (let degrees = -180; degrees <= 180; degrees += 15) {
      const radians = degrees * Math.PI / 180;
      for (const radius of [0, 0.1, 0.18, 0.59, 1, 4]) {
        stick.updatePosition(Math.cos(radians) * radius, Math.sin(radians) * radius);
        expect(stick.x).toBeCloseTo(Math.cos(radians) * Math.min(radius, 1), 12);
        expect(stick.y).toBeCloseTo(Math.sin(radians) * Math.min(radius, 1), 12);
        // The shared 18% dead zone leaves 82% of thumb travel for the full 0..1 strength range.
        expect(stick.magnitude()).toBeCloseTo(Math.max(0, (Math.min(radius, 1) - 0.18) / 0.82), 12);
        expect(stick.magnitude()).toBeGreaterThanOrEqual(0);
        expect(stick.magnitude()).toBeLessThanOrEqual(1);
        expect(stick.active).toBe(true);
      }
    }
    stick.release();
    expect([stick.x, stick.y, stick.active, stick.magnitude()]).toEqual([0, 0, false, 0]);
  });
});
