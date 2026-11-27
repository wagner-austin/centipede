/**
 * fiesta's services' production forwarders (src/services/production-hooks.ts)
 * in a real browser: haptics over navigator.vibrate and localStorage, and
 * the audio unlock's activation listener. The file stays out of
 * tests/services, whose every file runs in node wherever it is lifted.
 */

import { describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";
import { buildAudioUnlockDeps, buildHapticDeps, HTML_ACTIVATION_EVENTS } from "../src/services/production-hooks.js";

describe("buildHapticDeps", () => {
  it("vibrates only where the platform can, and never gates on reduced motion", () => {
    const pulses: (number | number[])[] = [];
    const able = buildHapticDeps({
      vibrate: (pattern: number | number[]): boolean => {
        pulses.push(pattern);
        return true;
      },
    });
    expect(able.vibrate([25])).toBe(true);
    expect(pulses).toEqual([[25]]);
    expect(buildHapticDeps({}).vibrate(25)).toBe(false);
    expect(able.prefersReducedMotion()).toBe(false);
    expect(Math.abs(able.now() - Date.now())).toBeLessThan(1_000);
  });

  it("keeps the haptics toggle in localStorage", () => {
    const deps = buildHapticDeps();
    deps.storageSet("fiesta.haptics.test", "false");
    expect(deps.storageGet("fiesta.haptics.test")).toBe("false");
    expect(window.localStorage.getItem("fiesta.haptics.test")).toBe("false");
    window.localStorage.removeItem("fiesta.haptics.test");
    expect(deps.storageGet("fiesta.haptics.test")).toBeNull();
  });
});

describe("buildAudioUnlockDeps", () => {
  it("calls back on a real activation gesture", async () => {
    expect(HTML_ACTIVATION_EVENTS).toEqual(["touchend", "pointerup", "click", "keydown", "mousedown"]);
    let activations = 0;
    buildAudioUnlockDeps().onActivation((): void => {
      activations += 1;
    });
    const target = document.createElement("button");
    target.textContent = "tap";
    document.body.appendChild(target);
    await userEvent.click(target);
    expect(activations).toBeGreaterThanOrEqual(3);
    target.remove();
  });
});
