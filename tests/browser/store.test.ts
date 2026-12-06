/**
 * The butterfly collection as it is kept: encoded to JSON, decoded strictly, and saved in Chromium's
 * real localStorage. Round trips and refusals are checked as properties over generated collections as
 * well as at the named edge cases.
 */
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { SPECIES, SpeciesId } from "../../src/species.js";
import {
  BrowserPoseStore, BrowserStore, POSE_STORE_KEY, STORE_KEY,
  decodeCounts, decodePose, emptyCounts, encodeCounts, encodePose, type SavedPose,
} from "../../src/store.js";
import { held } from "../../src/util.js";
import { seededRandom } from "../../src/world/random.js";

const DRAWS = 300;
const ids = SPECIES.map(sp => sp.id);

/** A collection of whole catch counts, some species often at none, drawn from a seeded generator. */
function drawCounts(next: () => number): Record<SpeciesId, number> {
  const c = emptyCounts();
  for (const id of ids) c[id] = next() < 0.3 ? 0 : Math.floor(next() * 10_000);
  return c;
}

/** What encodeCounts would write for these counts, as a plain object to edit. */
const asObject = (counts: Readonly<Record<SpeciesId, number>>): Record<string, unknown> => {
  const o: Record<string, unknown> = {};
  for (const id of ids) o[id] = counts[id];
  return o;
};

describe("encodeCounts and decodeCounts", () => {
  test("decode of encode gives back every generated collection", () => {
    const next = seededRandom(7);
    for (let k = 0; k < DRAWS; k++) {
      const c = drawCounts(next);
      expect(decodeCounts(encodeCounts(c))).toStrictEqual(c);
    }
  });

  test("encode writes every species, in the species' order", () => {
    const written = encodeCounts({ ...emptyCounts(), [SpeciesId.Monarch]: 3 });
    expect(written).toBe(`{${ids.map(id => `"${id}":${id === SpeciesId.Monarch ? 3 : 0}`).join(",")}}`);
    expect(decodeCounts(written)).toStrictEqual({ ...emptyCounts(), [SpeciesId.Monarch]: 3 });
  });

  test("an empty collection is every species at none, and every species there is has a SPECIES entry", () => {
    const empty = emptyCounts();
    expect(Object.keys(empty).sort()).toStrictEqual([...ids].sort());
    expect([...ids].sort()).toStrictEqual(Object.values(SpeciesId).sort());
    expect(Object.values(empty).every(n => n === 0)).toBe(true);
  });

  test("decode refuses what is not JSON", () => {
    expect(() => decodeCounts("{monarch: 1")).toThrow(SyntaxError);
  });

  test.each([["null"], ["[]"], ["3"], ['"monarch"'], ["true"]])("decode refuses %s, which is not an object", raw => {
    expect(() => decodeCounts(raw)).toThrow(/^STORED_COUNTS_NOT_OBJECT: /);
  });

  test.each([
    ["missing", undefined, "undefined"],
    ["fractional", 1.5, "1.5"],
    ["negative", -1, "-1"],
    ["a string", "4", '"4"'],
    ["null", null, "null"],
  ])("decode refuses a species' count that is %s", (_, value, shown) => {
    const o = asObject(emptyCounts());
    o[held(ids[2], 2, ids.length)] = value;
    expect(() => decodeCounts(JSON.stringify(o))).toThrow(`STORED_COUNT_INVALID: the stored count for "${held(ids[2], 2, ids.length)}" is ${shown}`);
  });

  test("decode refuses a species there is none of, naming each", () => {
    const o = { ...asObject(emptyCounts()), dodo: 1, griffin: 2 };
    expect(() => decodeCounts(JSON.stringify(o))).toThrow("STORED_SPECIES_UNKNOWN: the stored collection names dodo, griffin");
  });

  test("decode refuses every generated collection with one species broken, dropped or one extra named", () => {
    const next = seededRandom(11);
    for (let k = 0; k < DRAWS; k++) {
      const o = asObject(drawCounts(next));
      const id = held(ids[Math.floor(next() * ids.length)], Math.floor(next() * ids.length), ids.length);
      const how = Math.floor(next() * 4);
      if (how === 0) o[id] = -1 - Math.floor(next() * 50);
      else if (how === 1) o[id] = Math.floor(next() * 50) + 0.25;
      else if (how === 2) Reflect.deleteProperty(o, id);
      else o[`${id}-x`] = 1;
      expect(() => decodeCounts(JSON.stringify(o))).toThrow(/^STORED_(COUNT_INVALID|SPECIES_UNKNOWN): /);
    }
  });
});

describe("BrowserStore over the browser's localStorage", () => {
  beforeEach(() => { localStorage.removeItem(STORE_KEY); });
  afterEach(() => { localStorage.removeItem(STORE_KEY); });

  test("has nothing before anything is saved", () => {
    expect(new BrowserStore(localStorage).load()).toBeNull();
  });

  test("keeps what one store saved for another made later on the same storage", () => {
    const c = { ...emptyCounts(), monarch: 2, [held(ids[4], 4, ids.length)]: 9 };
    new BrowserStore(localStorage).save(c);
    expect(localStorage.getItem(STORE_KEY)).toBe(encodeCounts(c));
    expect(new BrowserStore(localStorage).load()).toStrictEqual(c);
  });

  test("refuses by name a stored collection that is not what it writes", () => {
    localStorage.setItem(STORE_KEY, JSON.stringify({ monarch: 1 }));
    expect(() => new BrowserStore(localStorage).load()).toThrow(/^STORED_COUNT_INVALID: /);
  });
});

describe("encodePose, decodePose, and BrowserPoseStore", () => {
  beforeEach(() => { localStorage.removeItem(POSE_STORE_KEY); });
  afterEach(() => { localStorage.removeItem(POSE_STORE_KEY); });

  const sample: SavedPose = { x: 12.5, z: -34.25, heading: 1.2, az: 2.8, el: 0.28, dist: 24 };

  test("round-trips saved poses and persists them through BrowserPoseStore", () => {
    expect(new BrowserPoseStore(localStorage).load()).toBeNull();
    expect(decodePose(encodePose(sample))).toStrictEqual(sample);
    new BrowserPoseStore(localStorage).save(sample);
    expect(localStorage.getItem(POSE_STORE_KEY)).toBe(encodePose(sample));
    expect(new BrowserPoseStore(localStorage).load()).toStrictEqual(sample);
    new BrowserPoseStore(localStorage).clear();
    expect(new BrowserPoseStore(localStorage).load()).toBeNull();
  });

  test("refuses invalid JSON, non-objects, bad fields, non-positive dist, and unknown keys", () => {
    expect(() => decodePose("{x: 1")).toThrow(SyntaxError);
    for (const bad of ["null", "[]", "3", '"x"', "true"]) {
      expect(() => decodePose(bad)).toThrow(/^STORED_POSE_NOT_OBJECT: /);
    }
    expect(() => decodePose(JSON.stringify({ ...sample, dist: 0 }))).toThrow(/^STORED_POSE_INVALID: /);
    expect(() => decodePose(JSON.stringify({ ...sample, x: "bad" }))).toThrow(/^STORED_POSE_INVALID: /);
    expect(() => decodePose(JSON.stringify({ x: 1, z: 2 }))).toThrow(/^STORED_POSE_INVALID: /);
    expect(() => decodePose(JSON.stringify({ ...sample, extra: 1 }))).toThrow(/^STORED_POSE_UNKNOWN: /);
  });
});
