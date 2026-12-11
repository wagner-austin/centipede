/**
 * Behavioral verification of SignedBallCache (src/signed-balls.ts): 1-Lipschitz clearance,
 * inside/outside classification, lower-bound queries, MRU promotion, spatial cell eviction,
 * and wide-ball ring wraparound.
 */
import { describe, expect, test } from "vitest";
import { SignedBallCache } from "../src/signed-balls.js";

describe("SignedBallCache", () => {
  test("empty cache reports false clearance, unknown classification, and NaN lower bound", () => {
    const cache = new SignedBallCache(1e-6);
    expect(cache.clearWithin(0, 0, 0, 0.1)).toBe(false);
    expect(cache.classify(0, 0, 0, 0)).toBe(0);
    expect(Number.isNaN(cache.lower(0, 0, 0))).toBe(true);
  });

  test("records local spatial balls and global ring balls, certifying outside, inside, and misses", () => {
    const cache = new SignedBallCache(1e-6);
    // Small gap (|gap| <= 0.015) stays in slot 0 and spatial cell without expanding the wide ring.
    cache.record(0.2, 0.2, 0.2, 0.01, true);
    expect(cache.clearWithin(0.2, 0.2, 0.2, 0.005)).toBe(true);
    expect(cache.clearWithin(0.2, 0.2, 0.2, 0.02)).toBe(false);
    expect(cache.classify(0.2, 0.2, 0.2, 0.005)).toBe(1);

    // Positive wide ball in cell (1, 1, 1) and negative exact ball in cell (2, 2, 2).
    cache.record(1.5, 1.5, 1.5, 0.4, false);
    cache.record(2.5, 2.5, 2.5, -0.3, true);
    // Negative exact ball classifies nearby points as inside (-1) and far points as unknown (0).
    expect(cache.classify(2.55, 2.5, 2.5, 0)).toBe(-1);
    expect(cache.classify(2.9, 2.5, 2.5, 0)).toBe(0);
    expect(cache.classify(2.5, 2.9, 2.5, 0)).toBe(0);
    expect(cache.classify(2.5, 2.5, 2.9, 0)).toBe(0);
    // Non-exact negative ball (inexact lower bound) never certifies inside.
    cache.record(3.5, 3.5, 3.5, -0.2, false);
    expect(cache.classify(3.5, 3.5, 3.5, 0)).toBe(0);
    // Whisker equal to negative ball gap yields outM <= 0 and inM <= 0 -> unknown; smaller whisker certifies outside.
    expect(cache.classify(2.5, 2.5, 2.5, -0.3)).toBe(0);
    expect(cache.classify(2.5, 2.5, 2.5, -0.5)).toBe(1);
    // Querying near (1.5, 1.5, 1.5) hits via spatial cell even after lastHit moved away.
    expect(cache.clearWithin(1.55, 1.5, 1.5, 0.2)).toBe(true);
    expect(cache.classify(1.55, 1.5, 1.5, 0.1)).toBe(1);
    // Axis-aligned misses on dx, dy, and 3D diagonal miss on d2.
    expect(cache.clearWithin(2.5, 1.5, 1.5, 0.2)).toBe(false);
    expect(cache.clearWithin(1.5, 2.5, 1.5, 0.2)).toBe(false);
    expect(cache.clearWithin(1.65, 1.65, 1.65, 0.2)).toBe(false);
    expect(cache.classify(1.65, 1.65, 1.65, 0.2)).toBe(0);
  });

  test("wraps the wide-ball ring past capacity and resolves queries across cells and ring slots", () => {
    const cache = new SignedBallCache(1e-6);
    // Fill > 16 wide balls across distinct cells so ringNext wraps from 15 back to 1 and cellTurn toggles.
    for (let i = 0; i < 20; i++) {
      cache.record(i * 5 + 0.3, 0.3, 0.3, 0.8 + i * 0.05, true);
    }
    // Put two balls in the same spatial cell (0, 0, 0) to hit both slot 0 and slot 1.
    cache.record(0.1, 0.1, 0.1, 0.25, true);
    cache.record(0.8, 0.8, 0.8, 0.25, true);
    // Move lastHit elsewhere, then query both slots in cell (0, 0, 0).
    cache.record(10.5, 10.5, 10.5, 0.5, true);
    expect(cache.clearWithin(0.12, 0.1, 0.1, 0.1)).toBe(true);
    cache.record(10.5, 10.5, 10.5, 0.5, true);
    expect(cache.clearWithin(0.82, 0.8, 0.8, 0.1)).toBe(true);
    // Query a point in an adjacent cell certified only by the wide ring ball at (95.3, 0.3, 0.3).
    expect(cache.clearWithin(96.1, 0.3, 0.3, 0.2)).toBe(true);
    expect(cache.classify(96.1, 0.3, 0.3, 0.2)).toBe(1);
    // Lower bound returns tightest bound across cells and ring, and stops early on `enough`.
    const full = cache.lower(95.3, 0.3, 0.3);
    expect(full).toBeCloseTo(1.75 - 1e-6, 5);
    expect(cache.lower(95.3, 0.3, 0.3, 1.0)).toBeGreaterThanOrEqual(1.0);
    // Early exit from spatial cell slot 0 and slot 1 in lower().
    expect(cache.lower(0.1, 0.1, 0.1, 0.2)).toBeGreaterThanOrEqual(0.2);
    expect(cache.lower(0.8, 0.8, 0.8, 0.2)).toBeGreaterThanOrEqual(0.2);
    // Query far away where a larger ball improves best and closer smaller balls fail d2 >= need*need.
    const far = cache.lower(95.3, 10.3, 0.3);
    expect(far).toBeCloseTo(1.75 - 1e-6 - 10, 4);
  });
});
