/**
 * Unit tests for :class:`HapticService`.
 *
 * Coverage strategy: every test instantiates a service with a
 * per-case fake :interface:`HapticDeps`. No vi.mock, no
 * vi.spyOn — the fake is a concrete object that records every
 * call so assertions inspect the recorded state directly.
 *
 * Every branch of the service is exercised: the constructor's
 * reduced-motion + storage-preference matrix, the throttle gate
 * for both single and array patterns, every intensity rung, the
 * empty-array platform-reject path, and the runtime toggle's
 * side effects.
 */

import { describe, it, expect } from "vitest";
import {
  HapticService,
  INTENSITY_THREE_GAP_MS,
  INTENSITY_TWO_CAP_MS,
  PULSE_DURATION_MS,
  STORAGE_KEY,
  THROTTLE_MS_PATTERN,
  THROTTLE_MS_SINGLE,
  scaleArrayPattern,
  scaleSinglePulse,
} from "../../src/services/HapticService.js";
import type { HapticDeps } from "../../src/services/_test_hooks.js";
import { HapticPatternName } from "../../src/services/HapticPatterns.js";

// ---------------------------------------------------------------------------
// Fake deps factory — concrete object with introspection slots
// ---------------------------------------------------------------------------

interface RecordedCalls {
  vibrate: Array<number | number[]>;
  storageSet: Array<[string, string]>;
}

interface FakeHapticDeps extends HapticDeps {
  setNow(ms: number): void;
  setReduced(reduced: boolean): void;
  setStorageValue(key: string, value: string | null): void;
  setVibrateResult(result: boolean): void;
  readonly calls: RecordedCalls;
}

function makeFakeDeps(): FakeHapticDeps {
  const state = {
    now: 1000,
    reduced: false,
    storage: new Map<string, string>(),
    vibrateResult: true,
  };
  const calls: RecordedCalls = { vibrate: [], storageSet: [] };
  return {
    vibrate(pattern: number | number[]): boolean {
      calls.vibrate.push(pattern);
      return state.vibrateResult;
    },
    prefersReducedMotion: (): boolean => state.reduced,
    now: (): number => state.now,
    storageGet: (key: string): string | null => state.storage.get(key) ?? null,
    storageSet(key: string, value: string): void {
      state.storage.set(key, value);
      calls.storageSet.push([key, value]);
    },
    setNow(ms: number): void {
      state.now = ms;
    },
    setReduced(reduced: boolean): void {
      state.reduced = reduced;
    },
    setStorageValue(key: string, value: string | null): void {
      if (value === null) {
        state.storage.delete(key);
      } else {
        state.storage.set(key, value);
      }
    },
    setVibrateResult(result: boolean): void {
      state.vibrateResult = result;
    },
    calls,
  };
}

// ---------------------------------------------------------------------------
// Constructor — reduced-motion + storage matrix
// ---------------------------------------------------------------------------

describe("HapticService constructor", () => {
  it("enables by default when no stored preference and reduced-motion is off", () => {
    const deps = makeFakeDeps();
    const service = new HapticService(deps);
    expect(service.isEnabled()).toBe(true);
  });

  it("disables when stored preference is the literal 'false'", () => {
    const deps = makeFakeDeps();
    deps.setStorageValue(STORAGE_KEY, "false");
    const service = new HapticService(deps);
    expect(service.isEnabled()).toBe(false);
  });

  it("enables when stored preference is the literal 'true'", () => {
    const deps = makeFakeDeps();
    deps.setStorageValue(STORAGE_KEY, "true");
    const service = new HapticService(deps);
    expect(service.isEnabled()).toBe(true);
  });

  it("disables when reduced-motion is asserted regardless of stored preference", () => {
    const deps = makeFakeDeps();
    deps.setStorageValue(STORAGE_KEY, "true");
    deps.setReduced(true);
    const service = new HapticService(deps);
    expect(service.isEnabled()).toBe(false);
  });

  it("disables when both reduced-motion and stored 'false' coincide", () => {
    const deps = makeFakeDeps();
    deps.setStorageValue(STORAGE_KEY, "false");
    deps.setReduced(true);
    const service = new HapticService(deps);
    expect(service.isEnabled()).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// vibrate() — single-number path
// ---------------------------------------------------------------------------

describe("HapticService.vibrate (single number)", () => {
  it("returns 'disabled' when the toggle is off", () => {
    const deps = makeFakeDeps();
    deps.setStorageValue(STORAGE_KEY, "false");
    const service = new HapticService(deps);
    expect(service.vibrate(50)).toBe("disabled");
    expect(deps.calls.vibrate).toEqual([]);
  });

  it("intensity 1 dispatches a single floored pulse", () => {
    const deps = makeFakeDeps();
    const service = new HapticService(deps);
    expect(service.vibrate(80, 1)).toBe("vibrated");
    expect(deps.calls.vibrate).toEqual([[80]]);
  });

  it("intensity 2 dispatches a 1.5x scaled pulse", () => {
    const deps = makeFakeDeps();
    const service = new HapticService(deps);
    expect(service.vibrate(60, 2)).toBe("vibrated");
    expect(deps.calls.vibrate).toEqual([[90]]);
  });

  it("intensity 2 caps the scaled pulse at INTENSITY_TWO_CAP_MS", () => {
    const deps = makeFakeDeps();
    const service = new HapticService(deps);
    // 200 * 1.5 = 300; cap is 150.
    expect(service.vibrate(200, 2)).toBe("vibrated");
    expect(deps.calls.vibrate).toEqual([[INTENSITY_TWO_CAP_MS]]);
  });

  it("intensity 3 dispatches a three-element ON-OFF-ON array", () => {
    const deps = makeFakeDeps();
    const service = new HapticService(deps);
    expect(service.vibrate(70, 3)).toBe("vibrated");
    expect(deps.calls.vibrate).toEqual([[70, INTENSITY_THREE_GAP_MS, 70]]);
  });

  it("defaults intensity to 2 when omitted", () => {
    const deps = makeFakeDeps();
    const service = new HapticService(deps);
    expect(service.vibrate(60)).toBe("vibrated");
    expect(deps.calls.vibrate).toEqual([[90]]);
  });

  it("returns 'throttled' when called twice within the single-pulse window", () => {
    const deps = makeFakeDeps();
    const service = new HapticService(deps);
    expect(service.vibrate(50)).toBe("vibrated");
    deps.setNow(1000 + THROTTLE_MS_SINGLE - 1);
    expect(service.vibrate(50)).toBe("throttled");
    expect(deps.calls.vibrate.length).toBe(1);
  });

  it("returns 'vibrated' when the throttle window has elapsed", () => {
    const deps = makeFakeDeps();
    const service = new HapticService(deps);
    expect(service.vibrate(50)).toBe("vibrated");
    deps.setNow(1000 + THROTTLE_MS_SINGLE);
    expect(service.vibrate(50)).toBe("vibrated");
    expect(deps.calls.vibrate.length).toBe(2);
  });

  it("returns 'platform-reject' when the platform reports failure", () => {
    const deps = makeFakeDeps();
    deps.setVibrateResult(false);
    const service = new HapticService(deps);
    expect(service.vibrate(50)).toBe("platform-reject");
  });
});

// ---------------------------------------------------------------------------
// vibrate() — array path
// ---------------------------------------------------------------------------

describe("HapticService.vibrate (array pattern)", () => {
  it("dispatches an array pattern with each entry clamped to PULSE_DURATION_MS", () => {
    const deps = makeFakeDeps();
    const service = new HapticService(deps);
    expect(service.vibrate([10, 100, 10])).toBe("vibrated");
    expect(deps.calls.vibrate).toEqual([
      [PULSE_DURATION_MS, 100, PULSE_DURATION_MS],
    ]);
  });

  it("uses the longer THROTTLE_MS_PATTERN window between array calls", () => {
    const deps = makeFakeDeps();
    const service = new HapticService(deps);
    expect(service.vibrate([50, 50, 50])).toBe("vibrated");
    deps.setNow(1000 + THROTTLE_MS_PATTERN - 1);
    expect(service.vibrate([50, 50, 50])).toBe("throttled");
    deps.setNow(1000 + THROTTLE_MS_PATTERN);
    expect(service.vibrate([50, 50, 50])).toBe("vibrated");
  });

  it("returns 'platform-reject' for an empty array (the scaled output has no pulses)", () => {
    const deps = makeFakeDeps();
    const service = new HapticService(deps);
    expect(service.vibrate([])).toBe("platform-reject");
    expect(deps.calls.vibrate).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// vibratePattern (named recipes)
// ---------------------------------------------------------------------------

describe("HapticService.vibratePattern", () => {
  it("dispatches the named 'pop' recipe", () => {
    const deps = makeFakeDeps();
    const service = new HapticService(deps);
    expect(service.vibratePattern(HapticPatternName.Pop)).toBe("vibrated");
    expect(deps.calls.vibrate).toEqual([[75]]); // 50 -> 1.5x = 75 (intensity 2 default)
  });

  it("dispatches the named 'loot' recipe (the spammed input)", () => {
    const deps = makeFakeDeps();
    const service = new HapticService(deps);
    expect(service.vibratePattern(HapticPatternName.Loot)).toBe("vibrated");
    // 35 raw → max(35, 25 floor) = 35 → 35*1.5 = 52.5 (intensity 2)
    expect(deps.calls.vibrate).toEqual([[52.5]]);
  });

  it("dispatches the named 'error' recipe as an array", () => {
    const deps = makeFakeDeps();
    const service = new HapticService(deps);
    expect(service.vibratePattern(HapticPatternName.Error)).toBe("vibrated");
    expect(deps.calls.vibrate).toEqual([[50, 100, 50]]);
  });
});

// ---------------------------------------------------------------------------
// setEnabled
// ---------------------------------------------------------------------------

describe("HapticService.setEnabled", () => {
  it("turning on persists 'true' and does not cancel an in-flight pattern", () => {
    const deps = makeFakeDeps();
    deps.setStorageValue(STORAGE_KEY, "false");
    const service = new HapticService(deps);
    expect(service.isEnabled()).toBe(false);
    service.setEnabled(true);
    expect(service.isEnabled()).toBe(true);
    expect(deps.calls.storageSet).toEqual([[STORAGE_KEY, "true"]]);
    expect(deps.calls.vibrate).toEqual([]);
  });

  it("turning off persists 'false' and cancels any in-flight pattern with vibrate(0)", () => {
    const deps = makeFakeDeps();
    const service = new HapticService(deps);
    expect(service.isEnabled()).toBe(true);
    service.setEnabled(false);
    expect(service.isEnabled()).toBe(false);
    expect(deps.calls.storageSet).toEqual([[STORAGE_KEY, "false"]]);
    expect(deps.calls.vibrate).toEqual([0]);
  });
});

// ---------------------------------------------------------------------------
// Pure pattern math
// ---------------------------------------------------------------------------

describe("scaleSinglePulse", () => {
  it("intensity 1 returns the floor-clamped raw value", () => {
    expect(scaleSinglePulse(80, 1)).toEqual([80]);
  });

  it("intensity 1 enforces the PULSE_DURATION_MS floor", () => {
    expect(scaleSinglePulse(10, 1)).toEqual([PULSE_DURATION_MS]);
  });

  it("intensity 2 scales 1.5x and caps at INTENSITY_TWO_CAP_MS", () => {
    expect(scaleSinglePulse(60, 2)).toEqual([90]);
    expect(scaleSinglePulse(200, 2)).toEqual([INTENSITY_TWO_CAP_MS]);
  });

  it("intensity 3 returns an ON-GAP-ON triple", () => {
    expect(scaleSinglePulse(80, 3)).toEqual([80, INTENSITY_THREE_GAP_MS, 80]);
  });
});

describe("scaleArrayPattern", () => {
  it("clamps every entry to the PULSE_DURATION_MS floor", () => {
    expect(scaleArrayPattern([10, 100, 0])).toEqual([
      PULSE_DURATION_MS,
      100,
      PULSE_DURATION_MS,
    ]);
  });

  it("returns an empty array unchanged", () => {
    expect(scaleArrayPattern([])).toEqual([]);
  });
});
