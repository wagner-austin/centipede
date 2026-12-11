import { defineConfig } from "vite";

/**
 * The page and its modules bundled into dist/, with relative asset paths so the bundle runs from any
 * directory a static server puts it in (the phone serves it from ~/centipede). The pre-stood,
 * cut-closed scanned trunks live as static binaries under public/trees/trunks/ (written by
 * scripts/trees-import.ts) and are fetched and indexed off the main thread by tree-loader.ts instead
 * of being inlined as base64 into the JS bundle.
 */
export const ASSETS_INCLUDE: readonly string[] = [];

export default defineConfig({
  base: "./",
  assetsInclude: [...ASSETS_INCLUDE],
  build: { outDir: "dist", emptyOutDir: true, target: "es2022", chunkSizeWarningLimit: 1024 },
  worker: { format: "es" },
});
