/**
 * Dedicated Web Worker entry for off-main-thread trunk decoding and ScanModel construction
 * (board task 1ca0b7ac). Imports only tree-scan-worker-api.ts so Three.js stays out of the worker.
 */
import { attachScanWorker } from "./tree-scan-worker-api.js";

/** Detach handle for the worker message listener bound to `self`. */
export const detachScanWorker = attachScanWorker(self);
