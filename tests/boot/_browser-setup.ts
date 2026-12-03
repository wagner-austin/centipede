import { afterEach } from "vitest";
import { disposeGames } from "../browser/page.js";

// Setup files run for every suite even when the browser reuses imported modules.
afterEach(disposeGames);
