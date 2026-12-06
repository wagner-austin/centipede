import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { HeldKeys } from "../src/client/held-keys.js";
import { AnalogJoystick } from "../src/overlay/AnalogJoystick.js";
import { cameraWish, screenPush, type PushCamera } from "../src/input.js";
import { wishAlong } from "../src/steering.js";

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
    expect(cameraWish(null, orbit(1))).toBeNull();
  });

  it("hands the steering the push and the camera's view plane as they are", () => {
    const camera = orbit(0.7, 0.66), wish = cameraWish({ x: 0.25, y: -0.5, mag: 0.6 }, camera);
    if (wish === null) throw new Error("TEST_WISH_MISSING");
    expect(wish).toStrictEqual({
      x: 0.25, y: -0.5, mag: 0.6,
      up: { x: Math.cos(0.66) * Math.sin(0.7), y: Math.sin(0.66), z: Math.cos(0.66) * Math.cos(0.7) },
      ahead: { x: -Math.sin(0.66) * Math.sin(0.7), y: Math.cos(0.66), z: -Math.sin(0.66) * Math.cos(0.7) },
    });
  });

  it("on the floor, rotates screen directions with the camera at any elevation without changing their magnitude", () => {
    // Independent reference: add the camera yaw to the screen vector's polar angle.
    const n = new THREE.Vector3(0, 1, 0), along = new THREE.Vector3();
    for (const el of [0.06, 0.66, 1.45]) {
      for (let yaw = -6; yaw <= 6; yaw += 0.5) {
        for (const [x, y] of [[0, -1], [1, 0], [0, 1], [-1, 0], [1, -1]]) {
          if (x === undefined || y === undefined) throw new Error("TEST_VECTOR_MISSING");
          const wish = cameraWish({ x, y, mag: 0.4 }, orbit(yaw, el));
          if (wish === null) throw new Error("TEST_WISH_MISSING");
          wishAlong(wish, n, along);
          const angle = Math.atan2(x, y) + yaw;
          expect(Math.abs(along.y)).toBeLessThan(1e-12);
          expect(along.x).toBeCloseTo(Math.sin(angle), 12);
          expect(along.z).toBeCloseTo(Math.cos(angle), 12);
          expect(wish.mag).toBe(0.4);
        }
      }
    }
  });
});

/**
 * A level world-up orbit camera at yaw az and elevation el: its outward arm and screen-up unit vectors.
 */
function orbit(az: number, el = 0.66): PushCamera {
  return {
    arm: out => out.set(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az)),
    screenUp: out => out.set(-Math.sin(el) * Math.sin(az), Math.cos(el), -Math.sin(el) * Math.cos(az)),
  };
}
