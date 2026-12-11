/**
 * Off-main-thread loader for shipped, pre-stood, cut-closed tree trunk scans (board task 1ca0b7ac).
 * Spawns parallel Web Workers immediately so network fetch, trunk decoding, and ScanModel indexing
 * overlap completely with main-thread procedural world warm-up, transferring typed arrays back zero-copy.
 */
import { held } from "./held.js";
import { SCANS, setTreeScans } from "./tree-layout.js";
import { TREE_SCAN_IDS } from "./trunk-codec.js";
import {
  attachScanWorker, buildScanFromBytes, fetchTrunkBytes, isScanModel, transferablesOf,
  type ScanWorkerRequest, type ScanWorkerScope,
} from "./tree-scan-worker-api.js";
import type { ScanModel } from "./tree-shape.js";

export { attachScanWorker, buildScanFromBytes, fetchTrunkBytes, transferablesOf, type ScanWorkerRequest, type ScanWorkerScope };

/** Minimal main-thread Worker handle used by loadTreeScans. */
export interface ScanWorkerClient {
  onmessage: ((ev: MessageEvent<unknown>) => void) | null;
  onerror: ((ev: ErrorEvent) => void) | null;
  postMessage(message: unknown): void;
  terminate(): void;
}

/** Options overriding transport or execution mode (used by Node tests and unit tests). */
export interface LoadTreeScansOptions {
  readonly fetchBytes?: (url: string) => Promise<Uint8Array>;
  readonly makeWorker?: () => ScanWorkerClient;
  readonly inline?: boolean;
}

function workerErrorText(data: unknown): string | null {
  if (typeof data === "object" && data !== null && "error" in data && typeof data.error === "string") return data.error;
  return null;
}

/** Resolve a trunk asset path against the page origin so module workers fetch the exact URL. */
export function resolveTrunkUrl(assets: string, id: string, baseHref?: string): string {
  const rel = `${assets}trees/trunks/${id}.trunk.bin`;
  if (baseHref !== undefined) return new URL(rel, baseHref).href;
  return typeof location === "object" ? new URL(rel, location.href).href : rel;
}

/** Fetch, decode, and build one ScanModel inside a dedicated worker, terminating it on completion. */
export function buildScanInWorker(id: string, url: string, makeWorker: () => ScanWorkerClient): Promise<ScanModel> {
  return new Promise((resolve, reject) => {
    const worker = makeWorker();
    const finish = (cb: () => void): void => { worker.terminate(); cb(); };
    worker.onmessage = (ev: MessageEvent<unknown>): void => {
      const errText = workerErrorText(ev.data);
      if (errText !== null) {
        finish(() => { reject(new Error(errText)); });
        return;
      }
      if (!isScanModel(ev.data)) {
        finish(() => { reject(new Error(`SCAN_WORKER_RESPONSE: invalid ScanModel for ${id}`)); });
        return;
      }
      const scan = ev.data;
      finish(() => { resolve(scan); });
    };
    worker.onerror = (ev: ErrorEvent): void => {
      finish(() => { reject(new Error(`SCAN_WORKER_ERROR: ${id}: ${ev.message}`)); });
    };
    worker.postMessage({ id, url });
  });
}

function defaultWorker(): ScanWorkerClient {
  return new Worker(new URL("./tree-scan-worker.ts", import.meta.url), { type: "module" });
}

let pendingDefault: Promise<readonly ScanModel[]> | null = null;

/** Clear loaded scans and pending state (used by cold-load tests). */
export function resetTreeScans(): void {
  pendingDefault = null;
  setTreeScans([]);
}

/**
 * Load all four shipped tree scans from `${assets}trees/trunks/<id>.trunk.bin` in parallel and
 * populate `SCANS`. Concurrent calls without custom options share one in-flight load.
 *
 * Args:
 *   assets (string): Vite's BASE_URL prefix (ending with `/`).
 *   opts (LoadTreeScansOptions): optional custom fetcher, worker factory, or inline mode.
 *
 * Returns:
 *   Promise<readonly ScanModel[]>: the loaded scans in TREE_SCAN_IDS order.
 */
export async function loadTreeScans(assets: string, opts?: LoadTreeScansOptions): Promise<readonly ScanModel[]> {
  if (opts === undefined) {
    if (SCANS.length === TREE_SCAN_IDS.length) return SCANS;
    if (pendingDefault !== null) return pendingDefault;
    pendingDefault = runLoad(assets, fetchTrunkBytes, defaultWorker, false).finally(() => { pendingDefault = null; });
    return pendingDefault;
  }
  const get = opts.fetchBytes ?? fetchTrunkBytes;
  const make = opts.makeWorker ?? defaultWorker;
  return runLoad(assets, get, make, opts.inline === true);
}

async function runLoad(
  assets: string,
  get: (url: string) => Promise<Uint8Array>,
  makeWorker: () => ScanWorkerClient,
  inline: boolean,
): Promise<readonly ScanModel[]> {
  const loaded = await Promise.all(TREE_SCAN_IDS.map(async (id): Promise<ScanModel> => {
    const url = resolveTrunkUrl(assets, id);
    if (inline) return buildScanFromBytes(id, await get(url));
    return buildScanInWorker(id, url, makeWorker);
  }));
  const ordered = TREE_SCAN_IDS.map((_, k) => held(loaded[k], k, loaded.length));
  return setTreeScans(ordered);
}
