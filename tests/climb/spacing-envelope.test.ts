/**
 * spacing-envelope.ts: the frozen rows are the bytes measured at centipede 917fdeb (their sha256 and
 * the script's, as board task 389b1076's post 7a5f354c records them), a run picks its row by the rule
 * of obligation (b), with the row values below copied from the frozen file, and a path's tightest
 * turn is read off circles, lines and a helix whose sideways way turns at a known rate.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { FLOOR_ROWS, ROUNDING, SLACK, decodeRows, envelopeFor, tightestTurn, type FramePoint } from "./spacing-envelope.js";

const sha = (file: string): string => createHash("sha256").update(readFileSync(new URL(file, import.meta.url))).digest("hex");

describe("the frozen rows", () => {
  test("are the bytes measured at 917fdeb, beside the script that measured them", () => {
    // sha256 of each file as written by the run at 917fdeb (test claim on board task 389b1076)
    expect(sha("./floor-spacing-917fdeb-wide.jsonl")).toBe("7bbf85a08fa103f03cd1e67a09efc9dc9c63c0f9142bdf8cb7703c4c61bf90ab");
    expect(sha("./floor-spacing-917fdeb-wide.calibrate.ts.txt")).toBe("ecd659d847534b2cec24547fe9ac2507c7947b20b04a7cf6e7356114d8fb9d1c");
  });

  test("are five speeds by seven radii by four frame rates, 140 rows, the envelope line apart", () => {
    expect(FLOOR_ROWS).toHaveLength(140);
    expect([...new Set(FLOOR_ROWS.map(r => r.v))]).toEqual([0.8, 2.3, 3.105, 4.5, 5.2]);
    expect([...new Set(FLOOR_ROWS.map(r => r.R))]).toEqual([Infinity, 5, 2, 1, 0.75, 0.6, 0.5]);
    expect([...new Set(FLOOR_ROWS.map(r => r.hz))]).toEqual([144, 60, 30, 20]);
  });

  test.each([
    ["a line that is not an object", "[1]\n{}", /^FLOOR_ROW_SHAPE: line 1 is not an object$/],
    ["a row with no hz", '{"v":1,"R":null,"min":1,"max":1}\n{}', /^FLOOR_ROW_FIELD: line 1's hz is not a finite number$/],
    ["a row whose radius is a word", '{"v":1,"R":"far","hz":60,"min":1,"max":1}\n{}', /^FLOOR_ROW_FIELD: line 1's R is not a finite number$/],
  ])("refuse %s by name", (_, text, want) => {
    expect(() => decodeRows(text)).toThrow(want);
  });

  test("read a straight row's null radius as Infinity", () => {
    expect(decodeRows('{"v":1,"R":null,"hz":60,"min":0.5,"max":2}\n{}')).toEqual([{ v: 1, R: Infinity, hz: 60, min: 0.5, max: 2 }]);
  });
});

describe("a run's row", () => {
  test.each([
    ["the driven walk, 1.35, straight: the 2.3 straight row", 1.35, Infinity, 2.3, Infinity, 1.0000000000000115, 1.0011540584073915],
    ["2.3 exactly, turning no tighter than 3: the 2.3 row of radius 2", 2.3, 3, 2.3, 2, 0.9882788144006532, 1.0102282642637368],
    ["2.31, turning 0.75: the 3.105 row of radius 0.75", 2.31, 0.75, 3.105, 0.75, 0.9359641569237357, 1.0528220827137458],
    ["the fastest, 5.2, at 0.75: the 5.2 row of radius 0.75", 5.2, 0.75, 5.2, 0.75, 0.9336020801737982, 1.0545151720346453],
    ["a crawl, 0.3, turning 9: the 0.8 row of radius 5", 0.3, 9, 0.8, 5, 0.9998743468407739, 0.9998817706539217],
    // copied from floor-spacing-917fdeb-wide.jsonl's four 4.5 rows of radius 0.6, least of the least and most of the most
    ["4.5 half a ROUNDING of itself over, turning 0.6: the 4.5 row of radius 0.6", 4.5 * (1 + ROUNDING / 2), 0.6, 4.5, 0.6, 0.9171611749450747, 1.064865663097792],
  ])("%s, over every frame rate, widened by SLACK", (_, speed, turn, v, R, min, max) => {
    expect(envelopeFor(speed, turn)).toEqual({ v, R, min: min - SLACK, max: max + SLACK });
  });

  test.each([
    ["faster than 5.2", 5.21, Infinity, "5.21 turning Infinity"],
    ["tighter than 0.5", 1, 0.49, "1 turning 0.49"],
  ])("has none when %s, and is refused by name", (_, speed, turn, run) => {
    expect(() => envelopeFor(speed, turn)).toThrow(`SPACING_NO_ROW: a run at ${run} has no frozen row (speeds to 5.2, radii down to 0.5)`);
  });

  test("is widened by 0.005 of SPACING", () => {
    expect(SLACK).toBe(0.005);
  });
});

describe("a path's tightest turn", () => {
  // walked toward rising angle, a circle's forward is (-sin, 0, cos) and its sideways way, up crossed
  // with forward, (cos, 0, sin)
  const circle = (r: number, from: number, to: number, step: number): FramePoint[] =>
    Array.from({ length: Math.round((to - from) / step) + 1 }, (_, k) => {
      const a = from + k * step;
      return { x: r * Math.cos(a), y: 0, z: r * Math.sin(a), rx: Math.cos(a), ry: 0, rz: Math.sin(a) };
    });

  // the distance along a path is its chords summed, the straight steps the head took: a step of 0.01
  // rad round a circle of radius r is 2 r sin(0.005) long, so the turn reads 200 r sin(0.005)
  test("a quarter of a circle of radius 2, walked in steps of 0.01 rad, turns at its chords' length over their turn", () => {
    expect(tightestTurn(circle(2, 0, Math.PI / 2, 0.01), 0.27)).toBeCloseTo(400 * Math.sin(0.005), 12);
  });

  test("a straight run of 5 then a half turn of radius 0.75 turns at its chords' length over their turn, the straight run not at all", () => {
    const straight = Array.from({ length: 51 }, (_, k) => ({ x: 0.75, y: 0, z: -5 + k * 0.1, rx: 1, ry: 0, rz: 0 }));
    expect(tightestTurn(straight, 0.27)).toBe(Infinity);
    expect(tightestTurn([...straight, ...circle(0.75, 0.01, Math.PI, 0.01)], 0.27)).toBeCloseTo(150 * Math.sin(0.005), 12);
  });

  test("a helix of radius 1 and pitch 4 pi round a trunk turns its sideways way at (a^2 + b^2) / b, 2.5", () => {
    // on a helix (a cos t, b t, a sin t) round its trunk the way out is (cos t, 0, sin t), the forward
    // (-a sin t, b, a cos t) / L with L = sqrt(a^2 + b^2), and the sideways way, the way out crossed with
    // the forward, (-b sin t, -a, b cos t) / L: it turns b / L radians for each L travelled, a radius of
    // L^2 / b, here (1 + 4) / 2, its curvature's radius L^2 / a being 5
    const a = 1, b = 2, L = Math.hypot(a, b);
    const helix = Array.from({ length: 400 }, (_, k) => {
      const t = k * 0.01;
      return { x: a * Math.cos(t), y: b * t, z: a * Math.sin(t), rx: (-b * Math.sin(t)) / L, ry: -a / L, rz: (b * Math.cos(t)) / L };
    });
    expect(tightestTurn(helix, 0.27)).toBeCloseTo(2.5, 2);
  });

  test("a right-angled corner turns at the length between the points 0.27 either side of it over a quarter turn", () => {
    // up +z to the corner at the origin in steps of 0.01, its sideways way +x, then along +x, its
    // sideways way -z. The step across the corner, where the sideways way turns a quarter, is its own
    // straight 0.01; the three around the corner lie 0.27 behind it and 0.26 plus that step ahead
    const corner = [
      ...Array.from({ length: 28 }, (_, k) => ({ x: 0, y: 0, z: -0.27 + k * 0.01, rx: 1, ry: 0, rz: 0 })),
      ...Array.from({ length: 28 }, (_, k) => ({ x: 0.01 + k * 0.01, y: 0, z: 0, rx: 0, ry: 0, rz: -1 })),
    ];
    expect(tightestTurn(corner, 0.27)).toBeCloseTo((0.27 + 0.01 + 0.26) / (Math.PI / 2), 12);
  });

  test("a path shorter than twice the span has no three points that far apart, and no turn", () => {
    expect(tightestTurn(circle(1, 0, 0.5, 0.01), 0.27)).toBe(Infinity);
  });
});
