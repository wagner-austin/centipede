import { describe, expect, test } from "vitest";
import {
  NIGHT_BLOOM,
  NIGHT_SKY,
  newSkyState,
  nightFactor,
  sampleSky,
} from "../src/sky-cycle.js";

describe("permanent starlit moonlit night", () => {
  test("nightFactor is permanently 1 across all times", () => {
    expect(nightFactor()).toBe(1);
    expect(nightFactor(0)).toBe(1);
    expect(nightFactor(45)).toBe(1);
    expect(nightFactor(180)).toBe(1);
  });

  test("sampleSky mutates its buffer in place with starlit moonlit night lighting at every time", () => {
    const state = newSkyState();
    expect(state.night).toBe(1);
    expect(state.keyIntensity).toBeCloseTo(NIGHT_SKY.keyIntensity, 9);
    expect(state.hemiIntensity).toBeCloseTo(NIGHT_SKY.hemiIntensity, 9);
    expect(state.bloomStrength).toBeCloseTo(NIGHT_BLOOM, 9);

    const same = sampleSky(90, state);
    expect(same).toBe(state);
    expect(state.night).toBe(1);
    expect(state.keyIntensity).toBeCloseTo(NIGHT_SKY.keyIntensity, 9);
    expect(state.hemiIntensity).toBeCloseTo(NIGHT_SKY.hemiIntensity, 9);
    expect(state.bloomStrength).toBeCloseTo(NIGHT_BLOOM, 9);
    expect(state.zenith.getHex()).toBe(NIGHT_SKY.zenith);
    expect(state.horizon.getHex()).toBe(NIGHT_SKY.horizon);
    expect(state.keyOffset.x).toBeLessThan(0);
  });
});
