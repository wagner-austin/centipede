import { expect, test } from "vitest";
import { coveredSources } from "../../scripts/coverage-focus.js";

const ROOT = "/checkout";

/** A report with real Istanbul summary field names; percentages are intentionally untrusted. */
function summary(total = 10, covered = total, skipped = 0): Record<string, unknown> {
  return Object.fromEntries(["statements", "branches", "functions", "lines"].map(metric =>
    [metric, { total, covered, skipped, pct: 100 }]));
}

test("reuses only fully measured sources, sorted, without treating the aggregate as a source", () => {
  expect(coveredSources({ total: summary(), "/checkout/src/z.ts": summary(), "/checkout/scripts/a.ts": summary() }, ROOT))
    .toEqual(["scripts/a.ts", "src/z.ts"]);
});

test.each(["statements", "branches", "functions", "lines"])("keeps a missing %s measurement even when its rounded percentage says 100", metric => {
  expect(coveredSources({ "/checkout/src/a.ts": { ...summary(), [metric]: { total: 100000, covered: 99999, skipped: 0, pct: 100 } } }, ROOT))
    .toEqual([]);
});

test("keeps unexecuted, empty and skipped sources available for browser measurement", () => {
  expect(coveredSources({ "/checkout/src/unexecuted.ts": summary(10, 0), "/checkout/src/empty.ts": summary(0), "/checkout/src/skipped.ts": summary(10, 10, 1) }, ROOT))
    .toEqual([]);
});

test("a source with statements and no functions or branches is completely measured", () => {
  expect(coveredSources({ "/checkout/src/constants.ts": {
    ...summary(), branches: { total: 0, covered: 0, skipped: 0 }, functions: { total: 0, covered: 0, skipped: 0 },
  } }, ROOT)).toEqual(["src/constants.ts"]);
});

test.each([{}, { total: summary() }])("refuses an empty source report", report => {
  expect(() => coveredSources(report, ROOT)).toThrow("COVERAGE_EMPTY");
});

test.each(["src/a.ts", "/elsewhere/src/a.ts", "/checkout/tests/a.ts", "/checkout/src/a.js"])("refuses unexpected source %s", file => {
  expect(() => coveredSources({ [file]: summary() }, ROOT)).toThrow("COVERAGE_SOURCE");
});

test.each([
  { total: -1, covered: 0, skipped: 0 }, { total: 1.5, covered: 1, skipped: 0 },
  { total: Number.MAX_SAFE_INTEGER + 1, covered: 0, skipped: 0 },
  { total: 1, covered: 2, skipped: 0 }, { total: 1, covered: 1, skipped: 2 },
])("refuses invalid exact counts", counts => {
  expect(() => coveredSources({ "/checkout/src/a.ts": { ...summary(), statements: counts } }, ROOT)).toThrow("COVERAGE_COUNTS");
});

test("refuses malformed report, file, metric and count shapes", () => {
  expect(() => coveredSources(null, ROOT)).toThrow("coverage summary must be an object");
  expect(() => coveredSources([], ROOT)).toThrow("coverage summary must be an object");
  expect(() => coveredSources({ "/checkout/src/a.ts": null }, ROOT)).toThrow("must be an object");
  expect(() => coveredSources({ "/checkout/src/a.ts": {} }, ROOT)).toThrow("must be an object");
  expect(() => coveredSources({ "/checkout/src/a.ts": { ...summary(), statements: { total: "10", covered: 10, skipped: 0 } } }, ROOT)).toThrow("total");
  expect(() => coveredSources({ "/checkout/src/a.ts": { ...summary(), statements: { total: Number.NaN, covered: 10, skipped: 0 } } }, ROOT)).toThrow("total");
});
