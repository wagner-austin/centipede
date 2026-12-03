/** Reuse complete Node measurements while browser tests still execute every assertion. */
import { isAbsolute, relative } from "node:path";
import { requireRecord } from "../src/validation/predicates.js";
import { requireNumber } from "../src/validation/require.js";

/**
 * Source files whose fresh Node report already covers every statement, branch, function and line.
 * The final merged report retains that Node coverage and applies its full-source thresholds.
 * Rounded percentages are deliberately ignored: only exact counts authorize reuse.
 */
export function coveredSources(value: unknown, root: string): string[] {
  const report = requireRecord(value, "coverage summary"), covered: string[] = [];
  let sources = 0;
  for (const [file, entry] of Object.entries(report)) {
    if (file === "total") continue;
    const path = relative(root, file).replaceAll("\\", "/");
    if (!isAbsolute(file) || !/^(src|scripts)\/.+\.ts$/.test(path)) {
      throw new Error(`COVERAGE_SOURCE: unexpected source ${file}`);
    }
    const summary = requireRecord(entry, file);
    let complete = true, statements = 0;
    for (const metric of ["statements", "branches", "functions", "lines"]) {
      const counts = requireRecord(summary[metric], `${file}.${metric}`);
      const total = requireNumber(counts["total"], "total");
      const hit = requireNumber(counts["covered"], "covered");
      const skipped = requireNumber(counts["skipped"], "skipped");
      if (![total, hit, skipped].every(n => Number.isSafeInteger(n) && n >= 0) || hit > total || skipped > total) {
        throw new Error(`COVERAGE_COUNTS: invalid ${file}.${metric}`);
      }
      if (hit !== total || skipped !== 0) complete = false;
      if (metric === "statements") statements = total;
    }
    sources++;
    if (complete && statements > 0) covered.push(path);
  }
  if (sources === 0) throw new Error("COVERAGE_EMPTY: Node reported no source files");
  return covered.sort();
}
