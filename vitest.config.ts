import { playwright } from "@vitest/browser-playwright";
import { defineConfig } from "vitest/config";
import type { BrowserConfigOptions } from "vitest/node";

import { chromiumLaunchArgs } from "./scripts/chromium-launch.js";
import { cameraPointer } from "./tests/boot/_camera-pointer-command.js";
import { ASSETS_INCLUDE } from "./vite.config.js";

/**
 * The Chromium every browser test runs in: headless, through Playwright, on the machine's GPU with the
 * flags slime's lifted ``scripts/chromium-launch.ts`` holds for the platform, at the phone's viewport.
 * The browser project below and ``vitest.timing.config.ts`` both run in it.
 */
export const chromium: BrowserConfigOptions = {
  enabled: true,
  commands: { cameraPointer },
  headless: true,
  provider: playwright({ launchOptions: { args: [...chromiumLaunchArgs(process.platform)] } }),
  instances: [{ browser: "chromium", viewport: { width: 412, height: 860 } }],
};

/**
 * Two test projects, one coverage report, and nothing excluded from it: the layout idle's config
 * explains, for the same reasons.
 *
 * - ``node``: everything that needs no real browser: the lifted guard, validators, generators and lift
 *   tooling, and the game's pure logic. They read files and run git, which Node has and a page has not.
 * - ``browser``: the game itself, which draws with WebGL, paints canvases, lays out the page and takes
 *   real pointer and key events, in ``chromium``. It runs after the node project and one file at a
 *   time, so a frame-timed scenario never shares the cores with a wave of coverage workers.
 *
 * A ``*.timing.test.ts`` file is left out: it times the game's own code, which coverage and the
 * mutation step's instrumentation both slow, so it runs under ``vitest.timing.config.ts``.
 *
 * Coverage is merged across both and held at 100% for every file under ``src`` and ``scripts``. The
 * game's assets are vite.config.ts's, so a test imports a scanned trunk as the game does.
 */
export default defineConfig({
  assetsInclude: ASSETS_INCLUDE,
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
          exclude: ["tests/**/*.timing.test.ts"],
          sequence: { groupOrder: 1 },
          fileParallelism: false,
          browser: chromium,
        },
      },
    ],
  },
});
