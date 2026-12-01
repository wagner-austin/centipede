/**
 * recorders.ts on frames worked by hand: windows, swings, slips, mixed runs and spacings whose answers
 * are counted off the frames as written, and a world wrap of 2000 (terrain.ts's WORLD_SIZE) that must
 * read as no motion at all.
 */
import { describe, expect, test } from "vitest";
import { SPACING } from "../../src/dimensions.js";
import { FINE_DT, INVERTED_UP, InvertedRecorder, MixedRecorder, SlipRecorder, SpacingRecorder, unwrap, type LegFrame } from "./recorders.js";
import type { P3 } from "./tri-contact.js";

const p = (x: number, y: number, z: number): P3 => ({ x, y, z });
const leg = (id: string, kind: LegFrame["kind"], cycle: number, foot: P3 = p(0, 0, 0)): LegFrame => ({ id, kind, cycle, foot });
const DOWN = Array.from({ length: 15 }, () => -0.8);

describe("unwrap", () => {
  test("a point carried from x 999 to -999.5 by a wrap is offset by one world, 2000; one moving 0.5 is not", () => {
    expect(unwrap(p(999, 3, -10), p(-999.5, 3, -10))).toEqual(p(2000, 0, 0));
    expect(unwrap(p(10, 0, -999), p(10, 0, 1000.5))).toEqual(p(0, 0, -2000));
    expect(unwrap(p(10, 0, 0), p(10.5, 0, 0))).toEqual(p(0, 0, 0));
  });
});

describe("the inverted window", () => {
  test(`is the frames whose every sternite axis is at most ${String(INVERTED_UP)} up, and the head's travel along the limb over it`, () => {
    const r = new InvertedRecorder(p(1, 0, 0));
    // frame 0 upright; frames 1 to 288 upside down, the head moving 0.01 along x a frame; frame 289 one
    // segment at -0.69; frames 290 to 300 upside down again, a shorter window
    for (let f = 0; f <= 300; f++) {
      const ups = f === 0 ? DOWN.map(() => 1) : f === 289 ? [...DOWN.slice(1), -0.69] : DOWN;
      r.add(f * FINE_DT, ups, p(f * 0.01, 5, 0), []);
    }
    const w = r.window();
    expect([w.start, w.end]).toEqual([FINE_DT, 288 * FINE_DT]);
    expect(w.along).toBeCloseTo(287 * 0.01, 12);
  });

  test("a segment at exactly -0.7 counts as upside down", () => {
    const r = new InvertedRecorder(p(1, 0, 0));
    r.add(0, DOWN.map(() => -0.7), p(0, 0, 0), []);
    r.add(FINE_DT, DOWN.map(() => -0.7), p(0.5, 0, 0), []);
    expect(r.window().end).toBe(FINE_DT);
  });

  test("counts a leg's swing only from a lift seen inside it to its landing, and keeps the longest window's count", () => {
    const r = new InvertedRecorder(p(0, 0, 1));
    const kinds: [string, LegFrame["kind"], number][][] = [
      [["a", "planted", 0], ["b", "swinging", 0]],
      [["a", "swinging", 0], ["b", "planted", 1]],
      [["a", "planted", 1], ["b", "swinging", 1]],
      [["a", "swinging", 1], ["b", "planted", 2]],
      [["a", "planted", 2], ["b", "planted", 2]],
    ];
    kinds.forEach((legs, f) => { r.add(f * FINE_DT, DOWN, p(0, 0, f), legs.map(([id, kind, cycle]) => leg(id, kind, cycle))); });
    // a: planted, lifted, landed, lifted, landed: two; b: swinging when first seen, so its first landing is not one
    expect([...r.window().swings]).toEqual([["a", 2], ["b", 1]]);
    expect(r.window().along).toBe(4);
  });

  test("is not lengthened by a wrap: the head carried across the world reads as moving 0.01", () => {
    const r = new InvertedRecorder(p(1, 0, 0));
    r.add(0, DOWN, p(999.99, 0, 0), []);
    r.add(FINE_DT, DOWN, p(-1000, 0, 0), []);
    expect(r.window().along).toBeCloseTo(0.01, 9);
  });

  test("refuses by name a frame more than 1/144 s after the last", () => {
    const r = new InvertedRecorder(p(1, 0, 0));
    r.add(0, DOWN, p(0, 0, 0), []);
    expect(() => { r.add(1 / 60, DOWN, p(0, 0, 0), []); }).toThrow(/^RECORDER_FRAME_COARSE: 0\.01666\d* s between frames, more than 0\.006944/);
  });

  test("is none when no frame is upside down", () => {
    const r = new InvertedRecorder(p(1, 0, 0));
    r.add(0, DOWN.map(() => 0.9), p(0, 0, 0), []);
    expect(Number.isNaN(r.window().start)).toBe(true);
  });
});

describe("the slip", () => {
  test("is the farthest a foot moves within one plant, from where it was set down", () => {
    const r = new SlipRecorder();
    r.add(0, [leg("a", "planted", 0, p(1, 0, 0))]);
    r.add(1, [leg("a", "planted", 0, p(1.003, 0, 0.004))]);
    r.add(2, [leg("a", "planted", 0, p(1.001, 0, 0))]);
    expect([r.slip().leg, r.slip().t]).toEqual(["a", 1]);
    expect(r.slip().excursion).toBeCloseTo(0.005, 12);
  });

  test("restarts at each new plant and ignores the swing between", () => {
    const r = new SlipRecorder();
    r.add(0, [leg("a", "planted", 0, p(0, 0, 0))]);
    r.add(1, [leg("a", "swinging", 0, p(0.5, 0.2, 0))]);
    r.add(2, [leg("a", "planted", 1, p(1, 0, 0))]);
    r.add(3, [leg("a", "planted", 1, p(1.002, 0, 0))]);
    r.add(4, [leg("a", "planted", 2, p(1.5, 0, 0))]);
    expect(r.slip().excursion).toBeCloseTo(0.002, 12);
  });

  test("counts a foot set down again in the same step cycle, as gait.ts's forced early step sets it, as a new plant", () => {
    // maybeLift ends an early swing at p + (1 - D), which floors to the cycle it lifted in
    const r = new SlipRecorder();
    r.add(0, [leg("a", "planted", 3, p(0, 0, 0))]);
    r.add(1, [leg("a", "swinging", 3, p(0.2, 0.1, 0))]);
    r.add(2, [leg("a", "planted", 3, p(0.4, 0, 0))]);
    r.add(3, [leg("a", "planted", 3, p(0.4, 0, 0.001))]);
    expect(r.slip().excursion).toBeCloseTo(0.001, 12);
  });

  test("reads a planted foot carried across the world's wrap as unmoved", () => {
    const r = new SlipRecorder();
    r.add(0, [leg("a", "planted", 0, p(999.999, 0, 0))]);
    r.add(1, [leg("a", "planted", 0, p(-1000.001, 0, 0))]);
    expect(r.slip().excursion).toBe(0);
  });
});

describe("the mixed runs", () => {
  test("are the stretches with feet on both bark and soil, an open one ending at the last frame", () => {
    const r = new MixedRecorder();
    const frames: [number, number, number][] = [[0, 0, 8], [0.1, 2, 6], [0.2, 4, 4], [0.3, 8, 0], [0.4, 8, 0], [0.5, 3, 5], [0.6, 2, 6]];
    for (const [t, bark, soil] of frames) r.add(t, bark, soil);
    expect(r.runs()).toEqual([{ start: 0.1, end: 0.2 }, { start: 0.5, end: 0.6 }]);
  });
});

describe("the spacing", () => {
  test("is the least and most consecutive distance over SPACING", () => {
    const r = new SpacingRecorder();
    expect([r.lowPair, r.highPair]).toStrictEqual([null, null]);
    expect(r.add([p(0, 0, 0), p(0, 0, SPACING), p(0, 1.1 * SPACING, SPACING)])).toBe(true);
    expect(r.add([p(0, 0, 0), p(0.95 * SPACING, 0, 0)])).toBe(true);
    expect(r.low).toBeCloseTo(0.95, 12);
    expect(r.high).toBeCloseTo(1.1, 12);
    // the pairs that set them: segment 1 of the second frame, and segment 2 of the first
    expect(r.lowPair).toStrictEqual({ i: 1, a: p(0, 0, 0), b: p(0.95 * SPACING, 0, 0) });
    expect(r.highPair).toStrictEqual({ i: 2, a: p(0, 0, SPACING), b: p(0, 1.1 * SPACING, SPACING) });
    // a frame within both sets neither, and an equal extreme keeps the pair that set it first
    expect(r.add([p(0, 0, 0), p(0, 0, SPACING)])).toBe(false);
    expect(r.add([p(0, 0, 0), p(0, 0, 1.1 * SPACING)])).toBe(false);
    expect(r.highPair?.i).toBe(2);
  });
});
