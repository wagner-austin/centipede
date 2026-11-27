/**
 * The page's entry point: start the game on this window, and stop it when the page is unloaded for
 * good (not when it is only put in the back-forward cache, from which it comes back running).
 */
import { start } from "./loop.js";

const loop = start(window, document);
window.addEventListener("pagehide", (e: PageTransitionEvent): void => { if (!e.persisted) loop.stop(); });
