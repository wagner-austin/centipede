/** Physical canvas workload stays bounded through orientation changes without supersampling low-DPR displays. */
import { expect, test } from "vitest";
import { renderRatio } from "../src/render-budget.js";

test("phones use the same pixel budget in portrait and landscape; desktop keeps its sharper limit", () => {
  expect(renderRatio(412, 860, 3, "")).toBe(1.25);
  expect(renderRatio(860, 412, 3, "")).toBe(1.25);
  expect(renderRatio(768, 1024, 2, "")).toBe(1.25);
  expect(renderRatio(769, 1024, 2, "")).toBe(2);
  expect(renderRatio(1920, 1080, 3, "")).toBe(2);
  expect(renderRatio(412, 860, 1, "")).toBe(1);
});

test("diagnostic ratios reproduce the previous workload without increasing native display density", () => {
  expect(renderRatio(412, 860, 3, "?pixelRatio=2")).toBe(2);
  expect(renderRatio(412, 860, 3, "?pixelRatio=0.5")).toBe(0.5);
  expect(renderRatio(412, 860, 1, "?pixelRatio=2")).toBe(1);
  for (const ratio of ["", "0", "0.49", "2.01", "Infinity", "NaN", "high"]) {
    expect(() => renderRatio(412, 860, 3, `?pixelRatio=${ratio}`)).toThrow("PIXEL_RATIO_INVALID");
  }
});
