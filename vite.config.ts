import { defineConfig } from "vite";

/**
 * The page and its modules bundled into dist/, with relative asset paths so the bundle runs from any
 * directory a static server puts it in (the phone serves it from ~/centipede). The scanned trunks
 * (src/assets/trees/*.trunk.bin, written by scripts/trees-import.ts) are assets, so tree-layout.ts can
 * import them inline and every contact query has its tree from the first frame; vitest.config.ts
 * declares the same, so the tests load the trunks the game does.
 */
export const ASSETS_INCLUDE = ["**/*.trunk.bin"];

export default defineConfig({
  base: "./",
  assetsInclude: ASSETS_INCLUDE,
  build: { outDir: "dist", emptyOutDir: true, target: "es2022", chunkSizeWarningLimit: 1024 },
});
