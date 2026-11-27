/**
 * Named vibration recipes for the Fiesta overlay.
 *
 * Pure data — no IO, no DOM, no hooks. Imported by
 * :class:`HapticService` and the overlay components so every
 * button's haptic signature is locked at one site and a rename
 * cascades through the codebase.
 *
 * Pattern semantics:
 *   number     — single pulse of N milliseconds.
 *   number[]   — alternating ON / OFF durations (Vibration API
 *                spec): ``[on, off, on, off, ...]``.
 *
 * Catalogue entries:
 *   pop      — light tap; per-keystroke confirmation.
 *   error    — short double buzz; out-of-range / failed action.
 *   success  — short fanfare; level up / quest complete echo.
 *   loot     — single firm pulse paired with the LOOT button —
 *              the loot button is the most-spammed input in a
 *              Fiesta grind session, so the recipe is short and
 *              throttled hard at the service boundary.
 *   gameOver — long mournful pattern; death.
 */

/** Names of every defined haptic recipe. */
export enum HapticPatternName {
  Pop = "pop",
  Error = "error",
  Success = "success",
  Loot = "loot",
  GameOver = "gameOver",
}

/**
 * Catalogue of haptic recipes. Each value is either a single pulse
 * duration in milliseconds or an alternating ON/OFF schedule
 * (Vibration API spec).
 */
export const HAPTIC_PATTERNS: Readonly<
  Record<HapticPatternName, number | readonly number[]>
> = {
  [HapticPatternName.Pop]: 50,
  [HapticPatternName.Error]: [50, 100, 50],
  [HapticPatternName.Success]: [50, 50, 50, 50, 100],
  [HapticPatternName.Loot]: 35,
  [HapticPatternName.GameOver]: [100, 50, 100, 50, 300],
};

/**
 * Resolve a recipe name to its concrete pattern value.
 *
 * Args:
 *   name: Recipe name from :class:`HapticPatternName`.
 *
 * Returns:
 *   The named pattern value: a single pulse duration in
 *   milliseconds, or an alternating ON/OFF schedule.
 */
export function patternFor(name: HapticPatternName): number | readonly number[] {
  return HAPTIC_PATTERNS[name];
}
