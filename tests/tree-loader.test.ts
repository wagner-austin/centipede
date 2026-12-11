/**
 * Unit tests for off-main-thread tree trunk loading (src/tree-loader.ts, src/tree-scan-worker-api.ts,
 * board task 1ca0b7ac): binary decoding, zero-copy transferable buffer collection, worker message
 * protocol validation and error propagation, HTTP fetch checks, and unloaded-scan refusal.
 */
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { ORIGIN_START } from "../src/start.js";
import { SCANS, placeTrees, setTreeScans } from "../src/tree-layout.js";
import {
  attachScanWorker, buildScanFromBytes, buildScanInWorker, fetchTrunkBytes, loadTreeScans,
  resetTreeScans, resolveTrunkUrl, transferablesOf, type ScanWorkerClient, type ScanWorkerScope,
} from "../src/tree-loader.js";
import { TREE_SCAN_IDS, decodeTrunk, encodeTrunk } from "../src/tree-scan.js";
import { buildScan, type ScanModel } from "../src/tree-shape.js";
import { held } from "../src/util.js";
import { box } from "./tree-fixtures.js";

const MINI_TRUNK = encodeTrunk(box().mesh);

/** In-memory MessageEvent-compatible scope+client pair for deterministic worker protocol tests. */
function fakeWorkerPair(): {
  readonly scope: ScanWorkerScope;
  readonly client: ScanWorkerClient;
  readonly sent: { readonly message: unknown; readonly transfer: readonly Transferable[] }[];
  readonly terminated: { count: number };
  triggerError(message: string): void;
  deliverRaw(data: unknown): void;
} {
  let scopeOnMessage: ((ev: MessageEvent<unknown>) => void) | null = null;
  const sent: { readonly message: unknown; readonly transfer: readonly Transferable[] }[] = [];
  const terminated = { count: 0 };

  const client: ScanWorkerClient = {
    onmessage: null,
    onerror: null,
    postMessage(message): void {
      if (scopeOnMessage !== null) scopeOnMessage(new MessageEvent("message", { data: message }));
    },
    terminate(): void { terminated.count++; },
  };
  const scope: ScanWorkerScope = {
    addEventListener(_type, listener): void { scopeOnMessage = listener; },
    removeEventListener(_type, listener): void { if (scopeOnMessage === listener) scopeOnMessage = null; },
    postMessage(message, options): void {
      sent.push({ message, transfer: options?.transfer ?? [] });
      if (client.onmessage !== null) client.onmessage(new MessageEvent("message", { data: message }));
    },
    fetch: (input: string): Promise<Response> => globalThis.fetch(input),
  };
  return {
    scope,
    client,
    sent,
    terminated,
    triggerError(message: string): void {
      if (client.onerror !== null) {
        client.onerror(Object.assign(new Event("error"), { message, filename: "", lineno: 0, colno: 0, error: null }));
      }
    },
    deliverRaw(data: unknown): void {
      if (client.onmessage !== null) client.onmessage(new MessageEvent("message", { data }));
    },
  };
}

describe("tree-loader and worker protocol", () => {
  let savedScans: ScanModel[] = [];
  const server = createServer((req, res) => {
    if (req.url === "/ok.trunk.bin") {
      res.statusCode = 200;
      res.end(MINI_TRUNK);
      return;
    }
    res.statusCode = 404;
    res.end("missing");
  });
  let baseUrl = "";

  beforeAll(async () => {
    savedScans = [...SCANS];
    await new Promise<void>(resolve => { server.listen(0, "127.0.0.1", resolve); });
    const addr = server.address();
    baseUrl = addr === null || typeof addr === "string" ? "" : `http://127.0.0.1:${String(addr.port)}`;
  });

  afterAll(async () => {
    setTreeScans(savedScans);
    await new Promise<void>(resolve => { server.close(() => { resolve(); }); });
  });

  test("buildScanFromBytes matches decodeTrunk + buildScan and transferablesOf deduplicates ArrayBuffers while skipping SharedArrayBuffer", () => {
    const built = buildScanFromBytes("mini", MINI_TRUNK);
    expect(built).toStrictEqual(buildScan("mini", decodeTrunk(MINI_TRUNK)));
    const transfers = transferablesOf(built);
    expect(transfers.length).toBeGreaterThan(10);
    expect(new Set(transfers).size).toBe(transfers.length);
    const sharedWood = new Uint8Array(new SharedArrayBuffer(built.woodCells.byteLength));
    const withShared: ScanModel = { ...built, woodCells: sharedWood };
    expect(transferablesOf(withShared).length).toBe(transfers.length - 1);
  });

  test("fetchTrunkBytes reads 200 responses and refuses non-ok HTTP status by name", async () => {
    const scope = { fetch: (input: string): Promise<Response> => globalThis.fetch(input) };
    const got = await fetchTrunkBytes(`${baseUrl}/ok.trunk.bin`, scope);
    expect(got).toStrictEqual(MINI_TRUNK);
    await expect(fetchTrunkBytes(`${baseUrl}/nope.trunk.bin`, scope)).rejects.toThrow(`TRUNK_FETCH: ${baseUrl}/nope.trunk.bin answered 404`);
  });

  test("resolveTrunkUrl resolves relative paths with or without an explicit baseHref", () => {
    expect(resolveTrunkUrl("./", "island_tree_01", "https://centipede.austinwagner.org/app/")).toBe(
      "https://centipede.austinwagner.org/app/trees/trunks/island_tree_01.trunk.bin",
    );
    expect(resolveTrunkUrl("public/", "island_tree_01")).toBe("public/trees/trunks/island_tree_01.trunk.bin");
  });

  test("attachScanWorker builds and transfers ScanModels via default scope.fetch and reports malformed requests or fetch failures", async () => {
    const pair = fakeWorkerPair();
    attachScanWorker(pair.scope);
    const scan = await buildScanInWorker("mini", `${baseUrl}/ok.trunk.bin`, () => pair.client);
    expect(scan.id).toBe("mini");
    expect(pair.terminated.count).toBe(1);
    expect(held(pair.sent[0], 0, pair.sent.length).transfer.length).toBeGreaterThan(10);

    // Malformed worker requests post { error } and detach stops further handling
    const badReq = fakeWorkerPair();
    const detachBad = attachScanWorker(badReq.scope, async () => MINI_TRUNK);
    badReq.client.postMessage(null);
    badReq.client.postMessage({ id: 42 });
    badReq.client.postMessage({ id: "mini", url: 42 });
    expect(badReq.sent).toHaveLength(3);
    expect(held(badReq.sent[0], 0, badReq.sent.length).message).toStrictEqual({
      error: "SCAN_WORKER_REQUEST: expected { id: string, url: string }",
    });
    detachBad();
    badReq.client.postMessage(null);
    expect(badReq.sent).toHaveLength(3);

    // Fetch rejecting with Error or corrupt trunk bytes both propagate error chain cleanly
    const errPair = fakeWorkerPair();
    attachScanWorker(errPair.scope, async () => { throw new Error("DISK_FAIL"); });
    await expect(buildScanInWorker("mini", "x", () => errPair.client)).rejects.toThrow("DISK_FAIL");
    expect(errPair.terminated.count).toBe(1);

    const corruptPair = fakeWorkerPair();
    attachScanWorker(corruptPair.scope, async () => new Uint8Array([1, 2, 3]));
    await expect(buildScanInWorker("mini", "x", () => corruptPair.client)).rejects.toThrow("TRUNK_MAGIC");
    expect(corruptPair.terminated.count).toBe(1);

    // Non-ScanModel replies (null, primitive, non-string error, partial scan shapes) and ErrorEvent reject and terminate
    for (const bad of [null, "bad", { error: 123 }, { notAScan: true }, { id: "mini" }, { id: "mini", normals: new Float32Array(0) }]) {
      const badReply = fakeWorkerPair();
      const badPromise = buildScanInWorker("mini", "x", () => badReply.client);
      badReply.deliverRaw(bad);
      await expect(badPromise).rejects.toThrow("SCAN_WORKER_RESPONSE: invalid ScanModel for mini");
      expect(badReply.terminated.count).toBe(1);
    }

    const crashPair = fakeWorkerPair();
    const crashPromise = buildScanInWorker("mini", "x", () => crashPair.client);
    crashPair.triggerError("worker crashed");
    await expect(crashPromise).rejects.toThrow("SCAN_WORKER_ERROR: mini: worker crashed");
    expect(crashPair.terminated.count).toBe(1);
  });

  test("placeTrees refuses before scans are loaded, and loadTreeScans populates SCANS in both worker and inline modes", async () => {
    resetTreeScans();
    expect(SCANS.length).toBe(0);
    expect(() => placeTrees(0, ORIGIN_START)).toThrow("TREE_SCANS_UNLOADED");

    // Worker mode through custom makeWorker factory
    const workerLoaded = await loadTreeScans("public/", {
      makeWorker: (): ScanWorkerClient => {
        const pair = fakeWorkerPair();
        attachScanWorker(pair.scope, async () => MINI_TRUNK);
        return pair.client;
      },
    });
    expect(workerLoaded.map(s => s.id)).toStrictEqual([...TREE_SCAN_IDS]);

    // Inline mode loading the real shipped trunk binaries from disk restores real SCANS
    const realLoaded = await loadTreeScans("public/", {
      fetchBytes: async (url: string): Promise<Uint8Array> => new Uint8Array(await readFile(join(process.cwd(), url))),
    });
    expect(realLoaded.map(s => s.id)).toStrictEqual([...TREE_SCAN_IDS]);
    expect(placeTrees(0, ORIGIN_START)).toHaveLength(48);
  });
});
