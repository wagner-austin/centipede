/**
 * Zero-Three.js worker protocol and ScanModel builder shared between tree-scan-worker.ts and
 * tree-loader.ts so the Web Worker bundle stays compact (~15 KB) with no Three.js dependency.
 */
import { formatErrorChain } from "./error-format.js";
import type { IntTable } from "./int-table.js";
import { decodeTrunk } from "./trunk-codec.js";
import { buildScan, type ColumnMarks, type ScanModel } from "./tree-shape.js";

/** One scan build request passed from main thread to a scan worker. */
export interface ScanWorkerRequest {
  readonly id: string;
  readonly url: string;
}

/** Minimal worker-global surface used by tree-scan-worker.ts. */
export interface ScanWorkerScope {
  addEventListener(type: "message", listener: (ev: MessageEvent<unknown>) => void): void;
  removeEventListener(type: "message", listener: (ev: MessageEvent<unknown>) => void): void;
  postMessage(message: unknown, options?: { readonly transfer: Transferable[] }): void;
  readonly fetch: (input: string) => Promise<Response>;
}

/** Fetch one trunk binary asset through the worker scope, refusing any non-2xx response by name. */
export async function fetchTrunkBytes(url: string, scope: Pick<ScanWorkerScope, "fetch">): Promise<Uint8Array> {
  const res = await scope.fetch(url);
  if (!res.ok) throw new Error(`TRUNK_FETCH: ${url} answered ${String(res.status)}`);
  return new Uint8Array(await res.arrayBuffer());
}

/** Decode a pre-stood, cut-closed trunk binary and build its authoritative ScanModel. */
export function buildScanFromBytes(id: string, bytes: Uint8Array): ScanModel {
  return buildScan(id, decodeTrunk(bytes));
}

/** Collect every unique ArrayBuffer owned by a ScanModel for zero-copy postMessage transfer. */
export function transferablesOf(scan: ScanModel): Transferable[] {
  const seen = new Set<ArrayBufferLike>();
  const add = (buf: ArrayBufferLike): void => { seen.add(buf); };
  const addMarks = (m: ColumnMarks): void => { add(m.before.buffer); add(m.after.buffer); };
  const addTable = (t: IntTable): void => { add(t.keys.buffer); add(t.start.buffer); add(t.end.buffer); add(t.items.buffer); };
  add(scan.mesh.positions.buffer);
  add(scan.mesh.normals.buffer);
  add(scan.mesh.uvs.buffer);
  add(scan.mesh.indices.buffer);
  add(scan.normals.buffer);
  add(scan.floor.buffer);
  addMarks(scan.wallMarks);
  addMarks(scan.barkMarks);
  addMarks(scan.freeMarks);
  add(scan.woodCells.buffer);
  addTable(scan.hash);
  add(scan.corners.buffer);
  add(scan.spheres.buffer);
  add(scan.columns.buffer);
  addTable(scan.crossings);
  add(scan.heights.buffer);
  return [...seen].filter((b): b is ArrayBuffer => b instanceof ArrayBuffer);
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isWorkerRequest(data: unknown): data is ScanWorkerRequest {
  return isObject(data) && typeof data["id"] === "string" && typeof data["url"] === "string";
}

/** Runtime guard validating a ScanModel received across a worker postMessage boundary. */
export function isScanModel(data: unknown): data is ScanModel {
  return isObject(data) && typeof data["id"] === "string" && data["normals"] instanceof Float32Array && data["corners"] instanceof Float32Array;
}

/**
 * Attach the scan builder listener to a Web Worker scope.
 *
 * Args:
 *   scope (ScanWorkerScope): the worker's global scope (`self`).
 *   get ((url: string) => Promise<Uint8Array>): optional byte reader (defaults to scope.fetch).
 *
 * Returns:
 *   () => void: detaches the registered message listener from `scope`.
 */
export function attachScanWorker(scope: ScanWorkerScope, get?: (url: string) => Promise<Uint8Array>): () => void {
  const read = get ?? ((url: string): Promise<Uint8Array> => fetchTrunkBytes(url, scope));
  const onMessage = (ev: MessageEvent<unknown>): void => {
    if (!isWorkerRequest(ev.data)) {
      scope.postMessage({ error: "SCAN_WORKER_REQUEST: expected { id: string, url: string }" });
      return;
    }
    const { id, url } = ev.data;
    void read(url)
      .then(bytes => {
        const scan = buildScanFromBytes(id, bytes);
        scope.postMessage(scan, { transfer: transferablesOf(scan) });
      })
      .catch((err: unknown) => {
        scope.postMessage({ error: formatErrorChain(err) });
      });
  };
  scope.addEventListener("message", onMessage);
  return (): void => { scope.removeEventListener("message", onMessage); };
}
