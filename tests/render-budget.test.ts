/** Physical canvas workload stays bounded for phone and desktop viewports without supersampling low-DPR displays. */
import { expect, test } from "vitest";
import { composerSamples, isPhoneViewport, PHONE_MAX_VIEWPORT, renderRatio, shadowMapSize } from "../src/render-budget.js";

test("classifies phone vs desktop viewports using the shared narrow-viewport threshold", () => {
  expect(isPhoneViewport(412, 860)).toBe(true);
  expect(isPhoneViewport(860, PHONE_MAX_VIEWPORT)).toBe(true);
  expect(isPhoneViewport(1280, 800)).toBe(false);
  expect(shadowMapSize(412, 860)).toBe(1024);
  expect(shadowMapSize(1280, 800)).toBe(2048);
  expect(composerSamples(412, 860)).toBe(0);
  expect(composerSamples(1280, 800)).toBe(2);
});

test("caps default density at 1.5x on phones and 2x on desktop without supersampling low-DPR screens", () => {
  expect(renderRatio(3, "")).toBe(2);
  expect(renderRatio(2, "", 1280, 800)).toBe(2);
  expect(renderRatio(3, "", 412, 860)).toBe(1.5);
  expect(renderRatio(1, "", 412, 860)).toBe(1);
  expect(renderRatio(1.5, "")).toBe(1.5);
  expect(renderRatio(1, "")).toBe(1);
});

test("diagnostic ratios reproduce custom workloads without increasing native display density", () => {
  expect(renderRatio(3, "?pixelRatio=2", 412, 860)).toBe(2);
  expect(renderRatio(3, "?pixelRatio=0.5")).toBe(0.5);
  expect(renderRatio(1, "?pixelRatio=2")).toBe(1);
  for (const ratio of ["", "0", "0.49", "2.01", "Infinity", "NaN", "high"]) {
    expect(() => renderRatio(3, `?pixelRatio=${ratio}`)).toThrow("PIXEL_RATIO_INVALID");
  }
});
