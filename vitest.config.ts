import { playwright } from "@vitest/browser-playwright";
import { defineConfig } from "vitest/config";
import { BaseSequencer, type BrowserConfigOptions, type TestSpecification } from "vitest/node";
import { readFileSync } from "node:fs";
import { relative } from "node:path";

import { chromiumLaunchArgs } from "./scripts/chromium-launch.js";
import { coveredSources } from "./scripts/coverage-focus.js";
import { cameraPointer } from "./tests/boot/_camera-pointer-command.js";
import { ASSETS_INCLUDE } from "./vite.config.js";

// The fleet owns concurrency and books memory for this exact worker grant.
const maxWorkers = Number(process.env["CORVIS_TEST_MAX_WORKERS"]);
if (!Number.isInteger(maxWorkers) || maxWorkers < 1) {
  throw new Error("CORVIS_TEST_MAX_WORKERS must be the fleet's positive integer worker grant");
}

// The entry module owns page-lifetime listeners; its test requires a fresh document.
const lifecycleTests = ["tests/browser/main.test.ts"];
// Scheduling estimates from completed files in fleet run 9c338bfc, retaining f8ff7b72's
// estimates for files the deadline interrupted. These are never timeouts or acceptance bounds.
// Swing search retains its instrumented estimate until its first uninstrumented measurement.
const walkCosts = new Map(([
  ["tree-contact", 120], ["tree-contact-fixtures", 7], ["tree-world", 72], ["frame-cost", 84],
  ["foothold-walks-1", 105], ["foothold-walks-2", 83], ["foothold-walks-3", 69],
  ["foothold-walks-4", 102], ["foothold-walks-5", 63], ["foothold-walks-6", 86],
  ["foothold-walks-7", 55], ["foothold-walks-8", 89],
  ["reported-path", 50], ["feeler-clearance", 48], ["climb-controls", 34], ["swing-search", 35],
  ["tree-culling", 25], ["climb-trunk-spacing", 38], ["feeler-clock", 33],
  ["climb-floor-spacing", 12], ["near-rocks", 7], ["camera-bark", 1],
  ["wrap", 23], ["autopilot-walk", 12],
] as const).map(([name, seconds]) => [`tests/browser/${name}.test.ts`, seconds]));
const walkTests = [...walkCosts.keys()];

// Only the browser collection command sets this, after the Node command succeeds.
// Merge and all other invocations include every source file with no exclusions.
const nodeCoverage = process.env["CENTIPEDE_NODE_COVERAGE"];
const coverageExclude = nodeCoverage === undefined ? [] : coveredSources(JSON.parse(readFileSync(nodeCoverage, "utf8")), process.cwd());

/** Tiny shard entrypoints hold long simulations; source size cannot estimate their duration. */
class SimulationSequencer extends BaseSequencer {
  override async sort(files: TestSpecification[]): Promise<TestSpecification[]> {
    const ordered = await super.sort(files);
    return ordered.sort((a, b) => (walkCosts.get(relative(process.cwd(), b.moduleId)) ?? 0)
      - (walkCosts.get(relative(process.cwd(), a.moduleId)) ?? 0));
  }
}

/**
 * The Chromium every browser test runs in: headless, through Playwright, on the machine's GPU with the
 * flags slime's lifted ``scripts/chromium-launch.ts`` holds for the platform, at the phone's viewport.
 * The browser project below runs in it.
 */
function chromium(): BrowserConfigOptions {
  return {
    enabled: true,
    commands: { cameraPointer },
    headless: true,
    provider: playwright({ launchOptions: { args: [...chromiumLaunchArgs(process.platform)] } }),
    instances: [{ browser: "chromium", viewport: { width: 412, height: 860 } }],
  };
}

/**
 * Focused test projects, one coverage report, and nothing excluded from it: the layout idle's config
 * explains, for the same reasons.
 *
 * - ``node``: everything that needs no real browser: the lifted guard, validators, generators and lift
 *   tooling, and the game's pure logic. They read files and run git, which Node has and a page has not.
 * - ``browser``: the game itself, which draws with WebGL, paints canvases, lays out the page and takes
 *   real pointer and key events, in ``chromium``. The Makefile runs the projects sequentially and
 *   merges their coverage, stopping before browser work when the Node stage fails.
 * - ``walks``: long walking regressions, run after the coverage gate with every assertion, without
 *   instrumenting thousands of repeated operations. Asset topology shares the Node worker pool.
 *
 * Coverage is merged across both and held at 100% for every file under ``src`` and ``scripts``. The
 * game's assets are vite.config.ts's, so a test imports a scanned trunk as the game does.
 */
export default defineConfig({
  assetsInclude: ASSETS_INCLUDE,
  test: {
    testTimeout: 120_000,
    hookTimeout: 120_000,
    maxWorkers,
    sequence: { sequencer: SimulationSequencer },
    bail: 1,
    coverage: {
      provider: "istanbul",
      include: ["src/**/*.ts", "scripts/**/*.ts"],
      exclude: coverageExclude,
      thresholds: { statements: 100, branches: 100, functions: 100, lines: 100 },
    },
    projects: [
      {
        extends: true,
        test: {
          name: "node",
          isolate: false,
          include: ["tests/**/*.test.ts"],
          exclude: ["tests/browser/**", "tests/**/*.browser.test.ts"],
          environment: "node",
        },
      },
      {
        extends: true,
        test: {
          name: "browser",
          isolate: false,
          setupFiles: ["tests/boot/_browser-setup.ts"],
          include: ["tests/browser/**/*.test.ts", "tests/**/*.browser.test.ts"],
          exclude: [...walkTests, ...lifecycleTests],
          fileParallelism: true,
          browser: chromium(),
        },
      },
      {
        extends: true,
        test: { name: "browser-lifecycle", include: lifecycleTests, setupFiles: ["tests/boot/_browser-setup.ts"], browser: chromium() },
      },
      {
        extends: true,
        test: { name: "walks", include: walkTests, isolate: false, setupFiles: ["tests/boot/_browser-setup.ts"], fileParallelism: true, browser: chromium() },
      },
    ],
  },
});
