/**
 * Height-parts disc reader (src/height-parts.ts PartReader): reads the base and every part within a
 * plan disc, returns the highest reading at the centre, exposes every reading by index, and reuses
 * its reading scratch across calls of different sizes.
 */
import { describe, expect, test } from "vitest";
import type { FieldSlope } from "../src/grid.js";
import { PartReader, type HeightParts } from "../src/height-parts.js";

interface Part {
  readonly id: string;
  readonly y: number;
  readonly sx: number;
  readonly sz: number;
  readonly rise: number;
  readonly fall: number;
}

describe("PartReader", () => {
  test("reads base and nearby parts, returns the highest reading, and reuses scratch across reads", () => {
    const a: Part = { id: "a", y: 2.5, sx: 0.2, sz: -0.1, rise: 0.4, fall: 0.6 };
    const b: Part = { id: "b", y: 2.5, sx: -0.3, sz: 0.5, rise: 0.8, fall: 0.9 };
    const c: Part = { id: "c", y: 4.0, sx: 0.1, sz: 0.2, rise: 1.1, fall: 1.2 };
    let active: Part[] = [a, b];

    const parts: HeightParts<Part> = {
      within(_x, _z, _r, out) {
        out.length = 0;
        out.push(...active);
        return out;
      },
      partAt(p, x, z, out: FieldSlope) {
        if (p === null) { out.y = 1 + 0.01 * x; out.sx = 0.01; out.sz = 0.02 * z; return out; }
        out.y = p.y; out.sx = p.sx; out.sz = p.sz;
        return out;
      },
      riseWithin(p, _x, _z, r) { return (p ? p.rise : 0.125) + r; },
      fallWithin(p, _x, _z, r) { return (p ? p.fall : 0.25) + r; },
    };

    const reader = new PartReader(parts);
    expect(reader.parts).toBe(parts);

    // first read: base + a + b; a and b tie at y = 2.5, strict > keeps the first (a)
    const top1 = reader.read(10, 2, 0.5);
    expect(reader.count).toBe(3);
    expect(top1.part).toBe(a);
    expect(top1).toStrictEqual({ part: a, y: 2.5, sx: 0.2, sz: -0.1, rise: 0.9, fall: 1.1 });
    const r0 = reader.reading(0), r1 = reader.reading(1);
    expect(r0).toStrictEqual({ part: null, y: 1.1, sx: 0.01, sz: 0.04, rise: 0.625, fall: 0.75 });
    expect(reader.reading(2)).toStrictEqual({ part: b, y: 2.5, sx: -0.3, sz: 0.5, rise: 1.3, fall: 1.4 });

    // second read with a higher part c and fewer total parts reuses existing reading slots
    active = [c];
    const top2 = reader.read(0, 0, 1);
    expect(reader.count).toBe(2);
    expect(reader.reading(0)).toBe(r0);
    expect(reader.reading(1)).toBe(r1);
    expect(top2.part).toBe(c);
    expect(top2).toStrictEqual({ part: c, y: 4.0, sx: 0.1, sz: 0.2, rise: 2.1, fall: 2.2 });

    // third read with no parts: base wins
    active = [];
    const top3 = reader.read(0, 0, 0.25);
    expect(reader.count).toBe(1);
    expect(top3.part).toBeNull();
    expect(top3.y).toBe(1);
  });
});
