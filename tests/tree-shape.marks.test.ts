/**
 * The marked cells nearest down each column (src/tree-shape.ts columnMarks) and the exact distance to
 * the nearest marked cell's square (nearestSquare), against a brute force over every marked cell that
 * measures to the square's point nearest, the point clamped into it, over random masks sparse and
 * dense; its ties and the columns it reads, worked by hand; and the distance field's 1-Lipschitz bound.
 */
import { describe, expect, test } from "vitest";
import { columnMarks, isMarked, nearestSquare, newSquareHit, type ColumnMarks } from "../src/tree-shape.js";
import { held } from "../src/util.js";
import { seededRandom } from "../src/world/random.js";

type Uniform = () => number;

/** An n x n mask: a few cells marked, or a random share of them up to 0.4. */
function randomMask(rng: Uniform, n: number): Uint8Array {
  const mask = new Uint8Array(n * n);
  if (rng() < 0.5) { const few = 1 + Math.floor(rng() * 6); for (let s = 0; s < few; s++) mask[Math.floor(rng() * n * n)] = 1; }
  else { const density = rng() * 0.4; for (let k = 0; k < n * n; k++) mask[k] = rng() < density ? 1 : 0; }
  return mask;
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(Math.max(v, lo), hi);

/** The nearest marked square to (x, z) by trying every marked cell, its point nearest the clamp of (x, z) into it. */
function brute(mask: Uint8Array, n: number, x: number, z: number): { d: number; x: number; z: number; ties: number } {
  let best = { d: Infinity, x: 0, z: 0, ties: 0 };
  for (const [k, m] of mask.entries()) {
    if (m !== 1) continue;
    const i = k % n, j = Math.floor(k / n), px = clamp(x, i, i + 1), pz = clamp(z, j, j + 1), d = Math.hypot(x - px, z - pz);
    if (Math.abs(d - best.d) < 1e-12) best.ties++;
    else if (d < best.d) best = { d, x: px, z: pz, ties: 0 };
  }
  return best;
}

describe("columnMarks", () => {
  test("gives each cell the last marked row at or before its own and the first at or after, down its column, and a cell its own row exactly when it is marked", () => {
    const rng = seededRandom(31);
    for (let c = 0; c < 200; c++) {
      const n = 1 + Math.floor(rng() * 30), mask = randomMask(rng, n), marks = columnMarks(mask, n), { before, after } = marks;
      for (let k = 0; k < n * n; k++) {
        const i = k % n, j = Math.floor(k / n), rows = [...Array(n).keys()].filter(r => mask[r * n + i] === 1);
        expect(held(before[k], k, before.length)).toBe(Math.max(-1, ...rows.filter(r => r <= j)));
        expect(held(after[k], k, after.length)).toBe(rows.find(r => r >= j) === undefined ? -1 : rows.find(r => r >= j));
        expect(isMarked(marks, n, k)).toBe(mask[k] === 1);
      }
    }
  });
});

describe("nearestSquare", () => {
  test("is the distance to the nearest marked square and its point nearest, as a brute force finds them", () => {
    const rng = seededRandom(32), hit = newSquareHit();
    let checked = 0;
    for (let c = 0; c < 300; c++) {
      const n = 1 + Math.floor(rng() * 40), mask = randomMask(rng, n), marks = columnMarks(mask, n);
      for (let q = 0; q < 20; q++) {
        const x = rng() * n, z = rng() * n, want = brute(mask, n, x, z);
        nearestSquare(marks, n, x, z, hit);
        expect(hit.d).toBeCloseTo(want.d, 12);
        if (want.ties > 0 || want.d === Infinity) continue;
        expect(hit.x).toBeCloseTo(want.x, 12);
        expect(hit.z).toBeCloseTo(want.z, 12);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(5000);
  });

  test("reads the point's column and then each side's columns until one lies as far off in x as the nearest found so far", () => {
    const rng = seededRandom(33), hit = newSquareHit();
    for (let c = 0; c < 300; c++) {
      const n = 1 + Math.floor(rng() * 40), mask = randomMask(rng, n), marks = columnMarks(mask, n);
      const x = rng() * n, z = rng() * n, i0 = Math.floor(x), j = Math.floor(z);
      // the rule followed plainly: the nearest in a column by trying its every marked row
      const inColumn = (i: number): number => Math.min(...[...Array(n).keys()].filter(r => mask[r * n + i] === 1)
        .map(r => Math.hypot(x - clamp(x, i, i + 1), z - clamp(z, r, r + 1))));
      let best = inColumn(i0), read = 1;
      for (const side of [-1, 1]) {
        for (let i = i0 + side; i >= 0 && i < n; i += side) {
          if (Math.max(0, i - x, x - i - 1) >= best) break;
          best = Math.min(best, inColumn(i));
          read++;
        }
      }
      expect(nearestSquare(marks, n, x, z, hit).columns).toBe(read);
      expect(j).toBeLessThan(n);
    }
  });

  test("of squares as near keeps the row before the point's, and stops at a column exactly as far off as the nearest", () => {
    const hit = newSquareHit();
    // column 2 of 5 marked at rows 0 and 4; (2.5, 2.5) is 1.5 from each: the row before, 0, is kept
    const two = new Uint8Array(25);
    two[2] = 1; two[4 * 5 + 2] = 1;
    nearestSquare(columnMarks(two, 5), 5, 2.5, 2.5, hit);
    expect([hit.d, hit.x, hit.z]).toStrictEqual([1.5, 2.5, 1]);
    // 7 x 7 marked at column 3, row 4 alone; (3.5, 3.5) is 0.5 below it, and columns 2 and 4 lie 0.5
    // off in x: no nearer square can be in them, so only the point's own column is read
    const one = new Uint8Array(49);
    one[4 * 7 + 3] = 1;
    nearestSquare(columnMarks(one, 7), 7, 3.5, 3.5, hit);
    expect([hit.d, hit.x, hit.z, hit.columns]).toStrictEqual([0.5, 3.5, 4, 1]);
  });

  test("is 0 on a marked square, at the point itself, and Infinity over a mask with none, every column read", () => {
    const hit = newSquareHit(), mask = new Uint8Array(16);
    mask[5] = 1;
    nearestSquare(columnMarks(mask, 4), 4, 1.25, 1.75, hit);
    expect([hit.d, hit.x, hit.z]).toStrictEqual([0, 1.25, 1.75]);
    nearestSquare(columnMarks(new Uint8Array(16), 4), 4, 1.25, 1.75, hit);
    expect([hit.d, hit.columns]).toStrictEqual([Infinity, 4]);
  });

  test("changes no faster than the point moves, across cell edges", () => {
    // pairs of points up to a tenth of a cell apart, each pair straddling a cell edge in x or z, where a
    // field read from one site a cell would jump
    const rng = seededRandom(34), a = newSquareHit(), b = newSquareHit();
    let crossed = 0;
    for (let c = 0; c < 200; c++) {
      const n = 2 + Math.floor(rng() * 38), marks: ColumnMarks = columnMarks(randomMask(rng, n), n);
      for (let q = 0; q < 30; q++) {
        const e = 1 + Math.floor(rng() * (n - 1)), t = rng() * 0.1, along = rng() * n, angle = rng() * 2 * Math.PI;
        const dx = (Math.cos(angle) * t) / 2, dz = (Math.sin(angle) * t) / 2, onX = rng() < 0.5;
        const [x, z] = onX ? [e, Math.min(along, n - 1e-9)] : [Math.min(along, n - 1e-9), e];
        const x1 = clamp(x - dx, 0, n - 1e-9), z1 = clamp(z - dz, 0, n - 1e-9), x2 = clamp(x + dx, 0, n - 1e-9), z2 = clamp(z + dz, 0, n - 1e-9);
        nearestSquare(marks, n, x1, z1, a);
        nearestSquare(marks, n, x2, z2, b);
        if (a.d === Infinity) continue;
        expect(Math.abs(a.d - b.d)).toBeLessThanOrEqual(Math.hypot(x2 - x1, z2 - z1) + 1e-12);
        if (Math.floor(x1) !== Math.floor(x2) || Math.floor(z1) !== Math.floor(z2)) crossed++;
      }
    }
    expect(crossed).toBeGreaterThan(1000);
  });
});
