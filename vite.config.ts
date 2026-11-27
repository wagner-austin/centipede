import { defineConfig } from "vite";

/**
 * The page and its modules bundled into dist/, with relative asset paths so the bundle runs from any
 * directory a static server puts it in (the phone serves it from ~/centipede).
 */
export default defineConfig({
  base: "./",
  build: { outDir: "dist", emptyOutDir: true, target: "es2022", chunkSizeWarningLimit: 1024 },
});
