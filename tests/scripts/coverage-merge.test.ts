/** Exercise Vitest's real report merge, including a source no test ever imports. */
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";
import { requireRecord } from "../../src/validation/predicates.js";

test("merges Node-only measurements, fills partial coverage, and refuses a never-imported source", () => {
  const scratch = join(process.cwd(), ".scratch");
  mkdirSync(scratch, { recursive: true });
  const root = mkdtempSync(join(scratch, "coverage-integration-"));
  const vitest = fileURLToPath(new URL("../../node_modules/vitest/vitest.mjs", import.meta.url));
  const planner = fileURLToPath(new URL("../../scripts/coverage-focus.ts", import.meta.url));
  try {
    mkdirSync(join(root, "src"));
    writeFileSync(join(root, "src/complete.ts"), "export function complete(): number { return 7; }\n");
    writeFileSync(join(root, "src/shared.ts"), "export function shared(yes: boolean): number { return yes ? 1 : 2; }\n");
    writeFileSync(join(root, "src/unimported.ts"), "export function unimported(): number { return 9; }\n");
    writeFileSync(join(root, "first.test.ts"), 'import { test, expect } from "vitest"; import { complete } from "./src/complete"; import { shared } from "./src/shared"; test("first", () => { expect(complete()).toBe(7); expect(shared(false)).toBe(2); });\n');
    writeFileSync(join(root, "second.test.ts"), 'import { test, expect } from "vitest"; import { shared } from "./src/shared"; test("second", () => { expect(shared(true)).toBe(1); });\n');
    writeFileSync(join(root, "vitest.config.ts"), `
import { readFileSync } from "node:fs";
import { coveredSources } from ${JSON.stringify(planner)};
const prior = process.env["CENTIPEDE_NODE_COVERAGE"];
export default { test: { maxWorkers: 1, coverage: {
  provider: "istanbul", include: ["src/**/*.ts"],
  exclude: prior === undefined ? [] : coveredSources(JSON.parse(readFileSync(prior, "utf8")), process.cwd()),
  reporter: ["json-summary"], thresholds: { statements: 100, branches: 100, functions: 100, lines: 100 }
}, projects: [
  { extends: true, test: { name: "first", include: ["first.test.ts"] } },
  { extends: true, test: { name: "second", include: ["second.test.ts"] } }
] } };
`);
    const environment = { ...process.env };
    delete environment["CENTIPEDE_NODE_COVERAGE"];
    const partial = ["--coverage.thresholds.statements=0", "--coverage.thresholds.branches=0", "--coverage.thresholds.functions=0", "--coverage.thresholds.lines=0"];
    for (const project of ["first", "second"]) {
      const env = project === "first" ? environment : { ...environment, CENTIPEDE_NODE_COVERAGE: join(root, "first/coverage-summary.json") };
      const run = spawnSync(process.execPath, [vitest, "run", "--project", project, "--coverage", ...partial,
        "--reporter=blob", `--outputFile.blob=reports/${project}.json`, `--coverage.reportsDirectory=${project}`],
      { cwd: root, env, encoding: "utf8", timeout: 20000, maxBuffer: 4 * 1024 * 1024 });
      expect(run.status, run.stdout + run.stderr).toBe(0);
    }
    const merged = spawnSync(process.execPath, [vitest, "--merge-reports=reports", "--coverage", "--coverage.reportsDirectory=merged"],
      { cwd: root, env: environment, encoding: "utf8", timeout: 20000, maxBuffer: 4 * 1024 * 1024 });
    expect(merged.status).not.toBe(0);
    expect(merged.stdout + merged.stderr).toContain("does not meet global threshold");
    const report = requireRecord(JSON.parse(readFileSync(join(root, "merged/coverage-summary.json"), "utf8")), "merged report");
    for (const file of ["complete", "shared"]) {
      const entry = requireRecord(report[join(root, `src/${file}.ts`)], file);
      for (const metric of ["statements", "branches", "functions", "lines"]) {
        const counts = requireRecord(entry[metric], metric);
        expect(counts["covered"]).toBe(counts["total"]);
      }
    }
    const missing = requireRecord(report[join(root, "src/unimported.ts")], "unimported");
    const statements = requireRecord(missing["statements"], "statements");
    expect(statements["total"]).toBeGreaterThan(0);
    expect(statements["covered"]).toBe(0);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}, 70000);
