import { afterEach } from "vitest";
import { loadTreeScans } from "../../src/tree-loader.js";
import { disposeGames } from "../browser/page.js";

// Load shipped tree scans once per browser worker before suite module bodies evaluate.
await loadTreeScans(import.meta.env.BASE_URL);

// Setup files run for every suite even when the browser reuses imported modules.
afterEach(disposeGames);
