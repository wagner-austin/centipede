/**
 * Unit tests for :class:`Joystick` (pure-logic state machine)
 * + its pure pattern math. No DOM access.
 */

import { describe, expect, it } from "vitest";
import { CursorState } from "../../src/overlay/CursorState.js";
import {
  AXIS_SPLIT_COSINE,
  DEAD_ZONE_FRACTION,
  Joystick,
  MOUSE_JOYSTICK_GAIN,
  MouseJoystick,
  WASD_BINDINGS,
  emitWasdTransitions,
  wasdForOffset,
  type WasdSet,
} from "../../src/overlay/Joystick.js";

const HELD_NONE: WasdSet = { w: false, a: false, s: false, d: false };

// ---------------------------------------------------------------------------
// constants
// ---------------------------------------------------------------------------

describe("Joystick constants", () => {
  it("dead-zone fraction is the published threshold", () => {
    expect(DEAD_ZONE_FRACTION).toBeGreaterThan(0);
    expect(DEAD_ZONE_FRACTION).toBeLessThan(1);
  });

  it("axis-split cosine is cos(67.5°) ± 1e-3", () => {
    expect(Math.abs(AXIS_SPLIT_COSINE - Math.cos((67.5 * Math.PI) / 180)))
      .toBeLessThan(1e-3);
  });
});

// ---------------------------------------------------------------------------
// wasdForOffset
// ---------------------------------------------------------------------------

describe("wasdForOffset", () => {
  it("returns nothing inside the dead zone", () => {
    expect(wasdForOffset(0, 0)).toEqual(HELD_NONE);
    const halfDead = DEAD_ZONE_FRACTION / 2;
    expect(wasdForOffset(halfDead, halfDead)).toEqual(HELD_NONE);
  });

  it("returns north when pushed straight up", () => {
    expect(wasdForOffset(0, -0.8)).toEqual({
      w: true,
      a: false,
      s: false,
      d: false,
    });
  });

  it("returns south when pushed straight down", () => {
    expect(wasdForOffset(0, 0.8)).toEqual({
      w: false,
      a: false,
      s: true,
      d: false,
    });
  });

  it("returns east when pushed right", () => {
    expect(wasdForOffset(0.8, 0)).toEqual({
      w: false,
      a: false,
      s: false,
      d: true,
    });
  });

  it("returns west when pushed left", () => {
    expect(wasdForOffset(-0.8, 0)).toEqual({
      w: false,
      a: true,
      s: false,
      d: false,
    });
  });

  it("returns NE for a diagonal up+right push", () => {
    expect(wasdForOffset(0.6, -0.6)).toEqual({
      w: true,
      a: false,
      s: false,
      d: true,
    });
  });

  it("returns SW for a diagonal down+left push", () => {
    expect(wasdForOffset(-0.6, 0.6)).toEqual({
      w: false,
      a: true,
      s: true,
      d: false,
    });
  });
});

// ---------------------------------------------------------------------------
// emitWasdTransitions
// ---------------------------------------------------------------------------

describe("emitWasdTransitions", () => {
  function record(): {
    downs: Array<[string, string]>;
    ups: Array<[string, string]>;
  } {
    return { downs: [], ups: [] };
  }

  it("emits nothing when previous and next are identical", () => {
    const recorder = record();
    emitWasdTransitions(
      HELD_NONE,
      HELD_NONE,
      (k, c) => recorder.downs.push([k, c]),
      (k, c) => recorder.ups.push([k, c]),
    );
    expect(recorder.downs).toEqual([]);
    expect(recorder.ups).toEqual([]);
  });

  it("emits key_down for newly-held W", () => {
    const recorder = record();
    emitWasdTransitions(
      HELD_NONE,
      { w: true, a: false, s: false, d: false },
      (k, c) => recorder.downs.push([k, c]),
      (k, c) => recorder.ups.push([k, c]),
    );
    expect(recorder.downs).toEqual([
      [WASD_BINDINGS.north.key, WASD_BINDINGS.north.code],
    ]);
  });

  it("emits key_up for newly-released W", () => {
    const recorder = record();
    emitWasdTransitions(
      { w: true, a: false, s: false, d: false },
      HELD_NONE,
      (k, c) => recorder.downs.push([k, c]),
      (k, c) => recorder.ups.push([k, c]),
    );
    expect(recorder.ups).toEqual([
      [WASD_BINDINGS.north.key, WASD_BINDINGS.north.code],
    ]);
  });

  it("emits both down and up when transitioning N → S", () => {
    const recorder = record();
    emitWasdTransitions(
      { w: true, a: false, s: false, d: false },
      { w: false, a: false, s: true, d: false },
      (k, c) => recorder.downs.push([k, c]),
      (k, c) => recorder.ups.push([k, c]),
    );
    expect(recorder.ups).toEqual([
      [WASD_BINDINGS.north.key, WASD_BINDINGS.north.code],
    ]);
    expect(recorder.downs).toEqual([
      [WASD_BINDINGS.south.key, WASD_BINDINGS.south.code],
    ]);
  });

  it("emits transitions for the east + west axes too", () => {
    const recorder = record();
    emitWasdTransitions(
      { w: false, a: true, s: false, d: false },
      { w: false, a: false, s: false, d: true },
      (k, c) => recorder.downs.push([k, c]),
      (k, c) => recorder.ups.push([k, c]),
    );
    expect(recorder.ups).toEqual([
      [WASD_BINDINGS.west.key, WASD_BINDINGS.west.code],
    ]);
    expect(recorder.downs).toEqual([
      [WASD_BINDINGS.east.key, WASD_BINDINGS.east.code],
    ]);
  });

  it("emits key_up for newly-released S", () => {
    const recorder = record();
    emitWasdTransitions(
      { w: false, a: false, s: true, d: false },
      HELD_NONE,
      (k, c) => recorder.downs.push([k, c]),
      (k, c) => recorder.ups.push([k, c]),
    );
    expect(recorder.ups).toEqual([
      [WASD_BINDINGS.south.key, WASD_BINDINGS.south.code],
    ]);
  });

  it("emits key_down for newly-held A", () => {
    const recorder = record();
    emitWasdTransitions(
      HELD_NONE,
      { w: false, a: true, s: false, d: false },
      (k, c) => recorder.downs.push([k, c]),
      (k, c) => recorder.ups.push([k, c]),
    );
    expect(recorder.downs).toEqual([
      [WASD_BINDINGS.west.key, WASD_BINDINGS.west.code],
    ]);
  });
});

// ---------------------------------------------------------------------------
// Joystick state machine
// ---------------------------------------------------------------------------

interface JoyBundle {
  readonly joystick: Joystick;
  readonly downs: ReadonlyArray<readonly [string, string]>;
  readonly ups: ReadonlyArray<readonly [string, string]>;
}

function buildJoystick(): JoyBundle {
  const downs: Array<[string, string]> = [];
  const ups: Array<[string, string]> = [];
  const joystick = new Joystick(
    (k, c) => downs.push([k, c]),
    (k, c) => ups.push([k, c]),
  );
  return { joystick, downs, ups };
}

describe("Joystick state machine", () => {
  it("starts with no held keys", () => {
    const bundle = buildJoystick();
    expect(bundle.joystick.getHeldKeys()).toEqual(HELD_NONE);
  });

  it("updatePosition inside the dead zone keeps the state empty", () => {
    const bundle = buildJoystick();
    bundle.joystick.updatePosition(0, 0);
    expect(bundle.downs).toEqual([]);
    expect(bundle.ups).toEqual([]);
  });

  it("updatePosition to a cardinal direction holds the matching key", () => {
    const bundle = buildJoystick();
    bundle.joystick.updatePosition(0, -0.8);
    expect(bundle.joystick.getHeldKeys().w).toBe(true);
    expect(bundle.downs).toEqual([
      [WASD_BINDINGS.north.key, WASD_BINDINGS.north.code],
    ]);
  });

  it("updatePosition transitioning between cardinals emits up + down", () => {
    const bundle = buildJoystick();
    bundle.joystick.updatePosition(0.8, 0);
    bundle.joystick.updatePosition(0, 0.8);
    expect(bundle.joystick.getHeldKeys().s).toBe(true);
    expect(bundle.ups).toContainEqual([
      WASD_BINDINGS.east.key,
      WASD_BINDINGS.east.code,
    ]);
    expect(bundle.downs).toContainEqual([
      WASD_BINDINGS.south.key,
      WASD_BINDINGS.south.code,
    ]);
  });

  it("release returns to no keys + emits up for everything held", () => {
    const bundle = buildJoystick();
    bundle.joystick.updatePosition(0.8, 0);
    bundle.joystick.release();
    expect(bundle.joystick.getHeldKeys()).toEqual(HELD_NONE);
    expect(bundle.ups).toContainEqual([
      WASD_BINDINGS.east.key,
      WASD_BINDINGS.east.code,
    ]);
  });
});

describe("MouseJoystick", () => {
  it("translates the cursor by gain × normOffset and fires one mouse_move per tick", () => {
    const cursor = new CursorState();
    const moves: Array<[number, number]> = [];
    const joystick = new MouseJoystick(cursor, (x, y) => moves.push([x, y]));
    joystick.updatePosition(1, 0);
    // 0.5 + 1 × GAIN → new x
    expect(cursor.peek().x).toBeCloseTo(0.5 + MOUSE_JOYSTICK_GAIN);
    expect(cursor.peek().y).toBe(0.5);
    expect(moves).toEqual([[cursor.peek().x, cursor.peek().y]]);
  });

  it("skips both the translate and the mouse_move when the stick is inside the dead zone", () => {
    const cursor = new CursorState();
    const moves: Array<[number, number]> = [];
    const joystick = new MouseJoystick(cursor, (x, y) => moves.push([x, y]));
    // 0.1 < DEAD_ZONE_FRACTION (0.18) so it's a no-op.
    joystick.updatePosition(0.1, 0);
    expect(cursor.peek()).toEqual({ x: 0.5, y: 0.5 });
    expect(moves).toEqual([]);
  });

  it("release is a no-op — cursor stays put so a click after release lands at the last position", () => {
    const cursor = new CursorState();
    const moves: Array<[number, number]> = [];
    const joystick = new MouseJoystick(cursor, (x, y) => moves.push([x, y]));
    joystick.updatePosition(1, 0);
    const afterMove = cursor.peek();
    joystick.release();
    expect(cursor.peek()).toEqual(afterMove);
    // Only one move fired (from updatePosition, not release).
    expect(moves.length).toBe(1);
  });
});
