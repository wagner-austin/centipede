/**
 * The typed table of integer lists (src/int-table.ts) against the Map it is built from: every key finds
 * its own list, in order, every other key finds none, over generated tables, with the slots a power of
 * two at least twice the keys, and the keys it refuses.
 */
import { describe, expect, test } from "vitest";
import { TABLE_KEY_MAX, intTable, tableSlot, type IntTable } from "../src/int-table.js";
import { held } from "../src/util.js";
import { seededRandom } from "../src/world/random.js";

/** The list a key's slot holds, or null where the key is not found. */
function listOf(t: IntTable, key: number): number[] | null {
  const s = tableSlot(t, key);
  return s === -1 ? null : [...t.items.subarray(held(t.start[s], s, t.start.length), held(t.end[s], s, t.end.length))];
}

describe("an integer table", () => {
  test("finds each key's list, in order, and no list for any other key, over generated tables", () => {
    const rng = seededRandom(5);
    for (let c = 0; c < 200; c++) {
      const lists = new Map<number, number[]>(), n = Math.floor(rng() * 300);
      // keys from a narrow range, so they crowd their slots, and some from the whole range
      while (lists.size < n) {
        const key = rng() < 0.8 ? Math.floor(rng() * 4 * n) : Math.floor(rng() * TABLE_KEY_MAX);
        lists.set(key, Array.from({ length: Math.floor(rng() * 5) }, () => Math.floor(rng() * 2 ** 32)));
      }
      const t = intTable(lists);
      // the slots: a power of two, at least twice the keys (one, for none)
      expect(t.keys.length).toBe(Math.max(1, 2 ** Math.ceil(Math.log2(2 * n))));
      expect(t.mask).toBe(t.keys.length - 1);
      for (const [key, list] of lists) expect(listOf(t, key)).toStrictEqual(list);
      for (let q = 0; q < 200; q++) {
        const key = Math.floor(rng() * 4 * n + 1), want = lists.get(key);
        expect(listOf(t, key)).toStrictEqual(want === undefined ? null : want);
      }
    }
  });

  test("finds keys 0 and TABLE_KEY_MAX, and no list for a negative key, whose probe would meet an empty slot", () => {
    expect(TABLE_KEY_MAX).toBe(2147483647);
    const t = intTable(new Map([[0, [7]], [TABLE_KEY_MAX, [8, 9]]]));
    expect([listOf(t, 0), listOf(t, TABLE_KEY_MAX)]).toStrictEqual([[7], [8, 9]]);
    expect([tableSlot(t, -1), tableSlot(t, -5), tableSlot(intTable(new Map()), -1), tableSlot(intTable(new Map()), 0)]).toStrictEqual([-1, -1, -1, -1]);
  });

  test("holds the least power of two of slots at least twice its keys: 1, 2, 4, 8 and 16 for 0, 1, 2, 3 and 5 keys", () => {
    for (const [n, slots] of [[0, 1], [1, 2], [2, 4], [3, 8], [5, 16]] as const) {
      const t = intTable(new Map(Array.from({ length: n }, (_, k) => [k, [k]] as const)));
      expect([t.keys.length, t.start.length, t.end.length, t.mask]).toStrictEqual([slots, slots, slots, slots - 1]);
    }
  });

  test("refuses a key that is not an integer in [0, TABLE_KEY_MAX]", () => {
    for (const key of [-1, TABLE_KEY_MAX + 1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => intTable(new Map([[3, [1]], [key, [2]]]))).toThrow(new RangeError(`TABLE_KEY_RANGE: key ${key} is not an integer in [0, ${TABLE_KEY_MAX}]`));
    }
  });
});
