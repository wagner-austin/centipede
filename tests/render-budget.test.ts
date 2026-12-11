/** Physical canvas workload stays bounded through orientation changes without supersampling low-DPR displays. */
import { expect, test } from "vitest";
import { renderRatio } from "../src/render-budget.js";

test("keeps the original density cap and avoids supersampling low-density screens", () => {
  expect(renderRatio(3, "")).toBe(2);
  expect(renderRatio(2, "")).toBe(2);
  expect(renderRatio(1.5, "")).toBe(1.5);
  expect(renderRatio(1, "")).toBe(1);
});

test("diagnostic ratios reproduce the previous workload without increasing native display density", () => {
  expect(renderRatio(3, "?pixelRatio=2")).toBe(2);
  expect(renderRatio(3, "?pixelRatio=0.5")).toBe(0.5);
  expect(renderRatio(1, "?pixelRatio=2")).toBe(1);
  for (const ratio of ["", "0", "0.49", "2.01", "Infinity", "NaN", "high"]) {
    expect(() => renderRatio(3, `?pixelRatio=${ratio}`)).toThrow("PIXEL_RATIO_INVALID");
  }
});
