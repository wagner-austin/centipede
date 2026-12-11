/**
 * The frame-time probe: percentiles by the nearest rank worked by hand and held to the definition over
 * generated values, and a recording window that ignores the warm-up, closes after its seconds and
 * reports what a hand-made run of frames gives.
 */
import { describe, expect, test } from "vitest";
import { WARM_UP, frameProbe, percentile, probeWarmup } from "../src/frame-probe.js";
import { seededRandom } from "../src/world/random.js";

describe("a percentile by the nearest rank", () => {
  test("is the value at rank ceil(p / 100 x n), as worked by hand", () => {
    const one20 = Array.from({ length: 20 }, (_, k) => k + 1);
    // ranks 10, 19 and 20 of 1 to 20; 1 of 1
    expect([percentile(one20, 50), percentile(one20, 95), percentile(one20, 100)]).toStrictEqual([10, 19, 20]);
    expect(percentile([7], 50)).toBe(7);
    expect(percentile([7], 95)).toBe(7);
    // rank ceil(0.5 x 3) = 2 of three
    expect(percentile([1, 2, 30], 50)).toBe(2);
    expect(() => percentile([], 50)).toThrow("PROBE_EMPTY: no frames were recorded");
  });

  test("is the smallest value at least p percent of them are at or below, over generated values", () => {
    const next = seededRandom(5);
    for (let trial = 0; trial < 200; trial++) {
      const values = Array.from({ length: 1 + Math.floor(next() * 60) }, () => Math.floor(next() * 40)).sort((a, b) => a - b);
      for (const p of [1, 50, 90, 95, 99, 100]) {
        const share = (v: number): number => values.filter(x => x <= v).length / values.length;
        const want = Math.min(...values.filter(v => share(v) >= p / 100));
        expect(percentile(values, p)).toBe(want);
      }
    }
  });
});

describe("the probe", () => {
  test("accepts an explicit settling window, records CPU phases, and leaves completed results intact on interruption", () => {
    expect(probeWarmup(null)).toBe(5000);
    expect(probeWarmup("30")).toBe(30000);
    expect(probeWarmup("0")).toBe(0);
    for (const value of ["", " ", "-1", "Infinity", "bad"]) expect(() => probeWarmup(value)).toThrow("WARMUP_INVALID");
    const probe = frameProbe(0.04, 0, 100);
    probe.frame(100, { calls: 1, triangles: 2 });
    probe.frame(120, { calls: 1, triangles: 2 }, { bugMs: 2, chunkMs: 0, treeMs: 0, renderMs: 3 });
    const report = probe.frame(140, { calls: 1, triangles: 2 }, { bugMs: 4, chunkMs: 1, treeMs: 2, renderMs: 9 });
    expect(report).toBe("frames 2 median 20.0 ms p95 20.0 ms calls 1/1 triangles 2/2\nCPU bugMs 2.0/4.0\nCPU chunkMs 0.0/1.0\nCPU treeMs 0.0/2.0\nCPU renderMs 3.0/9.0");
    probe.interrupt();
    expect(probe.report()).toBe(report);
  });

  test("refuses to turn a hidden or context-lost window into a timing result", () => {
    const probe = frameProbe(30, 0);
    probe.interrupt();
    expect(probe.report()).toBe("frames interrupted: reload to measure an uninterrupted run");
    expect(probe.frame(60000, { calls: 1, triangles: 2 })).toBeNull();
  });
  test("waits out the warm-up of 5 s, records the window's frames and reports their median and 95th percentile", () => {
    expect(WARM_UP).toBe(5000);
    const probe = frameProbe(0.1, 0);
    const drawn = (calls: number, triangles: number): { calls: number; triangles: number } => ({ calls, triangles });
    // frames through the warm-up are not recorded, the one at 5000 exactly neither
    for (let t = 1000; t <= 5000; t += 1000) expect(probe.frame(t, drawn(99, 99))).toBeNull();
    // the window is 5000 to 5100: gaps 16, 16, 16, 50 and the 16 that closes it
    expect(probe.frame(5016, drawn(10, 1000))).toBeNull();
    expect(probe.frame(5032, drawn(12, 1200))).toBeNull();
    expect(probe.frame(5048, drawn(11, 1100))).toBeNull();
    expect(probe.frame(5098, drawn(30, 3000))).toBeNull();
    expect(probe.report()).toBeNull();
    // gaps sorted 16 16 16 16 50: rank 3 is 16, rank 5 is 50; calls 10 11 12 13 30, triangles likewise
    const report = "frames 5 median 16.0 ms p95 50.0 ms calls 12/30 triangles 1200/3000";
    expect(probe.frame(5114, drawn(13, 1300))).toBe(report);
    expect(probe.report()).toBe(report);
    // and after, nothing more is taken
    expect(probe.frame(5130, drawn(500, 500))).toBeNull();
    expect(probe.report()).toBe(report);
  });

  test("counts the first recorded frame's interval from the last frame of the warm-up", () => {
    const probe = frameProbe(0.001, 100);
    expect(probe.frame(5000, { calls: 1, triangles: 1 })).toBeNull();
    // the window opens at 5100: this frame is 5160 - 5000 after the last
    expect(probe.frame(5160, { calls: 1, triangles: 1 })).toBe("frames 1 median 160.0 ms p95 160.0 ms calls 1/1 triangles 1/1");
  });

  test("closes on the frame that reaches the window's end exactly, and ranks twenty frames' median and 95th as 10th and 19th", () => {
    // a window of 250 ms from 5000: gaps 19 down to 1 (190 ms) then 60 end it at 5250 exactly
    const probe = frameProbe(0.25, 0);
    expect(probe.frame(5000, { calls: 0, triangles: 0 })).toBeNull();
    let now = 5000;
    for (let k = 1; k <= 19; k++) {
      now += 20 - k;
      expect(probe.frame(now, { calls: 120 - k, triangles: 1000 * (k + 1) })).toBeNull();
    }
    expect(now).toBe(5190);
    // sorted, the gaps are 1 to 19 and 60, the calls 101 to 120 and the triangles 1000 to 20000 in steps of
    // 1000; ranks ceil(0.5 x 20) = 10 and ceil(0.95 x 20) = 19
    expect(probe.frame(5250, { calls: 120, triangles: 1000 })).toBe("frames 20 median 10.0 ms p95 19.0 ms calls 110/119 triangles 10000/19000");
  });
});
