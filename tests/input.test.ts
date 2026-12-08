import { describe, expect, it } from "vitest";
import { HeldKeys } from "../src/client/held-keys.js";
import { AnalogJoystick } from "../src/overlay/AnalogJoystick.js";
import { REVERSE_CONE, bodyDrive, screenPush } from "../src/input.js";

describe("movement", () => {
  it("samples a quick tap once and a held key continuously without replaying a released press", () => {
    const held = new HeldKeys();
    held.down(" ");
    held.up(" ");
    expect(held.heldOrTapped(" ")).toBe(true);
    expect(held.heldOrTapped(" ")).toBe(false);
    held.down("W");
    expect(held.heldOrTapped("w")).toBe(true);
    expect(held.heldOrTapped("W")).toBe(true);
    held.up("w");
    expect(held.heldOrTapped("W")).toBe(false);
  });

  it("treats alternative keys as one direction, so opposing directions cancel", () => {
    const held = new HeldKeys();
    for (const key of ["w", "ArrowUp", "s"]) held.down(key);
    expect(screenPush(new AnalogJoystick(), held)).toBeNull();
    held.releaseAll();
    for (const key of ["a", "ArrowLeft", "d"]) held.down(key);
    expect(screenPush(new AnalogJoystick(), held)).toBeNull();
  });

  it("keeps one press per key depression and releases every latch", () => {
    const held = new HeldKeys();
    held.down("W"); held.down("w");
    expect(held.held.has("w")).toBe(true);
    expect(held.consumePress("w")).toBe(true);
    expect(held.consumePress("W")).toBe(false);
    held.up("W");
    expect(held.held.has("w")).toBe(false);
    held.down("w"); held.releaseAll();
    expect(held.consumePress("w")).toBe(false);
    expect(held.held.has("w")).toBe(false);
  });

  it("has a dead zone and a bounded analogue push for every generated direction", () => {
    const stick = new AnalogJoystick();
    stick.updatePosition(0.1, 0);
    expect(stick.magnitude()).toBe(0);
    for (let angle = -180; angle <= 180; angle += 15) {
      for (const radius of [0.18, 0.59, 1, 4]) {
        const radians = angle * Math.PI / 180;
        stick.updatePosition(Math.cos(radians) * radius, Math.sin(radians) * radius);
        expect(Math.hypot(stick.x, stick.y)).toBeCloseTo(Math.min(radius, 1), 12);
        expect(stick.magnitude()).toBeCloseTo((Math.min(radius, 1) - 0.18) / 0.82, 12);
        expect(stick.active).toBe(true);
      }
    }
    stick.release();
    expect([stick.x, stick.y, stick.active, stick.magnitude()]).toEqual([0, 0, false, 0]);
  });

  it("uses keyboard at full push and preserves analogue magnitude otherwise", () => {
    const held = new HeldKeys(), stick = new AnalogJoystick();
    expect(screenPush(stick, held)).toBeNull();
    stick.updatePosition(0.59, 0);
    const analogue = screenPush(stick, held);
    if (analogue === null) throw new Error("TEST_PUSH_MISSING");
    expect([analogue.x, analogue.y]).toEqual([0.59, 0]);
    expect(analogue.mag).toBeCloseTo(0.5, 12);
    held.down("w"); held.down("d");
    expect(screenPush(stick, held)).toEqual({ x: 1, y: -1, mag: 1 });
    held.releaseAll(); stick.release();
    expect(bodyDrive(null)).toBeNull();
    expect(bodyDrive({ x: 0, y: 0, mag: 0.5 })).toBeNull();
  });

  it("maps up to forward, left/right to body-relative turn, and down past REVERSE_CONE to slow reverse", () => {
    const up = bodyDrive({ x: 0, y: -1, mag: 1 });
    expect(up).toStrictEqual({ x: 0, y: -1, mag: 1, throttle: 1, steer: -0 });

    const left = bodyDrive({ x: -1, y: 0, mag: 0.8 });
    expect(left).toStrictEqual({ x: -1, y: 0, mag: 0.8, throttle: 0.8, steer: 1 });

    const right = bodyDrive({ x: 1, y: 0, mag: 0.8 });
    expect(right).toStrictEqual({ x: 1, y: 0, mag: 0.8, throttle: 0.8, steer: -1 });

    // Slight downward thumb drift within REVERSE_CONE stays forward while turning right.
    const driftRight = bodyDrive({ x: 0.95, y: 0.2, mag: 0.97 });
    if (driftRight === null) throw new Error("TEST_DRIVE_MISSING");
    expect(0.2 / Math.hypot(0.95, 0.2)).toBeLessThan(REVERSE_CONE);
    expect(driftRight.throttle).toBe(0.97);
    expect(driftRight.steer).toBeLessThan(-0.9);

    // Pulling straight down or down-right past REVERSE_CONE engages negative reverse throttle.
    const down = bodyDrive({ x: 0, y: 1, mag: 0.6 });
    expect(down).toStrictEqual({ x: 0, y: 1, mag: 0.6, throttle: -0.6, steer: -0 });

    const downRight = bodyDrive({ x: 1, y: 1, mag: 1 });
    if (downRight === null) throw new Error("TEST_DRIVE_MISSING");
    expect(downRight.throttle).toBe(-1);
    expect(downRight.steer).toBeCloseTo(-Math.SQRT1_2, 12);
  });
});
