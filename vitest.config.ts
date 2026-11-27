import { playwright } from "@vitest/browser-playwright";
import { defineConfig } from "vitest/config";

import { chromiumLaunchArgs } from "./scripts/chromium-launch.js";
import { cameraPointer } from "./tests/boot/_camera-pointer-command.js";

/**
 * Two test projects, one coverage report, and nothing excluded from it: the layout idle's config
 * explains, for the same reasons.
 *
 * - ``node``: everything that needs no real browser: the lifted guard, validators, generators and lift
 *   tooling, and the game's pure logic. They read files and run git, which Node has and a page has not.
 * - ``browser``: the game itself, which draws with WebGL, paints canvases, lays out the page and takes
 *   real pointer and key events, run in headless Chromium through Playwright on the machine's GPU with
 *   the flags slime's lifted ``scripts/chromium-launch.ts`` holds for the platform. It runs after the
 *   node project and one file at a time, so a frame-timed scenario never shares the cores with a wave
 *   of coverage workers.
 *
 * Coverage is merged across both and held at 100% for every file under ``src`` and ``scripts``.
 */
export default defineConfig({
  test: {
    testTimeout: 120_000,
    hookTimeout: 120_000,
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts", "scripts/**/*.ts"],
      thresholds: { statements: 100, branches: 100, functions: 100, lines: 100 },
    },
    projects: [
      {
        extends: true,
        test: {
          name: "node",
          include: ["tests/**/*.test.ts"],
          exclude: ["tests/browser/**", "tests/**/*.browser.test.ts"],
          environment: "node",
          sequence: { groupOrder: 0 },
        },
      },
      {
        extends: true,
        test: {
          name: "browser",
          include: ["tests/browser/**/*.test.ts", "tests/**/*.browser.test.ts"],
          sequence: { groupOrder: 1 },
          fileParallelism: false,
          browser: {
            enabled: true,
            commands: { cameraPointer },
            headless: true,
            provider: playwright({ launchOptions: { args: [...chromiumLaunchArgs(process.platform)] } }),
            instances: [{ browser: "chromium", viewport: { width: 412, height: 860 } }],
          },
        },
      },
    ],
  },
});
