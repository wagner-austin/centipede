import { describe, expect, test } from "vitest";
import {
  CYCLE_SECONDS,
  DUSK_BLOOM,
  DUSK_SKY,
  NIGHT_BLOOM,
  NIGHT_SKY,
  newSkyState,
  nightFactor,
  sampleSky,
} from "../src/sky-cycle.js";

describe("dusk-to-night cycle", () => {
  test("nightFactor cycles smoothly from dusk (0) to peak starlit night (1) and back to dusk", () => {
    expect(nightFactor(0)).toBeCloseTo(0, 9);
    expect(nightFactor(CYCLE_SECONDS / 4)).toBeCloseTo(0.5, 9);
    expect(nightFactor(CYCLE_SECONDS / 2)).toBeCloseTo(1, 9);
    expect(nightFactor(CYCLE_SECONDS)).toBeCloseTo(0, 9);
  });

  test("sampleSky mutates its buffer in place across dusk and starlit night lighting", () => {
    const state = newSkyState();
    expect(state.night).toBe(0);
    expect(state.keyIntensity).toBeCloseTo(DUSK_SKY.keyIntensity, 9);
    expect(state.hemiIntensity).toBeCloseTo(DUSK_SKY.hemiIntensity, 9);
    expect(state.bloomStrength).toBeCloseTo(DUSK_BLOOM, 9);

    const same = sampleSky(CYCLE_SECONDS / 2, state);
    expect(same).toBe(state);
    expect(state.night).toBeCloseTo(1, 9);
    expect(state.keyIntensity).toBeCloseTo(NIGHT_SKY.keyIntensity, 9);
    expect(state.hemiIntensity).toBeCloseTo(NIGHT_SKY.hemiIntensity, 9);
    expect(state.bloomStrength).toBeCloseTo(NIGHT_BLOOM, 9);
    expect(state.zenith.getHex()).toBe(NIGHT_SKY.zenith);
    expect(state.horizon.getHex()).toBe(NIGHT_SKY.horizon);
    expect(state.keyOffset.x).toBeLessThan(0);
  });
});
