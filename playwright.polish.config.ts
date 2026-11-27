import { defineConfig } from "playwright/test";

export default defineConfig({
  testDir: "./tests",
  testMatch: "polish.spec.ts",
  outputDir: "coverage/polish-results",
  workers: 1,
  use: {
    baseURL: "http://127.0.0.1:8878",
    viewport: { width: 860, height: 412 },
    launchOptions: { args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] },
  },
  webServer: {
    command: "node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 8878 --strictPort",
    url: "http://127.0.0.1:8878/tests/polish.html",
  },
});
