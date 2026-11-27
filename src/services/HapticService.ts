/**
 * Vibration-API wrapper for the Fiesta touch overlay.
 *
 * Lifted from ``kana-pop/src/services/HapticService.ts`` and
 * rewritten under the MCPs workspace standards:
 *   - Constructor DI through :interface:`HapticDeps` — no
 *     module-level singleton, no global ``navigator`` access.
 *   - No try/catch in core logic (the Vibration API has not
 *     thrown on modern browsers in years; throwing should
 *     propagate to the boundary).
 *   - Strict types — no casts, no ``any``, no ``as const``.
 *   - Internal state guarded by ``readonly`` where it does not
 *     mutate; the runtime toggle (``enabled``) lives behind the
 *     ``setEnabled`` setter and a stored preference.
 *
 * Behaviour:
 *   - Honours ``prefers-reduced-motion: reduce`` at construction
 *     time; the user toggle persists across reloads via
 *     :func:`HapticDeps.storageSet` / :func:`HapticDeps.storageGet`.
 *   - Single-pulse throttle (``THROTTLE_MS_SINGLE``) and
 *     multi-pulse throttle (``THROTTLE_MS_PATTERN``) separate
 *     short tap-feedback from longer named recipes so a button
 *     mash does not chain into one continuous buzz.
 *   - Intensity 1/2/3 scales single-number patterns: 1=raw,
 *     2=1.5× capped at 150ms, 3=array-of-two when an array can
 *     be sent OR 2× single-pulse fallback.
 */

import {
  type HapticPatternName,
  patternFor,
} from "./HapticPatterns.js";
import type { HapticDeps } from "./_test_hooks.js";

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** Persisted-preference storage key. */
export const STORAGE_KEY = "fiesta.haptics";

/** Minimum gap between consecutive single-pulse vibrations (ms). */
export const THROTTLE_MS_SINGLE = 40;

/** Minimum gap between consecutive multi-pulse pattern vibrations (ms). */
export const THROTTLE_MS_PATTERN = 200;

/** Floor for any single pulse to remain perceptible (ms). */
export const PULSE_DURATION_MS = 25;

/** Cap on the intensity-2 scaled duration (ms). */
export const INTENSITY_TWO_CAP_MS = 150;

/** Inter-pulse gap when intensity=3 emits a two-pulse array (ms). */
export const INTENSITY_THREE_GAP_MS = 25;

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/**
 * Intensity rung. 1 is subtle, 2 is the default, 3 is strong.
 */
export enum HapticIntensity {
  Subtle = 1,
  Medium = 2,
  Strong = 3,
}

/**
 * Outcome of a vibrate attempt.
 *
 * ``Vibrated``       — the platform accepted the call.
 * ``Disabled``       — the service is currently off (user
 *                      preference or reduced-motion).
 * ``Throttled``      — a previous call landed within the
 *                      single/pattern throttle window.
 * ``PlatformReject`` — :func:`HapticDeps.vibrate` returned
 *                      false (Vibration API spec: e.g. an
 *                      empty pattern or an unsupported
 *                      shape).
 */
export enum HapticOutcome {
  Vibrated = "vibrated",
  Disabled = "disabled",
  Throttled = "throttled",
  PlatformReject = "platform-reject",
}

// ---------------------------------------------------------------------------
// Implementation
// ---------------------------------------------------------------------------

/**
 * Wrap the platform Vibration API with throttling, reduced-
 * motion gating, persisted preference, named pattern recipes,
 * and a runtime toggle.
 */
export class HapticService {
  private enabled: boolean;
  private lastVibrationMs: number;

  /**
   * Build a haptic service against an injected deps bundle.
   *
   * Args:
   *   deps: Browser-API hook bundle.
   */
  constructor(private readonly deps: HapticDeps) {
    const stored = deps.storageGet(STORAGE_KEY);
    const userPref = stored === null ? true : stored !== "false";
    const reduced = deps.prefersReducedMotion();
    this.enabled = userPref && !reduced;
    this.lastVibrationMs = 0;
  }

  /**
   * Fire a vibration directly.
   *
   * Args:
   *   pattern: Single duration in ms OR an alternating ON/OFF
   *     schedule (Vibration API spec).
   *   intensity: 1=subtle, 2=medium (default), 3=strong.
   *     Ignored when ``pattern`` is already an array — the
   *     array is taken literally.
   *
   * Returns:
   *   The vibrate outcome (see :class:`HapticOutcome`).
   */
  vibrate(
    pattern: number | readonly number[],
    intensity: HapticIntensity = HapticIntensity.Medium,
  ): HapticOutcome {
    if (!this.enabled) {
      return HapticOutcome.Disabled;
    }

    const now = this.deps.now();
    let concrete: readonly number[];
    if (typeof pattern === "number") {
      if (now - this.lastVibrationMs < THROTTLE_MS_SINGLE) {
        return HapticOutcome.Throttled;
      }
      concrete = scaleSinglePulse(pattern, intensity);
    } else {
      if (now - this.lastVibrationMs < THROTTLE_MS_PATTERN) {
        return HapticOutcome.Throttled;
      }
      concrete = scaleArrayPattern(pattern);
    }

    if (concrete.length === 0) {
      return HapticOutcome.PlatformReject;
    }

    // Always dispatch as an array — Navigator.vibrate accepts
    // `number[]` for length-1 patterns equivalently to a bare
    // number, and the uniform shape eliminates a branch the
    // single/array forms would otherwise add to the unit-test
    // coverage matrix.
    const accepted = this.deps.vibrate([...concrete]);
    if (!accepted) {
      return HapticOutcome.PlatformReject;
    }

    this.lastVibrationMs = now;
    return HapticOutcome.Vibrated;
  }

  /**
   * Fire a named recipe from :data:`HAPTIC_PATTERNS`.
   *
   * Args:
   *   name: Recipe identifier.
   *
   * Returns:
   *   The vibrate outcome (see :class:`HapticOutcome`).
   */
  vibratePattern(name: HapticPatternName): HapticOutcome {
    return this.vibrate(patternFor(name));
  }

  /**
   * Whether the service will currently emit any vibration.
   *
   * Returns:
   *   true when both the user toggle is on AND
   *   ``prefers-reduced-motion`` is not asserted at
   *   construction time.
   */
  isEnabled(): boolean {
    return this.enabled;
  }

  /**
   * Set the user-facing on/off toggle. Persists the preference.
   *
   * Args:
   *   on: New enabled state.
   */
  setEnabled(on: boolean): void {
    this.enabled = on;
    this.deps.storageSet(STORAGE_KEY, String(on));
    if (!on) {
      // Cancel any in-flight pattern per Vibration API spec.
      this.deps.vibrate(0);
    }
  }
}

// ---------------------------------------------------------------------------
// Pure pattern math (testable without the service)
// ---------------------------------------------------------------------------

/**
 * Resolve a single-pulse + intensity request to a sequence of
 * pulse durations.
 *
 * Args:
 *   raw: Caller-supplied duration in milliseconds.
 *   intensity: 1=subtle, 2=medium, 3=strong.
 *
 * Returns:
 *   A read-only array of durations. Length 1 indicates a single
 *   pulse; length 3 indicates ON-OFF-ON for intensity 3.
 */
export function scaleSinglePulse(
  raw: number,
  intensity: HapticIntensity,
): readonly number[] {
  const floor = Math.max(raw, PULSE_DURATION_MS);
  switch (intensity) {
    case HapticIntensity.Subtle:
      return [floor];
    case HapticIntensity.Medium:
      return [Math.min(floor * 1.5, INTENSITY_TWO_CAP_MS)];
    case HapticIntensity.Strong:
      return [floor, INTENSITY_THREE_GAP_MS, floor];
  }
}

/**
 * Normalize an array pattern by clamping each entry to the
 * minimum perceptible pulse duration.
 *
 * Args:
 *   pattern: Read-only array of ON/OFF durations.
 *
 * Returns:
 *   A read-only array with every entry ≥ :data:`PULSE_DURATION_MS`.
 */
export function scaleArrayPattern(
  pattern: readonly number[],
): readonly number[] {
  return pattern.map((p) => Math.max(p, PULSE_DURATION_MS));
}
