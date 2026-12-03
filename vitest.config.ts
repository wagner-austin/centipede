import { playwright } from "@vitest/browser-playwright";
import { defineConfig } from "vitest/config";
import { BaseSequencer, type BrowserConfigOptions, type TestSpecification } from "vitest/node";
import { readFileSync } from "node:fs";

import { chromiumLaunchArgs } from "./scripts/chromium-launch.js";
import { coveredSources } from "./scripts/coverage-focus.js";
import { cameraPointer } from "./tests/boot/_camera-pointer-command.js";
import { ASSETS_INCLUDE } from "./vite.config.js";

// The fleet owns concurrency and books memory for this exact worker grant.
const maxWorkers = Number(process.env["CORVIS_TEST_MAX_WORKERS"]);
if (!Number.isInteger(maxWorkers) || maxWorkers < 1) {
  throw new Error("CORVIS_TEST_MAX_WORKERS must be the fleet's positive integer worker grant");
}

const assetTests = ["tests/tree-trunks.test.ts"];
// The entry module owns page-lifetime listeners; its test requires a fresh document.
const lifecycleTests = ["tests/browser/main.test.ts"];
const walkTests = [
  "tests/browser/foothold-walks-*.test.ts", "tests/browser/reported-path.test.ts",
  "tests/browser/frame-cost.test.ts", "tests/browser/tree-contact.test.ts", "tests/browser/tree-world.test.ts",
  "tests/browser/feeler-clearance.test.ts", "tests/browser/climb-controls.test.ts",
  "tests/browser/tree-culling.test.ts",
  "tests/browser/feeler-clock.test.ts", "tests/browser/climb-trunk-spacing.test.ts",
  "tests/browser/climb-floor-spacing.test.ts", "tests/browser/camera-bark.test.ts", "tests/browser/near-rocks.test.ts",
];

// Only the browser collection command sets this, after the Node command succeeds.
// Merge and all other invocations include every source file with no exclusions.
const nodeCoverage = process.env["CENTIPEDE_NODE_COVERAGE"];
const coverageExclude = nodeCoverage === undefined ? [] : coveredSources(JSON.parse(readFileSync(nodeCoverage, "utf8")), process.cwd());

/** Tiny shard entrypoints hold long simulations; source size cannot estimate their duration. */
class SimulationSequencer extends BaseSequencer {
  override async sort(files: TestSpecification[]): Promise<TestSpecification[]> {
    const ordered = await super.sort(files);
    const longSimulation = /\/(?:foothold-walks-\d+|tree-contact)\.test\.ts$/;
    return ordered.sort((a, b) => Number(longSimulation.test(b.moduleId)) - Number(longSimulation.test(a.moduleId)));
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
 * - ``assets`` and ``walks``: exhaustive asset topology and long walking regressions, run after the
 *   coverage gate with every assertion, without instrumenting thousands of repeated operations.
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
          exclude: ["tests/browser/**", "tests/**/*.browser.test.ts", ...assetTests],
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
        test: { name: "assets", include: assetTests, environment: "node" },
      },
      {
        extends: true,
        test: { name: "walks", include: walkTests, isolate: false, setupFiles: ["tests/boot/_browser-setup.ts"], fileParallelism: true, browser: chromium() },
      },
    ],
  },
});
