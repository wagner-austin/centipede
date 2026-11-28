import { defineConfig } from "vitest/config";

import { ASSETS_INCLUDE } from "./vite.config.js";
import { chromium } from "./vitest.config.js";

/**
 * The cases that time the game's own code, ``tests/**\/*.timing.test.ts``, in the same Chromium as the
 * browser project (``vitest.config.ts``), one file at a time and with no coverage, so they time the
 * code as the phone runs it. The default config leaves them out, and so does the mutation step, which
 * hands StrykerJS only the default config's tests (maketools' ``vitest_config_of``): StrykerJS rewrites
 * every changed source line in place with its mutant switches and coverage counters, and timed against
 * that, the same frame-time case that measures about 0.40 here measured 0.72 in its dry run (fleet job
 * beabade0, board task a77014ca). ``make test-timing`` runs them. The game's assets are vite.config.ts's,
 * as in the default config, so a timed game loads the scanned trunks the page does.
 */
export default defineConfig({
  assetsInclude: ASSETS_INCLUDE,
  test: {
    name: "timing",
    include: ["tests/**/*.timing.test.ts"],
    testTimeout: 900_000,
    fileParallelism: false,
    browser: chromium,
  },
});
