/**
 * The page's entry point: load the shipped tree trunks in parallel Web Workers while warming fixed
 * procedural world assets on the main thread, start the game on this window, and stop it when the
 * page is unloaded for good (not when it is only put in the back-forward cache, from which it comes
 * back running).
 */
import { loadTreeScans } from "./tree-loader.js";
import { start } from "./loop.js";
import { warmWorldAssets } from "./world.js";

const scansReady = loadTreeScans(import.meta.env.BASE_URL);
warmWorldAssets();
await scansReady;
const loop = start(window, document);
window.addEventListener("pagehide", (e: PageTransitionEvent): void => { if (!e.persisted) loop.stop(); });
