import { playwright } from "@vitest/browser-playwright";
import { defineConfig } from "vitest/config";
import type { BrowserConfigOptions } from "vitest/node";

import { chromiumLaunchArgs } from "./scripts/chromium-launch.js";
import { cameraPointer } from "./tests/boot/_camera-pointer-command.js";
import { ASSETS_INCLUDE } from "./vite.config.js";

/**
 * The Chromium every browser test runs in: headless, through Playwright, on the machine's GPU with the
 * flags slime's lifted ``scripts/chromium-launch.ts`` holds for the platform, at the phone's viewport.
 * The browser project below runs in it.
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
 *   real pointer and key events, in ``chromium``. The projects run in separate sequence groups so
 *   Vitest's independent Node and browser pools never exceed the fleet booking's four workers.
 *
 * Coverage is merged across both and held at 100% for every file under ``src`` and ``scripts``. The
 * game's assets are vite.config.ts's, so a test imports a scanned trunk as the game does.
 */
export default defineConfig({
  assetsInclude: ASSETS_INCLUDE,
  test: {
    testTimeout: 120_000,
    hookTimeout: 120_000,
    maxWorkers: 4,
    bail: 1,
    coverage: {
      provider: "istanbul",
      include: ["src/**/*.ts", "scripts/**/*.ts"],
      thresholds: { statements: 100, branches: 100, functions: 100, lines: 100 },
    },
    projects: [
      {
        extends: true,
        test: {
          name: "node",
          sequence: { groupOrder: 0 },
          include: ["tests/**/*.test.ts"],
          exclude: ["tests/browser/**", "tests/**/*.browser.test.ts"],
          environment: "node",
        },
      },
      {
        extends: true,
        test: {
          name: "browser",
          sequence: { groupOrder: 1 },
          include: ["tests/browser/**/*.test.ts", "tests/**/*.browser.test.ts"],
          fileParallelism: true,
          browser: chromium,
        },
      },
    ],
  },
});
