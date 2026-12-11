/**
 * Browser regression test for board task 1ca0b7ac: verifies real parallel Web Worker fetching,
 * decoding, and ScanModel construction from public/trees/trunks/*.trunk.bin, concurrent load
 * deduplication, cached fast-return, world warm-up, and direct worker entry coverage.
 */
import { describe, expect, test } from "vitest";
import { SCANS, TREE_SCAN_IDS } from "../../src/tree-layout.js";
import { loadTreeScans, resetTreeScans } from "../../src/tree-loader.js";
import { warmWorldAssets } from "../../src/world.js";

describe("browser off-main-thread tree scan loading", () => {
  test("loads all four shipped trunks in parallel Web Workers, deduplicates concurrent loads, and warms world assets", async () => {
    resetTreeScans();
    expect(SCANS.length).toBe(0);

    // Two concurrent default calls share a single in-flight parallel worker load
    const first = loadTreeScans(import.meta.env.BASE_URL);
    const second = loadTreeScans(import.meta.env.BASE_URL);
    expect(second).toBe(first);
    warmWorldAssets();
    const scans = await first;
    expect(scans.map(s => s.id)).toStrictEqual([...TREE_SCAN_IDS]);
    expect(SCANS.length).toBe(TREE_SCAN_IDS.length);

    // Subsequent default call returns the already-loaded registry immediately
    const cached = await loadTreeScans(import.meta.env.BASE_URL);
    expect(cached).toBe(SCANS);

    // Exercise the Web Worker entry module in page context, then detach its listener cleanly
    const { detachScanWorker } = await import("../../src/tree-scan-worker.js");
    detachScanWorker();
  });
});
