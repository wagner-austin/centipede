import { playwright } from "@vitest/browser-playwright";
import { defineConfig } from "vitest/config";

/**
 * Every test runs in a real headless Chromium: the game draws with WebGL, paints canvases and listens
 * to pointer events, none of which Node has. A machine without a GPU gets no software WebGL from
 * Chromium on its own any more, so these flags ask for SwiftShader explicitly (as
 * ~/PROJECTS/MCPs/coloring-book does), which is what lets the renderer's pixels be read back.
 * Coverage is over every source file, at 100 percent of statements, branches, functions and lines.
 */
export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    testTimeout: 120_000,
    hookTimeout: 120_000,
    browser: {
      enabled: true,
      headless: true,
      provider: playwright({ launchOptions: { args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] } }),
      instances: [{ browser: "chromium", viewport: { width: 412, height: 860 } }],
    },
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts"],
      exclude: [],
      thresholds: { statements: 100, branches: 100, functions: 100, lines: 100 },
    },
  },
});
