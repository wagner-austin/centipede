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
// Scheduling estimates from completed files in fleet run 5248e538 (retaining prior estimates for
// short files not yet started when the deadline ended); the foothold walks at that run's 23 s a walk,
// one walk to a file. These are never timeouts or acceptance bounds.
const walkCosts = new Map(([
  ["tree-contact", 83], ["foothold-walks-1", 23], ["foothold-walks-2", 23], ["foothold-walks-3", 23],
  ["foothold-walks-4", 23], ["foothold-walks-5", 23], ["foothold-walks-6", 23], ["foothold-walks-7", 23],
  ["foothold-walks-8", 23], ["frame-cost", 55], ["tree-world", 52], ["reported-path", 45],
  ["feeler-clearance", 45], ["tree-culling", 25], ["inverted-limb", 18], ["climb-trunk-spacing", 23], ["climb-controls", 55],
  ["feeler-clock", 18], ["swing-search", 15], ["climb-floor-spacing", 12], ["autopilot-walk", 12],
  ["tree-contact-fixtures", 7], ["near-rocks", 7], ["wrap", 5], ["camera-bark", 1], ["rock-turn-sweep", 15], ["chunk-budget", 10],
] as const).map(([name, seconds]) => [`tests/browser/${name}.test.ts`, seconds]));
const walkTests = [...walkCosts.keys()];
// Longest-first estimates for the node and browser coverage stages from fleet runs 5202c53f,
// 8b604cc5, 5c72d79e, and e3a757aa so slow suites start first instead of trailing at the end of a 7-worker pass.
const fileCosts = new Map<string, number>([
  ...walkCosts,
  ...([
    ["loop", 109], ["polish", 98], ["butterfly", 81], ["scenarios", 78], ["swing-defer", 77],
    ["antenna-sensing", 62], ["steps", 61], ["camera-frame", 55], ["core-tube", 53], ["antenna-actions", 51],
    ["tree-views", 50], ["leg-pose", 50], ["boulder-climb", 50], ["skeleton", 46], ["rock-turn", 41],
    ["root-slope", 40], ["footholds", 40], ["chunks", 40], ["tempo", 39], ["leg-drawing", 38],
    ["top-of-tree", 37], ["feeler-flex", 37], ["collection", 36], ["legs", 35], ["swing-aim", 33],
    ["feeler-rates", 32], ["feeler-aim", 30], ["body-texture", 30], ["game-trees", 27], ["measure", 25],
    ["feeler-turn", 25], ["butterfly-pace", 25], ["wing-patterns", 24], ["grass-motion", 22], ["tree-scale", 21],
    ["climb-crease", 20], ["bark-fault", 20], ["tree-shadow", 18], ["surface-detail", 17], ["feeler-curl", 16],
    ["head-drawing", 14], ["swing-fold", 10], ["feeler-drawn", 10],
  ] as const).map(([name, seconds]): readonly [string, number] => [`tests/browser/${name}.test.ts`, seconds]),
  ...([
    ["tree-trunks", 34], ["steering-walls", 23], ["climb/spacing-selector", 16], ["tree-layout", 16],
    ["bark-cast", 14], ["stones", 10], ["surface-nearest", 9], ["surface-cast", 9],
    ["tree-membership", 6], ["climb/circle-oracle", 5],
    ["tree-shape.scan-grid", 4], ["climb/mesh-solid", 3], ["tree-shape", 3],
    ["climb/capsule-oracle", 3], ["tree-shape.wood", 3], ["scripts/trunk-repair", 3],
    ["scripts/coverage-merge", 3],
  ] as const).map(([name, seconds]): readonly [string, number] => [`tests/${name}.test.ts`, seconds]),
]);

// Only the browser collection command sets this, after the Node command succeeds.
// Merge and all other invocations include every source file with no exclusions.
const nodeCoverage = process.env["CENTIPEDE_NODE_COVERAGE"];
const coverageExclude = nodeCoverage === undefined ? [] : coveredSources(JSON.parse(readFileSync(nodeCoverage, "utf8")), process.cwd());

/** Tiny shard entrypoints hold long simulations; source size cannot estimate their duration. */
class SimulationSequencer extends BaseSequencer {
  override async sort(files: TestSpecification[]): Promise<TestSpecification[]> {
    const ordered = await super.sort(files);
    return ordered.sort((a, b) => (fileCosts.get(relative(process.cwd(), b.moduleId)) ?? 0)
      - (fileCosts.get(relative(process.cwd(), a.moduleId)) ?? 0));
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
  assetsInclude: [...ASSETS_INCLUDE],
  test: {
    testTimeout: 120_000,
    hookTimeout: 120_000,
    maxWorkers,
    sequence: { sequencer: SimulationSequencer },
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
          setupFiles: ["tests/boot/_node-setup.ts"],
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
