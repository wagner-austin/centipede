/**
 * clearCurlFrom, the search for a chain's targets' curl (docs/plans/body-antennae.md, "The curl"),
 * held to answers worked by hand over whether-it-clears patterns written out step by step: what it
 * answers, and every step it asks about, in order. Clearance need not grow with the curl, so some
 * patterns clear, stop clearing and clear again; the search answers the turn it meets, which need
 * not be the least that clears or the nearest, and a miss, which need not mean that none clears.
 */
import { describe, expect, test } from "vitest";
import { clearCurlFrom } from "../src/feelers.js";
import { seededRandom } from "../src/world/random.js";

/** A pattern from runs of [first step, last step] that clear, and the steps asked of it, in order. */
function pattern(clear: readonly (readonly [number, number])[]): { readonly at: (m: number) => boolean; readonly asked: number[] } {
  const asked: number[] = [];
  return { asked, at: (m: number): boolean => { asked.push(m); return clear.some(([lo, hi]) => m >= lo && m <= hi); } };
}

describe("from a step that clears", () => {
  test("goes down by 1, 2, 4 ... from it until one does not, then halves between", () => {
    // clear from 37 up: from 50 it asks 50, 49, 47, 43, 35 (not), then 39, 37, 36 (not), and takes 37
    const p = pattern([[37, 100]]);
    expect(clearCurlFrom(50, 1, 100, p.at)).toBe(37);
    expect(p.asked).toStrictEqual([50, 49, 47, 43, 35, 39, 37, 36]);
  });

  test("asks only the step below where nothing has moved", () => {
    const p = pattern([[20, 100]]);
    expect(clearCurlFrom(20, 1, 100, p.at)).toBe(20);
    expect(p.asked).toStrictEqual([20, 19]);
  });

  test("takes the least step without asking below it", () => {
    // clear everywhere: from 6 it asks 6, 5, 3, and the next try, -1, is below 1, so it halves
    // between 0 and 3, asking 1 and taking it
    const p = pattern([[1, 100]]);
    expect(clearCurlFrom(6, 1, 100, p.at)).toBe(1);
    expect(p.asked).toStrictEqual([6, 5, 3, 1]);
  });

  test("asks the least step itself when going down lands on it exactly, and takes it if it clears", () => {
    // clear at 1, 5, 7 and 8 only: from 8 it asks 8, 7, 5, and the next try, 5 - 4, is the least, 1,
    // which it asks and takes; the next, 1 - 8, is below the least, so nothing is left to halve
    const p = pattern([[1, 1], [5, 5], [7, 8]]);
    expect(clearCurlFrom(8, 1, 16, p.at)).toBe(1);
    expect(p.asked).toStrictEqual([8, 7, 5, 1]);
  });

  test("stops at the first turn it meets going down, though a smaller step clears too", () => {
    // clear 3 to 9 and from 30: from 40 it finds the turn at 30, never the stretch from 3
    const p = pattern([[3, 9], [30, 100]]);
    expect(clearCurlFrom(40, 1, 100, p.at)).toBe(30);
    expect(p.asked).toStrictEqual([40, 39, 37, 33, 25, 29, 31, 30]);
  });
});

describe("from a step that does not clear", () => {
  test("goes up by 1, 2, 4 ... from it until one does, then halves between", () => {
    // clear from 61: from 5 it asks 5, 6, 8, 12, 20, 36, 68, then 52, 60, 64, 62, 61
    const p = pattern([[61, 100]]);
    expect(clearCurlFrom(5, 1, 100, p.at)).toBe(61);
    expect(p.asked).toStrictEqual([5, 6, 8, 12, 20, 36, 68, 52, 60, 64, 62, 61]);
  });

  test("asks the most curl last, as far as the doubling would pass it", () => {
    // clear only at 100: from 40, 41, 43, 47, 55, 71 and then 100, not 103
    const p = pattern([[100, 100]]);
    expect(clearCurlFrom(40, 1, 100, p.at)).toBe(100);
    expect(p.asked).toStrictEqual([40, 41, 43, 47, 55, 71, 100, 85, 92, 96, 98, 99]);
  });

  test("misses where no step it asks up to the most clears, the most asked once", () => {
    const p = pattern([]);
    expect(clearCurlFrom(40, 1, 100, p.at)).toBe(null);
    expect(p.asked).toStrictEqual([40, 41, 43, 47, 55, 71, 100]);
  });

  test("misses from the most itself, asked alone", () => {
    const p = pattern([[3, 9]]);
    expect(clearCurlFrom(100, 1, 100, p.at)).toBe(null);
    expect(p.asked).toStrictEqual([100]);
  });

  test("misses a step that clears between two it asks, so a miss does not show that none clears", () => {
    // Codex's counterexample on board task efb1203f: clear only at 3 of 16, from 1 it asks 1, 2, 4, 8, 16
    const p = pattern([[3, 3]]);
    expect(clearCurlFrom(1, 1, 16, p.at)).toBe(null);
    expect(p.asked).toStrictEqual([1, 2, 4, 8, 16]);
  });

  test("passes a stretch that clears between two it asks, taking the turn after, not the nearest", () => {
    // Codex's second: clear at 3 and from 8 of 16, from 1 it asks 1, 2, 4, 8, then 6, 7, and takes 8
    const p = pattern([[3, 3], [8, 16]]);
    expect(clearCurlFrom(1, 1, 16, p.at)).toBe(8);
    expect(p.asked).toStrictEqual([1, 2, 4, 8, 6, 7]);
  });
});

test("over generated patterns, answers a step that clears whose step below does not or is below the least, or misses where none asked clears", () => {
  const rng = seededRandom(5);
  for (let n = 0; n < 2000; n++) {
    const least = Math.floor(rng() * 3), steps = least + 1 + Math.floor(rng() * 300), from = least + Math.floor(rng() * (steps - least + 1));
    const runs = Array.from({ length: Math.floor(rng() * 4) }, (): readonly [number, number] => {
      const lo = least + Math.floor(rng() * (steps - least + 1));
      return [lo, lo + Math.floor(rng() * 40)];
    });
    const p = pattern(runs), m = clearCurlFrom(from, least, steps, p.at);
    // every step asked lies within least to steps, and none twice
    expect(p.asked.every(s => s >= least && s <= steps)).toBe(true);
    expect(new Set(p.asked).size).toBe(p.asked.length);
    if (m === null) {
      expect(p.asked.some(s => p.at(s))).toBe(false);
      expect(p.asked).toContain(steps);
    } else {
      expect(p.at(m)).toBe(true);
      expect(m === least || !p.at(m - 1)).toBe(true);
    }
  }
});
