/**
 * firstAtLeast (src/util.ts) against the plain scan its docstring describes: the first of a list's first n
 * entries that is the value sought or more, or n when none is. Lists of small whole numbers make every kind
 * of tie: runs of equal entries, a value equal to the first or the last, and values between, below and
 * past them all.
 */
import { describe, expect, test } from "vitest";
import { firstAtLeast } from "../src/util.js";
import { seededRandom } from "../src/world/random.js";

/** The scan: the first k under n with list[k] >= s, else n. */
function scan(list: readonly number[], n: number, s: number): number {
  const k = list.slice(0, n).findIndex(v => v >= s);
  return k === -1 ? n : k;
}

describe("firstAtLeast", () => {
  test("is the plain scan's answer over generated lists full of ties, at every value they hold and between", () => {
    const rng = seededRandom(17);
    for (let c = 0; c < 400; c++) {
      // up to 40 entries, each 0 to 2 more than the last, so equal runs are common
      const list: number[] = [];
      let v = Math.floor(rng() * 5);
      for (let k = Math.floor(rng() * 41); k > 0; k--, v += Math.floor(rng() * 3)) list.push(v);
      const n = Math.floor(rng() * (list.length + 1));
      // v is now past the last entry, so the values run from under the first to past the last
      for (let s = -1; s <= v + 1; s += 0.5) expect(firstAtLeast(list, n, s)).toBe(scan(list, n, s));
    }
  });

  test("puts a value ahead of the entries equal to it, and past entries under it", () => {
    const list = Float64Array.of(1, 2, 2, 2, 5);
    expect([0, 1, 2, 3, 5, 6].map(s => firstAtLeast(list, 5, s))).toStrictEqual([0, 0, 1, 4, 4, 5]);
    // only the first n are searched: past the first three, a 2 is not found and a 5 lies past the end
    expect([2, 5].map(s => firstAtLeast(list, 3, s))).toStrictEqual([1, 3]);
    expect(firstAtLeast(list, 0, 3)).toBe(0);
  });

  test("refuses a search that reads past the list's end", () => {
    expect(() => firstAtLeast([1, 2], 4, 9)).toThrow("INDEX_OUT_OF_RANGE: index 2 of a list of 2");
  });
});
