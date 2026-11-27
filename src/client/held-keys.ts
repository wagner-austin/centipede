/**
 * What is currently held down, from either control surface.
 *
 * The on-screen joystick and the hardware keyboard both emit key
 * names, so both feed this one set and the game reads it without
 * knowing which produced what. That is the same convergence the
 * streaming half already relies on: ``overlay/Joystick.ts``
 * resolves a thumb position into WASD keys precisely so the thing
 * downstream does not need a second input path.
 *
 * Case is normalised because the two surfaces disagree about it.
 * A browser reports ``"W"`` for shift-W and ``"w"`` otherwise,
 * while the overlay emits whatever its profile JSON spells. A
 * player holding shift is still walking forward.
 */

/** A mutable record of the keys currently down. */
export class HeldKeys {
  private readonly keys = new Set<string>();

  private readonly presses = new Set<string>();

  /**
   * Note a key going down.
   *
   * Args:
   *   key: The key name, in any case.
   */
  down(key: string): void {
    const normalized = key.toLowerCase();
    if (!this.keys.has(normalized)) this.presses.add(normalized);
    this.keys.add(normalized);
  }

  /**
   * Note a key coming up.
   *
   * Args:
   *   key: The key name, in any case.
   */
  up(key: string): void {
    this.keys.delete(key.toLowerCase());
  }

  /**
   * Release everything.
   *
   * Called when the page loses focus. Without it a key held at
   * the moment of a tab switch never receives its keyup, and the
   * slime walks into a wall until the player comes back and
   * presses that key again — a bug every browser game ships once.
   */
  releaseAll(): void {
    this.keys.clear();
    this.presses.clear();
  }

  /** Consume a distinct press, retaining taps released between render frames. */
  consumePress(key: string): boolean {
    return this.presses.delete(key.toLowerCase());
  }

  /**
   * Whether a key is down NOW, or was tapped and released since the
   * last time this was asked.
   *
   * For a key the game samples once a frame as a state rather than
   * taking as a distinct press, the hop being the one. Reading
   * :attr:`held` alone loses a tap that goes down and up between two
   * frames, because it is down at neither of them, and a thumb on a
   * touch screen produces exactly that: a press cut short by the
   * browser cancelling the pointer is shorter still. Reading
   * :meth:`consumePress` alone would fire once and then stop while
   * the key stayed down, so a held key would hop once and walk.
   *
   * The latch is consumed whichever answers, so a tap counts on the
   * frame after it lands and never again.
   *
   * Args:
   *   key: The key name, in any case.
   *
   * Returns:
   *   Whether the key asks for its action this frame.
   */
  heldOrTapped(key: string): boolean {
    // The latch is taken through :meth:`consumePress` rather than
    // reached into again, so there is ONE place that consumes a press
    // and the two can never disagree about what consuming means. It
    // is called first and unconditionally, not short-circuited behind
    // the held set, because a pending press left behind by a frame
    // the held set answered would fire again after the release.
    const tapped = this.consumePress(key);
    return tapped || this.keys.has(key.toLowerCase());
  }

  /**
   * The keys currently down.
   *
   * Returns:
   *   A read-only view. Live rather than copied: the caller reads
   *   it once per frame and never retains it.
   */
  get held(): ReadonlySet<string> {
    return this.keys;
  }
}
