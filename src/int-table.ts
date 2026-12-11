/**
 * A table from integer keys to lists of integers, held in typed arrays: open addressing on the world's
 * one hash (world/hash.ts's avalanche32), probing linearly, each key's list a run of one shared array.
 * A Map of arrays answers the same, but a look-up there walks a chain of heap objects, and a tree's
 * bark search makes some 27 look-ups for every point a leg is posed through, hundreds of times a frame.
 * The slots are at least twice the keys, so an absent key's probe meets an empty slot within a few.
 */
import { held } from "./held.js";
import { avalanche32 } from "./world/hash.js";

const LITTLE_ENDIAN = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1;

/** The largest key a table holds: keys are int32s, an empty slot -1. */
export const TABLE_KEY_MAX = 2 ** 31 - 1;

/** The table: a power of two of slots, each a key (-1 empty) and its run [start, end) of items. */
export interface IntTable {
  readonly mask: number;
  readonly keys: Int32Array;
  readonly start: Uint32Array;
  readonly end: Uint32Array;
  readonly items: Uint32Array;
}

/**
 * Build a table holding each key's list, in the order the lists give their items.
 *
 * Args:
 *   lists (ReadonlyMap<number, readonly number[]>): each key, an integer in [0, TABLE_KEY_MAX], and its
 *     items, integers in [0, 2^32).
 *
 * Returns:
 *   IntTable: the table.
 *
 * Raises:
 *   RangeError: TABLE_KEY_RANGE for a key that is not an integer in [0, TABLE_KEY_MAX].
 */
export function intTable(lists: ReadonlyMap<number, readonly number[]>): IntTable {
  let size = 1;
  while (size < 2 * lists.size) size *= 2;
  const mask = size - 1, keys = new Int32Array(size).fill(-1), start = new Uint32Array(size), end = new Uint32Array(size);
  let total = 0;
  for (const list of lists.values()) total += list.length;
  const items = new Uint32Array(total);
  const kView = new DataView(keys.buffer);
  let next = 0;
  for (const [key, list] of lists) {
    if (!Number.isInteger(key) || key < 0 || key > TABLE_KEY_MAX) throw new RangeError(`TABLE_KEY_RANGE: key ${key} is not an integer in [0, ${TABLE_KEY_MAX}]`);
    let s = avalanche32(key) & mask;
    while (kView.getInt32(s << 2, LITTLE_ENDIAN) !== -1) s = (s + 1) & mask;
    keys[s] = key;
    start[s] = next;
    items.set(list, next);
    next += list.length;
    end[s] = next;
  }
  return { mask, keys, start, end, items };
}

/**
 * The slot holding a key, whose run of the table's items is its list; -1 where the table has no such key
 * (a negative key among them, which would otherwise read an empty slot as its own).
 *
 * Args:
 *   table (IntTable): the table.
 *   key (number): the key.
 *
 * Returns:
 *   number: the slot, or -1.
 */
export function tableSlot(table: IntTable, key: number): number {
  const keys = table.keys, mask = table.mask;
  if (key < 0) return -1;
  for (let s = avalanche32(key) & mask; ; s = (s + 1) & mask) {
    const at = held(keys[s], s, keys.length);
    if (at === key) return s;
    if (at === -1) return -1;
  }
}
