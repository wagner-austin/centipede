/**
 * Unit tests for live telemetry persistence, strict JSON encode/decode validation, endpoint URL
 * validation, pre-allocated ring buffers, automatic anomaly detection (spike bursts, auto-stuck,
 * clipping bursts, runtime errors, context loss), rate limiting, and "Stuck?" report flushing.
 */
import { describe, expect, test } from "vitest";
import { SurfaceKind } from "../src/surface.js";
import {
  AUTO_STUCK_WINDOW_MS,
  AUTO_STUCK_ZERO_FRAMES,
  EVENT_RING_SIZE,
  FRAME_RING_SIZE,
  REPORT_COOLDOWN_MS,
  SPIKE_BURST_COUNT,
  Telemetry,
  wireTelemetryErrors,
  type TelemetrySnapshot,
} from "../src/telemetry.js";
import {
  BEACON_MAX_BYTES,
  BrowserTelemetryStore,
  DEFAULT_TELEMETRY_ENDPOINT,
  PRODUCTION_ORIGIN,
  TELEMETRY_EVENT_TYPE,
  TELEMETRY_STORE_KEY,
  TelemetryEventKind,
  TelemetryReason,
  decodeTelemetryReport,
  encodeBeaconEnvelope,
  encodeTelemetryReport,
  generateSessionId,
  parseTelemetryEndpoint,
  resolveTelemetryEndpoint,
  type FrameTimings,
  type TelemetryReport,
} from "../src/telemetry-store.js";

/** In-memory Storage implementation for strict unit testing without browser globals. */
class MemoryStorage implements Storage {
  private readonly items = new Map<string, string>();

  get length(): number { return this.items.size; }
  clear(): void { this.items.clear(); }
  getItem(key: string): string | null { return this.items.get(key) ?? null; }
  key(index: number): string | null { return [...this.items.keys()][index] ?? null; }
  removeItem(key: string): void { this.items.delete(key); }
  setItem(key: string, value: string): void { this.items.set(key, value); }
}

function makeSnap(overrides?: {
  x?: number; y?: number; z?: number; planted?: number; auto?: boolean; driveMag?: number;
  legInSurface?: number; bellyClip?: number; climbing?: boolean; kind?: SurfaceKind;
}): TelemetrySnapshot {
  return {
    pose: {
      x: overrides?.x ?? 10, y: overrides?.y ?? 20, z: overrides?.z ?? 30, heading: 0.5,
      nx: 0, ny: 1, nz: 0, kind: overrides?.kind ?? SurfaceKind.Bark, climbing: overrides?.climbing ?? true,
    },
    camera: { az: 2.8, el: 0.28, dist: 24 },
    controls: { auto: overrides?.auto ?? false, dash: true, rear: false, driveX: 0, driveY: -1, driveMag: overrides?.driveMag ?? 1 },
    stats: {
      frames: 100, planted: overrides?.planted ?? 14, missedFootholds: 12, forcedSteps: 4,
      legInSurface: overrides?.legInSurface ?? 0, bellyClip: overrides?.bellyClip ?? 0, stretchOver: 0,
      contacts: 1, selfContacts: 0, wallContacts: 0, wraps: 0,
    },
  };
}

const timings = (frameMs: number, bugMs = 4, chunkMs = 1, treeMs = 1, renderMs = 3): FrameTimings => ({
  frameMs, bugMs, chunkMs, treeMs, renderMs,
});

const TEST_SESSION_ID = "0123456789abcdef0123456789abcdef";

function parseEnvelope(raw: string): Map<string, unknown> {
  const parsed: unknown = JSON.parse(raw);
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error("EXPECTED_ENVELOPE_OBJECT");
  }
  return new Map(Object.entries(parsed));
}

describe("parseTelemetryEndpoint, resolveTelemetryEndpoint, and beacon envelope", () => {
  test("accepts valid http and https URLs and rejects invalid or non-http schemes", () => {
    expect(parseTelemetryEndpoint("https://corvis.example.com/telemetry")).toBe("https://corvis.example.com/telemetry");
    expect(parseTelemetryEndpoint("http://localhost:8080/ingest")).toBe("http://localhost:8080/ingest");
    expect(() => parseTelemetryEndpoint("not a url")).toThrow(/^TELEMETRY_ENDPOINT_INVALID:/);
    expect(() => parseTelemetryEndpoint("javascript:alert(1)")).toThrow(/^TELEMETRY_ENDPOINT_INVALID:/);
    expect(() => parseTelemetryEndpoint("ftp://files.example.com/log")).toThrow(/^TELEMETRY_ENDPOINT_INVALID:/);
  });

  test("resolves default endpoint only for production origin and honors query overrides and off", () => {
    expect(resolveTelemetryEndpoint(PRODUCTION_ORIGIN, null)).toBe(DEFAULT_TELEMETRY_ENDPOINT);
    expect(resolveTelemetryEndpoint("http://localhost:5173", null)).toBeNull();
    expect(resolveTelemetryEndpoint(PRODUCTION_ORIGIN, "off")).toBeNull();
    expect(resolveTelemetryEndpoint("http://localhost:5173", "https://corvis.example.com/t")).toBe("https://corvis.example.com/t");
    expect(() => resolveTelemetryEndpoint(PRODUCTION_ORIGIN, "not-a-url")).toThrow(/^TELEMETRY_ENDPOINT_INVALID:/);
  });

  test("generates 32-char lowercase hex session IDs and bounds beacon envelope bytes", () => {
    const a = generateSessionId(globalThis.crypto);
    const b = generateSessionId(globalThis.crypto);
    expect(a).toMatch(/^[0-9a-f]{32}$/);
    expect(b).toMatch(/^[0-9a-f]{32}$/);
    expect(a).not.toBe(b);

    const store = new BrowserTelemetryStore(new MemoryStorage());
    const tel = new Telemetry({
      store, sessionId: TEST_SESSION_ID, endpoint: null, beacon: (): boolean => true,
      url: `${PRODUCTION_ORIGIN}/`, userAgent: "Test/1", startedAtMs: 0,
      wallClock: (): string => "2026-12-06T13:00:00.000Z",
    });
    for (let i = 0; i < FRAME_RING_SIZE; i++) {
      tel.recordFrame(i * 20, timings(35.123456, 12.987654), makeSnap({ x: i + 0.123456, auto: true, driveMag: 0 }));
    }
    for (let i = 0; i < 25; i++) {
      tel.recordError(3000 + i * 20, "window.error", "x".repeat(250), makeSnap());
    }
    const full = tel.buildReport(TelemetryReason.StuckButton, 4000, makeSnap());
    const envRaw = encodeBeaconEnvelope(TEST_SESSION_ID, full);
    expect(new TextEncoder().encode(envRaw).length).toBeLessThanOrEqual(BEACON_MAX_BYTES);
    const rec = parseEnvelope(envRaw);
    expect(rec.get("event_type")).toBe(TELEMETRY_EVENT_TYPE);
    expect(rec.get("session_id")).toBe(TEST_SESSION_ID);
    const decoded = decodeTelemetryReport(JSON.stringify(rec.get("payload")));
    expect(decoded.reason).toBe(TelemetryReason.StuckButton);
    expect(decoded.recentFrames.length).toBeLessThanOrEqual(40);
    expect(decoded.events.length).toBeLessThanOrEqual(20);
    expect(decoded.events[decoded.events.length - 1]?.message.length).toBe(160);

    // Tight byte cap trims frames first and then events down to fit cleanly
    const tightEnv = parseEnvelope(encodeBeaconEnvelope(TEST_SESSION_ID, full, 600));
    const tightDecoded = decodeTelemetryReport(JSON.stringify(tightEnv.get("payload")));
    expect(tightDecoded.recentFrames.length).toBe(0);
    expect(tightDecoded.events.length).toBe(0);
  });
});

describe("telemetry codec and BrowserTelemetryStore", () => {
  test("round-trips full reports across reasons, event kinds, and surface kinds", () => {
    const storage = new MemoryStorage();
    const store = new BrowserTelemetryStore(storage);
    expect(store.load()).toBeNull();
    const beacons: { url: string; payload: string }[] = [];
    const tel = new Telemetry({
      store,
      sessionId: TEST_SESSION_ID,
      endpoint: "https://corvis.example.com/telemetry",
      beacon: (url, payload): boolean => { beacons.push({ url, payload }); return true; },
      url: "https://centipede.austinwagner.org/",
      userAgent: "TestBrowser/1.0",
      startedAtMs: 1000,
      wallClock: (): string => "2026-12-06T13:00:00.000Z",
    });
    tel.recordFrame(1016, timings(42, 30, 5, 2, 5), makeSnap({ kind: SurfaceKind.Soil }));
    const report = tel.reportStuck(1050, makeSnap({ kind: SurfaceKind.Stone }));
    const loaded = store.load();
    expect(loaded).toStrictEqual(report);
    expect(decodeTelemetryReport(encodeTelemetryReport(report))).toStrictEqual(report);
    expect(beacons).toHaveLength(1);
    expect(beacons[0]?.url).toBe("https://corvis.example.com/telemetry");
    expect(storage.getItem(TELEMETRY_STORE_KEY)).not.toBeNull();
    store.clear();
    expect(store.load()).toBeNull();
  });

  test("rejects malformed, wrong-schema, invalid-enum, invalid-type, and unknown-key payloads", () => {
    const store = new BrowserTelemetryStore(new MemoryStorage());
    const tel = new Telemetry({
      store, sessionId: TEST_SESSION_ID, endpoint: null, beacon: (): boolean => true, url: "https://centipede.austinwagner.org/",
      userAgent: "Test/1", startedAtMs: 0, wallClock: (): string => "2026-12-06T13:00:00.000Z",
    });
    tel.recordFrame(16, timings(40), makeSnap());
    const base = tel.buildReport(TelemetryReason.Manual, 20, makeSnap());
    expect(decodeTelemetryReport(encodeTelemetryReport(base)).summary.lastReason).toBeNull();

    expect(() => decodeTelemetryReport("[]")).toThrow(/^STORED_TELEMETRY_NOT_OBJECT:/);
    expect(() => decodeTelemetryReport("null")).toThrow(/^STORED_TELEMETRY_NOT_OBJECT:/);
    expect(() => decodeTelemetryReport(JSON.stringify({ ...base, schema: 2 }))).toThrow(/^STORED_TELEMETRY_INVALID:/);
    expect(() => decodeTelemetryReport(JSON.stringify({ ...base, reason: "bogus" }))).toThrow(/^STORED_TELEMETRY_INVALID:/);
    expect(() => decodeTelemetryReport(JSON.stringify({ ...base, recentFrames: "nope" }))).toThrow(/^STORED_TELEMETRY_INVALID:/);
    expect(() => decodeTelemetryReport(JSON.stringify({ ...base, events: {} }))).toThrow(/^STORED_TELEMETRY_INVALID:/);
    expect(() => decodeTelemetryReport(JSON.stringify({ ...base, extra: 1 }))).toThrow(/^STORED_TELEMETRY_UNKNOWN:/);
    expect(() => decodeTelemetryReport(JSON.stringify({ ...base, at: 123 }))).toThrow(/^STORED_TELEMETRY_INVALID:/);
    expect(() => decodeTelemetryReport(JSON.stringify({ ...base, pose: { ...base.pose, kind: "lava" } }))).toThrow(/^STORED_TELEMETRY_INVALID:/);
    expect(() => decodeTelemetryReport(JSON.stringify({ ...base, pose: { ...base.pose, climbing: "yes" } }))).toThrow(/^STORED_TELEMETRY_INVALID:/);
    expect(() => decodeTelemetryReport(JSON.stringify({ ...base, pose: { ...base.pose, x: "bad" } }))).toThrow(/^STORED_TELEMETRY_INVALID:/);
    expect(() => decodeTelemetryReport(JSON.stringify({ ...base, stats: { ...base.stats, frames: -1 } }))).toThrow(/^STORED_TELEMETRY_INVALID:/);
    expect(() => decodeTelemetryReport(JSON.stringify({ ...base, events: [{ ...base.events[0], kind: "unknown_kind" }] }))).toThrow(/^STORED_TELEMETRY_INVALID:/);
  });
});

describe("Telemetry ring buffers and automatic anomaly detection", () => {
  test("wraps frame and event rings chronologically and updates hudText", () => {
    const store = new BrowserTelemetryStore(new MemoryStorage());
    const tel = new Telemetry({
      store, sessionId: TEST_SESSION_ID, endpoint: null, beacon: (): boolean => true, url: "https://centipede.austinwagner.org/",
      userAgent: "Test/1", startedAtMs: 0, wallClock: (): string => "2026-12-06T13:00:00.000Z",
    });
    expect(tel.hudText()).toContain("| ok");
    for (let i = 0; i < FRAME_RING_SIZE + 15; i++) {
      tel.recordFrame(i * 16, timings(12), makeSnap({ x: i, auto: true, driveMag: 0 }));
    }
    const report = tel.buildReport(TelemetryReason.Manual, 3000, makeSnap());
    expect(report.recentFrames).toHaveLength(FRAME_RING_SIZE);
    expect(report.recentFrames[0]?.x).toBe(15);
    expect(report.recentFrames[FRAME_RING_SIZE - 1]?.x).toBe(FRAME_RING_SIZE + 14);

    // Fill past EVENT_RING_SIZE to exercise event ring eviction
    for (let i = 0; i < EVENT_RING_SIZE + 10; i++) {
      tel.recordFrame(4000 + i * 20, timings(35), makeSnap({ auto: true, driveMag: 0 }));
    }
    const afterEvents = tel.buildReport(TelemetryReason.Manual, 6000, makeSnap());
    expect(afterEvents.events).toHaveLength(EVENT_RING_SIZE);
    expect(afterEvents.summary.spikesOver33ms).toBe(EVENT_RING_SIZE + 10);
  });

  test("detects spike bursts, severe spikes, rate-limiting cooldowns, and burst window pruning", () => {
    const saved: TelemetryReport[] = [];
    const store = {
      load: (): TelemetryReport | null => saved[saved.length - 1] ?? null,
      save: (r: TelemetryReport): void => { saved.push(r); },
      clear: (): void => { saved.length = 0; },
    };
    const tel = new Telemetry({
      store, sessionId: TEST_SESSION_ID, endpoint: null, beacon: (): boolean => true, url: "https://centipede.austinwagner.org/",
      userAgent: "Test/1", startedAtMs: 0, wallClock: (): string => "2026-12-06T13:00:00.000Z",
    });
    // Old spike > 50 ms that ages out of the 5s burst window
    tel.recordFrame(100, timings(60), makeSnap({ auto: true, driveMag: 0 }));
    expect(saved).toHaveLength(0);
    // SPIKE_BURST_COUNT spikes > 50 ms inside 5s window (pruning the t=100 spike) triggers one burst report
    for (let i = 0; i < SPIKE_BURST_COUNT; i++) {
      tel.recordFrame(6000 + i * 100, timings(55), makeSnap({ auto: true, driveMag: 0 }));
    }
    expect(saved).toHaveLength(1);
    expect(saved[0]?.reason).toBe(TelemetryReason.SpikeBurst);
    expect(tel.hudText()).toContain(TelemetryReason.SpikeBurst);
    // Severe spike inside cooldown is counted but rate-limited
    tel.recordFrame(6800, timings(125), makeSnap({ auto: true, driveMag: 0 }));
    expect(saved).toHaveLength(1);
    expect(tel.summary().spikesOver100ms).toBe(1);
    // Severe spike after cooldown flushes a new report
    tel.recordFrame(6800 + REPORT_COOLDOWN_MS, timings(140), makeSnap({ auto: true, driveMag: 0 }));
    expect(saved).toHaveLength(2);
  });

  test("detects auto-stuck (zero-planted streak and driven low-displacement) and clipping bursts", () => {
    const saved: TelemetryReport[] = [];
    const store = {
      load: (): TelemetryReport | null => saved[saved.length - 1] ?? null,
      save: (r: TelemetryReport): void => { saved.push(r); },
      clear: (): void => { saved.length = 0; },
    };
    const tel = new Telemetry({
      store, sessionId: TEST_SESSION_ID, endpoint: null, beacon: (): boolean => true, url: "https://centipede.austinwagner.org/",
      userAgent: "Test/1", startedAtMs: 0, wallClock: (): string => "2026-12-06T13:00:00.000Z",
    });
    // Driven with healthy movement resets anchor cleanly without firing stuck
    tel.recordFrame(1000, timings(10), makeSnap({ x: 0, planted: 12 }));
    tel.recordFrame(1000 + AUTO_STUCK_WINDOW_MS + 10, timings(10), makeSnap({ x: 5, planted: 12 }));
    expect(saved).toHaveLength(0);

    // Driven with near-zero movement over AUTO_STUCK_WINDOW_MS fires auto_stuck
    tel.recordFrame(1000 + 2 * AUTO_STUCK_WINDOW_MS + 20, timings(10), makeSnap({ x: 5.1, planted: 12 }));
    expect(saved).toHaveLength(1);
    expect(saved[0]?.reason).toBe(TelemetryReason.AutoStuck);

    // Driven with planted=0 for AUTO_STUCK_ZERO_FRAMES after cooldown fires auto_stuck again
    const baseT = 20_000;
    for (let i = 0; i < AUTO_STUCK_ZERO_FRAMES; i++) {
      tel.recordFrame(baseT + i * 16, timings(10), makeSnap({ x: 10 + i * 0.2, planted: 0 }));
    }
    expect(saved).toHaveLength(2);
    expect(tel.summary().stuckAlerts).toBe(2);

    // Clipping bursts: legInSurface jump >= 5 and bellyClip jump > 0
    tel.recordFrame(35_000, timings(10), makeSnap({ auto: true, driveMag: 0, legInSurface: 6, bellyClip: 0 }));
    expect(saved).toHaveLength(3);
    expect(saved[2]?.reason).toBe(TelemetryReason.ClipBurst);
    tel.recordFrame(50_000, timings(10), makeSnap({ auto: true, driveMag: 0, legInSurface: 6, bellyClip: 0.05 }));
    expect(saved).toHaveLength(4);
    expect(tel.summary().clipBursts).toBe(2);
  });

  test("records errors, faults, context loss/restore, pagehide beacons, and handle helpers", () => {
    const store = new BrowserTelemetryStore(new MemoryStorage());
    const sent: string[] = [];
    const tel = new Telemetry({
      store,
      sessionId: TEST_SESSION_ID,
      endpoint: "https://corvis.example.com/telemetry",
      beacon: (_url, payload): boolean => { sent.push(payload); return true; },
      url: "https://centipede.austinwagner.org/",
      userAgent: "Test/1",
      startedAtMs: 0,
      wallClock: (): string => "2026-12-06T13:00:00.000Z",
    });
    const snap = makeSnap();
    tel.recordError(100, "window.error", "boom", snap);
    tel.recordFault(200, "BARK_TEXTURE_FAILED", snap);
    tel.recordContextLost(300, snap);
    tel.recordContextRestored(400, snap);
    expect(tel.summary().errors).toBe(2);
    expect(tel.summary().contextLosses).toBe(1);
    expect(store.load()?.reason).toBe(TelemetryReason.WebglContextLost);

    // pagehide sends beacon without overwriting localStorage's latest anomaly
    tel.onPagehide(500, snap);
    expect(store.load()?.reason).toBe(TelemetryReason.WebglContextLost);
    expect(sent).toHaveLength(4);
    const pagehideEnv = parseEnvelope(sent[3] ?? "{}");
    expect(pagehideEnv.get("event_type")).toBe(TELEMETRY_EVENT_TYPE);
    expect(pagehideEnv.get("session_id")).toBe(TEST_SESSION_ID);
    expect(decodeTelemetryReport(JSON.stringify(pagehideEnv.get("payload"))).reason).toBe(TelemetryReason.Pagehide);

    // Inspection handle works with default and explicit reasons, latestSaved, and clear
    const h = tel.handle(() => 600, () => snap);
    expect(h.report().reason).toBe(TelemetryReason.Manual);
    expect(h.report(TelemetryReason.StuckButton).reason).toBe(TelemetryReason.StuckButton);
    expect(h.latestSaved()?.reason).toBe(TelemetryReason.WebglContextLost);
    h.clear();
    expect(h.latestSaved()).toBeNull();

    // Collector without endpoint does not send beacon on pagehide
    const noEnd = new Telemetry({
      store, sessionId: TEST_SESSION_ID, endpoint: null, beacon: (): boolean => { sent.push("unexpected"); return true; },
      url: "https://centipede.austinwagner.org/", userAgent: "Test/1", startedAtMs: 0, wallClock: (): string => "2026-12-06T13:00:00.000Z",
    });
    noEnd.onPagehide(700, snap);
    expect(sent).toHaveLength(4);
    expect(tel.buildReport(TelemetryReason.Manual, 700, snap).events.map(e => e.kind)).toStrictEqual([
      TelemetryEventKind.Error, TelemetryEventKind.Fault, TelemetryEventKind.WebglContextLost, TelemetryEventKind.WebglContextRestored,
    ]);

    // wireTelemetryErrors handles ErrorEvent-like and PromiseRejectionEvent-like events plus plain fallback Events
    const target = new EventTarget();
    const ac = new AbortController();
    let clock = 1000;
    wireTelemetryErrors(target, noEnd, (): number => clock, (): TelemetrySnapshot => snap, ac.signal);
    const errWithMsg = Object.assign(new Event("error"), { message: "boom-msg" });
    const rejWithReason = Object.assign(new Event("unhandledrejection"), { reason: "boom-reason" });
    target.dispatchEvent(errWithMsg);
    clock += 100;
    target.dispatchEvent(new Event("error"));
    clock += 100;
    target.dispatchEvent(rejWithReason);
    clock += 100;
    target.dispatchEvent(new Event("unhandledrejection"));
    expect(noEnd.summary().errors).toBe(4);
    expect(noEnd.buildReport(TelemetryReason.Manual, clock, snap).events.map(e => e.message)).toStrictEqual([
      "window.error: boom-msg",
      "window.error: unknown error",
      "unhandledrejection: boom-reason",
      "unhandledrejection: unknown rejection",
    ]);
    ac.abort();
  });
});
