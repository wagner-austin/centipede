/**
 * The low stones the centipede climbs: their top surfaces rasterised from triangles, sampled
 * between cells, placed in a field, found, moved with the wrapping world and taken out again. The
 * stone here is a flat square plateau, whose every height is known without running the code.
 */
import { describe, expect, test } from "vitest";
import { StoneField, rasterTop, sample, stoneShape } from "../src/stones.js";
import { terrainHeight } from "../src/terrain.js";
import { seededRandom } from "../src/world/random.js";

const NONE = -1e9;
const SIDE = 0.2, TOP = 0.15;
/** A square plateau SIDE in half-width at height TOP: two triangles. */
const plateau = new Float32Array([
  -SIDE, TOP, -SIDE, SIDE, TOP, -SIDE, SIDE, TOP, SIDE,
  -SIDE, TOP, -SIDE, SIDE, TOP, SIDE, -SIDE, TOP, SIDE,
]);
const R = SIDE * Math.SQRT2;
const shape = stoneShape(plateau, R, TOP);

describe("rasterTop and sample", () => {
  test("a plateau rasterises to its height inside and nothing outside", () => {
    // a 10 x 10 grid of 0.1 cells from -0.5: centres at -0.45 .. 0.45
    const g = rasterTop(plateau, -0.5, -0.5, 10, 0.1);
    for (let j = 0; j < 10; j++) for (let i = 0; i < 10; i++) {
      const x = -0.45 + i * 0.1, z = -0.45 + j * 0.1;
      const inside = Math.abs(x) < SIDE && Math.abs(z) < SIDE;
      expect(g[j * 10 + i]).toBeCloseTo(inside ? TOP : NONE, 6);
    }
  });

  test("a triangle seen edge-on from above covers nothing", () => {
    const wall = new Float32Array([0, 0, -0.3, 0, 0.5, 0, 0, 0, 0.3]);
    expect(rasterTop(wall, -0.5, -0.5, 10, 0.1).every(v => v === NONE)).toBe(true);
  });

  test("sample blends four corners bilinearly, takes the highest where one is empty, and is empty off the grid", () => {
    // corners 1, 2 / 3, 4 at cell centres 0.5 and 1.5 of a unit grid from 0
    const g = new Float32Array([1, 2, 3, 4]);
    expect(sample(g, 0, 0, 2, 1, 1, 1)).toBeCloseTo(2.5, 12);
    expect(sample(g, 0, 0, 2, 1, 0.75, 0.5)).toBeCloseTo(1.25, 12);
    expect(sample(new Float32Array([1, NONE, 3, 4]), 0, 0, 2, 1, 1, 1)).toBe(4);
    expect(sample(g, 0, 0, 2, 1, 0.2, 1)).toBe(NONE);
    expect(sample(g, 0, 0, 2, 1, 1, 1.6)).toBe(NONE);
  });
});

describe("a stone in the field", () => {
  const X = 5, Z = 7, BASE = terrainHeight(X, Z);

  test("is stood on at its top, and the soil elsewhere", () => {
    const field = new StoneField();
    field.add(shape, X, BASE, Z);
    expect(field.stoneTop(X, Z)).toBeCloseTo(BASE + TOP, 6);
    expect(field.surface(X, Z)).toBeCloseTo(BASE + TOP, 6);
    expect(field.stoneTop(X + 3, Z)).toBe(-Infinity);
    expect(field.surface(X + 3, Z)).toBe(terrainHeight(X + 3, Z));
  });

  test("is found under its top only, not in the empty corners of its footprint's square", () => {
    const field = new StoneField();
    const s = field.add(shape, X, BASE, Z);
    expect(field.stoneAt(X, Z)).toBe(s);
    expect(field.stoneAt(X + 0.1, Z - 0.1)).toBe(s);
    expect(field.stoneAt(X + R, Z + R)).toBeNull();
    expect(field.stoneAt(X + 1, Z)).toBeNull();
    expect(field.stoneAt(X + 40, Z)).toBeNull();
  });

  test("carries the body never lower than what a foot stands on, at generated points over and round it", () => {
    const field = new StoneField();
    field.add(shape, X, BASE, Z);
    const next = seededRandom(3);
    for (let k = 0; k < 400; k++) {
      const x = X + (next() - 0.5) * 2 * shape.half, z = Z + (next() - 0.5) * 2 * shape.half;
      expect(field.body(x, z)).toBeGreaterThanOrEqual(field.surface(x, z) - 1e-6);
    }
    expect(field.body(X + 40, Z)).toBe(terrainHeight(X + 40, Z));
  });

  test("moves with the world when it wraps, and is found at its new place only", () => {
    const field = new StoneField();
    const s = field.add(shape, X, BASE, Z);
    field.shift(-2000, 2000);
    expect(field.stoneAt(X - 2000, Z + 2000)).toBe(s);
    expect(field.stoneAt(X, Z)).toBeNull();
    expect(field.stoneTop(X - 2000, Z + 2000)).toBeCloseTo(BASE + TOP, 6);
  });

  test("is gone once removed, and cannot be removed twice", () => {
    const field = new StoneField();
    const s = field.add(shape, X, BASE, Z);
    field.remove(s);
    expect(field.stones).toStrictEqual([]);
    expect(field.stoneAt(X, Z)).toBeNull();
    expect(() => field.remove(s)).toThrow(`STONE_NOT_IN_FIELD: no stone at (${X}, ${Z}) is in this field`);
  });

  test("a stone of another field is refused, even where this field has one of its own", () => {
    const field = new StoneField(), other = new StoneField();
    const mine = field.add(shape, X, BASE, Z);
    const theirs = other.add(shape, X, BASE, Z);
    expect(() => field.remove(theirs)).toThrow(/^STONE_NOT_IN_FIELD: /);
    expect(field.stones).toStrictEqual([mine]);
    expect(field.stoneAt(X, Z)).toBe(mine);
  });
});
