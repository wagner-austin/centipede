/**
 * Mutable, normalized cursor position (both axes ∈ [0, 1]) shared
 * by direct pointer input, the joystick, the camera pad and click
 * buttons. Direct input sets an absolute position; relative controls
 * continue from it. Only initial construction starts at ``(0.5, 0.5)``.
 *
 * Pure logic: no DOM, no packet emission. The production glue in
 * ``boot/stream.ts`` builds one instance per session and wires it
 * as both the joystick's cursor sink and the click buttons'
 * position peek.
 */

/**
 * Clamp a value into ``[lo, hi]``. Named so tests can exercise
 * the exact function without shadowing ``Math.max`` / ``Math.min``
 * in the runtime path.
 */
export function clamp(value: number, lo: number, hi: number): number {
  if (value < lo) {
    return lo;
  }
  if (value > hi) {
    return hi;
  }
  return value;
}

/**
 * Cursor position tracker. All coordinates are normalized to
 * ``[0, 1]`` — the same shape Vibeshine's mouse-move packet uses.
 */
export class CursorState {
  private cursorX: number;
  private cursorY: number;

  /**
   * Construct a cursor pinned at the center of the display. The
   * SPA has no way to read the real Windows cursor position, so
   * the first joystick move starts from an assumed centre.
   */
  constructor() {
    this.cursorX = 0.5;
    this.cursorY = 0.5;
  }

  /**
   * Read the current normalized cursor position.
   *
   * Returns:
   *   Pair ``{x, y}`` where each value is in ``[0, 1]``.
   */
  peek(): { readonly x: number; readonly y: number } {
    return { x: this.cursorX, y: this.cursorY };
  }

  /** Record an absolute remote position from a direct tap, drag or hover. */
  setPosition(x: number, y: number): void {
    this.cursorX = clamp(x, 0, 1);
    this.cursorY = clamp(y, 0, 1);
  }

  /**
   * Add a normalized delta to the cursor, clamping into
   * ``[0, 1]`` on both axes. The joystick calls this on every
   * tick; the delta is scaled by the caller's own sensitivity
   * constant so the joystick doesn't have to know about the
   * cursor's range.
   *
   * Args:
   *   dx: X delta in normalized units.
   *   dy: Y delta in normalized units.
   */
  translate(dx: number, dy: number): void {
    this.setPosition(this.cursorX + dx, this.cursorY + dy);
  }
}
