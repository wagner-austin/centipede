/**
 * The seeded generator: the same sequence for the same seed, another
 * for another, in ``[0, 1)`` and spread across it.
 */

import {
  describe,
  expect,
  it,
} from "vitest";

import { gaussian, rngFor, seededRandom } from "../../src/world/random.js";

describe("seededRandom", () => {
  it("repeats its sequence for the same seed", () => {
    const a = seededRandom(7);
    const b = seededRandom(7);
    const first = [a(), a(), a()];
    expect([b(), b(), b()]).toStrictEqual(first);
  });

  it("gives a different sequence for a different seed", () => {
    expect(seededRandom(7)()).not.toBe(seededRandom(8)());
  });

  it("stays in [0, 1) and spreads across it", () => {
    const next = seededRandom(0x51_1e);
    const values = Array.from({ length: 10_000 }, next);
    expect(Math.min(...values)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...values)).toBeLessThan(1);
    const mean = values.reduce((sum, v) => sum + v, 0) / values.length;
    expect(mean).toBeCloseTo(0.5, 1);
  });

  it("is the sequence it always was, so every lawn laid before this stays the same lawn", () => {
    const next = seededRandom(1);
    expect([next(), next()].map((v) => Math.round(v * 1e6))).toStrictEqual([
      Math.round(0.6270739405881613 * 1e6),
      Math.round(0.002735721180215478 * 1e6),
    ]);
  });
});

describe("rngFor", () => {
  it("draws its three methods from ONE stream, so a prop is one seed's worth of choices", () => {
    const rng = rngFor(42);
    const plain = seededRandom(42);

    // The first call, whichever method makes it, is the stream's first
    // number: the methods are three readings of one sequence rather
    // than three sequences.
    expect(rng.nextNumber()).toBe(plain());
    expect(rng.nextNumberRange(0, 1)).toBe(plain());
  });

  it("repeats itself for the same seed and differs for another", () => {
    const three = (seed: number): readonly number[] => {
      const rng = rngFor(seed);
      return [rng.nextNumber(), rng.nextNumberRange(-5, 5), rng.nextInteger(1, 100)];
    };

    expect(three(9)).toStrictEqual(three(9));
    expect(three(9)).not.toStrictEqual(three(10));
  });

  it("holds a range to its ends, and reaches both", () => {
    const rng = rngFor(0xbeef);
    let lowest = Infinity;
    let highest = -Infinity;
    for (let n = 0; n < 5000; n += 1) {
      const value = rng.nextNumberRange(-3, 7);
      lowest = Math.min(lowest, value);
      highest = Math.max(highest, value);
    }

    expect(lowest).toBeGreaterThanOrEqual(-3);
    expect(highest).toBeLessThanOrEqual(7);
    // Near enough its ends that the range is really being used rather
    // than a narrow band inside it.
    expect(lowest).toBeLessThan(-2.9);
    expect(highest).toBeGreaterThan(6.9);
  });

  it("includes BOTH ends of an integer range, as the Luau's does", () => {
    const rng = rngFor(0x1234);
    const seen = new Set<number>();
    for (let n = 0; n < 5000; n += 1) {
      seen.add(rng.nextInteger(1, 4));
    }

    // Every value, and nothing outside: an off-by-one here would make a
    // rock that can never be its largest, or one a size too big.
    expect([...seen].sort((a, b) => a - b)).toStrictEqual([1, 2, 3, 4]);
  });

  it("gives back the one value of a range with no width", () => {
    const rng = rngFor(5);

    expect(rng.nextInteger(3, 3)).toBe(3);
    expect(rng.nextNumberRange(2, 2)).toBe(2);
  });
});

describe("gaussian", () => {
  it("centres on its mean and spreads by its deviation", () => {
    const rng = rngFor(0xfeed);
    const samples = Array.from({ length: 20_000 }, () => gaussian(rng, 20, 4));
    const mean = samples.reduce((sum, v) => sum + v, 0) / samples.length;
    const spread = Math.sqrt(samples.reduce((sum, v) => sum + (v - mean) ** 2, 0) / samples.length);

    expect(mean).toBeCloseTo(20, 0);
    expect(spread).toBeGreaterThan(3.6);
    expect(spread).toBeLessThan(4.4);
  });

  it("clusters near the mean rather than spreading evenly, which is what makes a tall tree an event", () => {
    const rng = rngFor(7);
    const samples = Array.from({ length: 20_000 }, () => gaussian(rng, 0, 1));
    const withinOne = samples.filter((v) => Math.abs(v) <= 1).length / samples.length;

    // About 68% of a normal distribution lies within one deviation; a
    // uniform would put 50% of its range there and fail this.
    expect(withinOne).toBeGreaterThan(0.6);
    expect(withinOne).toBeLessThan(0.76);
  });

  it("survives a draw of zero, which would otherwise be a tree at infinity", () => {
    // The clamp is a correctness guarantee, not a softening: log(0) is
    // -Infinity and this generator's range includes 0.
    let first = true;
    const zeroThenHalf = {
      nextNumber: (): number => {
        if (first) {
          first = false;
          return 0;
        }
        return 0.5;
      },
      nextNumberRange: (min: number, max: number): number => (min + max) / 2,
      nextInteger: (min: number): number => min,
    };

    const sample = gaussian(zeroThenHalf, 20, 4);

    expect(Number.isFinite(sample)).toBe(true);
  });
});
