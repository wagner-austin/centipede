/**
 * Virtual joystick — pure WASD state machine driven by
 * normalized pointer offsets.
 *
 * No DOM access. The class consumes a single ``updatePosition``
 * call per pointer-move event (normalized to the joystick
 * radius) plus a ``release`` call when the finger lifts. The
 * production DOM wiring (Pointer Events on the base element,
 * stick translate updates, setPointerCapture) lives in
 * ``dom-wiring.ts`` and is excluded from coverage.
 */

import type { CursorState } from "./CursorState.js";
import type {
  KeyDownSink,
  KeyUpSink,
} from "./_test_hooks.js";

/**
 * Sink invoked with a fresh normalized cursor position each time
 * the mouse-mode joystick ticks. Production wires it to
 * ``session.sendMouseMove(x, y)``.
 */
export interface MouseMoveSink {
  (x: number, y: number): void;
}

/**
 * How far the cursor moves per tick when the stick is fully
 * displaced. Applied as ``delta = normOffset * MOUSE_JOYSTICK_GAIN``.
 * Tuned small so slow sweeps land pixel-precise; a full-stick sweep
 * across the screen takes about 8 s of held displacement before
 * the cursor hits the far edge — the previous 0.02 gain was too
 * twitchy for the desktop-passthrough games hub (user report
 * 2026-07-07).
 */
export const MOUSE_JOYSTICK_GAIN = 0.005;

/**
 * The four WASD keys the joystick can press, with the literal
 * ``key`` + ``code`` strings Vibeshine forwards to the host.
 */
export const WASD_BINDINGS: Readonly<
  Record<"north" | "south" | "east" | "west", { key: string; code: string }>
> = {
  north: { key: "w", code: "KeyW" },
  south: { key: "s", code: "KeyS" },
  east: { key: "d", code: "KeyD" },
  west: { key: "a", code: "KeyA" },
};

/**
 * Stick distance (as a fraction of the joystick radius) below
 * which no movement key is pressed. Prevents spurious motion
 * from a thumb resting on the center.
 */
export const DEAD_ZONE_FRACTION = 0.18;

/**
 * Cosine of the 67.5° axis-split angle — the threshold between
 * "primarily cardinal" and "diagonal" wedges. A direction is
 * "primarily north" when its Y is below ``-cos(67.5°) ×
 * magnitude`` AND its X is above ``-cos(67.5°) × magnitude``.
 */
export const AXIS_SPLIT_COSINE = 0.3826;

/** Set of WASD direction labels currently emitted as held keys. */
export interface WasdSet {
  readonly w: boolean;
  readonly a: boolean;
  readonly s: boolean;
  readonly d: boolean;
}

const NO_KEYS: WasdSet = { w: false, a: false, s: false, d: false };

/**
 * Compute which WASD keys should be held given a stick offset
 * from the joystick center, expressed in the joystick's local
 * coordinate frame (right + down positive).
 *
 * Args:
 *   normX: Stick X offset as a fraction of the joystick radius
 *     (range [-1, 1]).
 *   normY: Stick Y offset as a fraction of the joystick radius
 *     (range [-1, 1]).
 *
 * Returns:
 *   The set of held WASD keys.
 */
export function wasdForOffset(normX: number, normY: number): WasdSet {
  const magnitude = Math.hypot(normX, normY);
  if (magnitude < DEAD_ZONE_FRACTION) {
    return NO_KEYS;
  }
  const xThreshold = magnitude * AXIS_SPLIT_COSINE;
  const yThreshold = magnitude * AXIS_SPLIT_COSINE;
  return {
    w: normY < -yThreshold,
    s: normY > yThreshold,
    a: normX < -xThreshold,
    d: normX > xThreshold,
  };
}

/**
 * Diff two WASD sets and emit key_down for newly-held keys +
 * key_up for newly-released keys.
 *
 * Args:
 *   previous: WASD set held before the change.
 *   next: WASD set held after the change.
 *   onKeyDown: Sink for newly-held keys.
 *   onKeyUp: Sink for newly-released keys.
 */
export function emitWasdTransitions(
  previous: WasdSet,
  next: WasdSet,
  onKeyDown: KeyDownSink,
  onKeyUp: KeyUpSink,
): void {
  if (next.w && !previous.w) {
    onKeyDown(WASD_BINDINGS.north.key, WASD_BINDINGS.north.code);
  } else if (!next.w && previous.w) {
    onKeyUp(WASD_BINDINGS.north.key, WASD_BINDINGS.north.code);
  }
  if (next.s && !previous.s) {
    onKeyDown(WASD_BINDINGS.south.key, WASD_BINDINGS.south.code);
  } else if (!next.s && previous.s) {
    onKeyUp(WASD_BINDINGS.south.key, WASD_BINDINGS.south.code);
  }
  if (next.a && !previous.a) {
    onKeyDown(WASD_BINDINGS.west.key, WASD_BINDINGS.west.code);
  } else if (!next.a && previous.a) {
    onKeyUp(WASD_BINDINGS.west.key, WASD_BINDINGS.west.code);
  }
  if (next.d && !previous.d) {
    onKeyDown(WASD_BINDINGS.east.key, WASD_BINDINGS.east.code);
  } else if (!next.d && previous.d) {
    onKeyUp(WASD_BINDINGS.east.key, WASD_BINDINGS.east.code);
  }
}

/**
 * Joystick state machine. The DOM wiring layer feeds it
 * normalized pointer offsets + a release signal.
 */
export class Joystick {
  private active: WasdSet;

  /**
   * Build a joystick state machine.
   *
   * Args:
   *   onKeyDown: Sink for WASD key_down emits.
   *   onKeyUp: Sink for WASD key_up emits.
   */
  constructor(
    private readonly onKeyDown: KeyDownSink,
    private readonly onKeyUp: KeyUpSink,
  ) {
    this.active = NO_KEYS;
  }

  /**
   * Currently-held WASD set. Useful for snapshot assertions
   * + UI badge.
   *
   * Returns:
   *   The :type:`WasdSet` representing held keys.
   */
  getHeldKeys(): WasdSet {
    return this.active;
  }

  /**
   * Update the joystick's pointer offset in normalized
   * coordinates [−1, 1]. Triggers WASD transition emits.
   *
   * Args:
   *   normX: Pointer X offset / joystick radius.
   *   normY: Pointer Y offset / joystick radius.
   */
  updatePosition(normX: number, normY: number): void {
    this.transitionTo(wasdForOffset(normX, normY));
  }

  /**
   * Release the joystick — emit key_up for every held WASD key.
   */
  release(): void {
    this.transitionTo(NO_KEYS);
  }

  private transitionTo(next: WasdSet): void {
    emitWasdTransitions(this.active, next, this.onKeyDown, this.onKeyUp);
    this.active = next;
  }
}

/**
 * Mouse-mode joystick — same DOM wiring as :class:`Joystick`, but
 * translates stick displacement into a cursor delta instead of
 * WASD key events. On every ``updatePosition`` call the cursor
 * moves by ``(normX, normY) * MOUSE_JOYSTICK_GAIN`` (clamped by
 * :class:`CursorState`) and one ``mouse_move`` packet fires. On
 * ``release`` the cursor stops but stays put — clicks after
 * release land at the last position.
 */
export class MouseJoystick {
  constructor(
    private readonly cursor: CursorState,
    private readonly onMouseMove: MouseMoveSink,
  ) {}

  /**
   * Consume a normalized pointer offset. Applies the gain,
   * translates the cursor, and fires ``onMouseMove`` at the
   * post-translate position.
   *
   * Args:
   *   normX: Pointer X offset / joystick radius (range [-1, 1]).
   *   normY: Pointer Y offset / joystick radius (range [-1, 1]).
   */
  updatePosition(normX: number, normY: number): void {
    const magnitude = Math.hypot(normX, normY);
    if (magnitude < DEAD_ZONE_FRACTION) {
      return;
    }
    this.cursor.translate(
      normX * MOUSE_JOYSTICK_GAIN,
      normY * MOUSE_JOYSTICK_GAIN,
    );
    const position = this.cursor.peek();
    this.onMouseMove(position.x, position.y);
  }

  /**
   * Release the stick. No-op — the cursor stays put so a click
   * fired right after release lands at the last position.
   */
  release(): void {
    // No wire event on release. The cursor state is retained;
    // subsequent :class:`SkillButton` click emits use it as the
    // click position.
  }
}
