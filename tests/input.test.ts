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

  it("hands the steering the push and the camera's level azimuth frame", () => {
    const camera = orbit(0.7), wish = cameraWish({ x: 0.25, y: -0.5, mag: 0.6 }, camera);
    if (wish === null) throw new Error("TEST_WISH_MISSING");
    expect(wish).toStrictEqual({
      x: 0.25, y: -0.5, mag: 0.6,
      up: { x: Math.sin(0.7), y: 0, z: Math.cos(0.7) },
      ahead: { x: 0, y: 1, z: 0 },
    });
  });

  it("on the floor, rotates screen directions with the camera without changing their magnitude", () => {
    // Independent reference: add the camera yaw to the screen vector's polar angle.
    const n = new THREE.Vector3(0, 1, 0), along = new THREE.Vector3();
    for (let yaw = -6; yaw <= 6; yaw += 0.5) {
      for (const [x, y] of [[0, -1], [1, 0], [0, 1], [-1, 0], [1, -1]]) {
        if (x === undefined || y === undefined) throw new Error("TEST_VECTOR_MISSING");
        const wish = cameraWish({ x, y, mag: 0.4 }, orbit(yaw));
        if (wish === null) throw new Error("TEST_WISH_MISSING");
        wishAlong(wish, n, along);
        const angle = Math.atan2(x, y) + yaw;
        expect(Math.abs(along.y)).toBeLessThan(1e-12);
        expect(along.x).toBeCloseTo(Math.sin(angle), 12);
        expect(along.z).toBeCloseTo(Math.cos(angle), 12);
        expect(wish.mag).toBe(0.4);
      }
    }
  });

  it("on a vertical trunk, holding W points straight up regardless of camera-to-trunk azimuth offset", () => {
    const along = new THREE.Vector3();
    for (const camAz of [-2, 0, 1.1, 2.7]) {
      for (const offsetDeg of [-120, -75, -60, -30, -15, 0, 15, 30, 60, 75, 120]) {
        const trunkAz = camAz + (offsetDeg * Math.PI) / 180;
        const n = new THREE.Vector3(Math.sin(trunkAz), 0, Math.cos(trunkAz));
        const upWish = cameraWish({ x: 0, y: -1, mag: 1 }, orbit(camAz));
        if (upWish === null) throw new Error("TEST_WISH_MISSING");
        wishAlong(upWish, n, along);
        expect(along.x).toBeCloseTo(0, 12);
        expect(along.y).toBeCloseTo(1, 12);
        expect(along.z).toBeCloseTo(0, 12);
        const rightWish = cameraWish({ x: 1, y: 0, mag: 1 }, orbit(camAz));
        if (rightWish === null) throw new Error("TEST_WISH_MISSING");
        wishAlong(rightWish, n, along);
        expect(along.y).toBeCloseTo(0, 12);
        expect(along.x).toBeCloseTo(Math.cos(trunkAz), 12);
        expect(along.z).toBeCloseTo(-Math.sin(trunkAz), 12);
      }
    }
  });
});

/**
 * A level orbit camera at yaw az: its ground-projected look direction ahead().
 */
function orbit(az: number): PushCamera {
  return {
    ahead: out => out.set(-Math.sin(az), 0, -Math.cos(az)),
  };
}
