/**
 * Strict persistence and JSON codec for live centipede telemetry reports: encodes and validates
 * reproducible diagnostic bundles (pose, camera, controls, stats, recent frame ring, and anomaly
 * events) stored in localStorage under TELEMETRY_STORE_KEY or sent via navigator.sendBeacon.
 */
import { SurfaceKind } from "./surface.js";

export const TELEMETRY_STORE_KEY = "centipede.telemetry.v1";
export const TELEMETRY_SCHEMA = 1;
export const PRODUCTION_ORIGIN = "https://centipede.austinwagner.org";
export const DEFAULT_TELEMETRY_ENDPOINT = "https://search.austinwagner.org/api/telemetry";
export const TELEMETRY_EVENT_TYPE = "centipede_telemetry";
export const BEACON_MAX_BYTES = 15 * 1024;
export const BEACON_MAX_FRAMES = 40;
export const BEACON_MAX_EVENTS = 20;
const BEACON_MAX_MESSAGE_CHARS = 160;

/** Why a diagnostic report was generated. */
export enum TelemetryReason {
  StuckButton = "stuck_button",
  ErrorBurst = "error_burst",
  SpikeBurst = "spike_burst",
  AutoStuck = "auto_stuck",
  ClipBurst = "clip_burst",
  WebglContextLost = "webgl_context_lost",
  Fault = "fault",
  Pagehide = "pagehide",
  Manual = "manual",
}

/** What a discrete ring-buffer event records. */
export enum TelemetryEventKind {
  Spike = "spike",
  Error = "error",
  Fault = "fault",
  AutoStuck = "auto_stuck",
  StuckButton = "stuck_button",
  ClipBurst = "clip_burst",
  WebglContextLost = "webgl_context_lost",
  WebglContextRestored = "webgl_context_restored",
}

/** Per-phase frame timings in milliseconds. */
export interface FrameTimings {
  readonly frameMs: number;
  readonly bugMs: number;
  readonly chunkMs: number;
  readonly treeMs: number;
  readonly renderMs: number;
}

/** One ring-buffer frame snapshot for reproducing a spike or stuck state. */
export interface FrameSample extends FrameTimings {
  readonly tMs: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly heading: number;
  readonly planted: number;
  readonly missedFootholds: number;
  readonly legInSurface: number;
  readonly bellyClip: number;
  readonly stretchOver: number;
  readonly climbing: boolean;
}

/** One logged spike, stuck transition, clip burst, context loss, or runtime error. */
export interface TelemetryEvent extends FrameTimings {
  readonly atMs: number;
  readonly kind: TelemetryEventKind;
  readonly message: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly planted: number;
}

/** Reproducible head pose and surface normal. */
export interface TelemetryPose {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly heading: number;
  readonly nx: number;
  readonly ny: number;
  readonly nz: number;
  readonly kind: SurfaceKind;
  readonly climbing: boolean;
}

/** Reproducible camera orbit angles and arm distance. */
export interface TelemetryCamera {
  readonly az: number;
  readonly el: number;
  readonly dist: number;
}

/** Reproducible player/autopilot control state. */
export interface TelemetryControls {
  readonly auto: boolean;
  readonly dash: boolean;
  readonly rear: boolean;
  readonly driveX: number;
  readonly driveY: number;
  readonly driveMag: number;
}

/** Cumulative locomotion and collision counters at report time. */
export interface TelemetryStats {
  readonly frames: number;
  readonly planted: number;
  readonly missedFootholds: number;
  readonly forcedSteps: number;
  readonly legInSurface: number;
  readonly bellyClip: number;
  readonly stretchOver: number;
  readonly contacts: number;
  readonly selfContacts: number;
  readonly wallContacts: number;
  readonly wraps: number;
}

/** Session-wide telemetry rollup. */
export interface TelemetrySummary {
  readonly frames: number;
  readonly spikesOver33ms: number;
  readonly spikesOver50ms: number;
  readonly spikesOver100ms: number;
  readonly maxFrameMs: number;
  readonly errors: number;
  readonly contextLosses: number;
  readonly stuckAlerts: number;
  readonly clipBursts: number;
  readonly lastReason: TelemetryReason | null;
}

/** Complete reproducible telemetry report written to storage and optionally beaconed. */
export interface TelemetryReport {
  readonly schema: 1;
  readonly reason: TelemetryReason;
  readonly at: string;
  readonly uptimeMs: number;
  readonly url: string;
  readonly userAgent: string;
  readonly pose: TelemetryPose;
  readonly camera: TelemetryCamera;
  readonly controls: TelemetryControls;
  readonly stats: TelemetryStats;
  readonly summary: TelemetrySummary;
  readonly recentFrames: readonly FrameSample[];
  readonly events: readonly TelemetryEvent[];
}

/** Persistence boundary for the latest telemetry report. */
export interface TelemetryStore {
  load(): TelemetryReport | null;
  save(report: TelemetryReport): void;
  clear(): void;
}

/**
 * Validate an explicit telemetry beacon endpoint URL.
 *
 * Args:
 *   raw (string): candidate endpoint URL.
 *
 * Returns:
 *   string: normalized http(s) URL.
 *
 * Raises:
 *   Error: TELEMETRY_ENDPOINT_INVALID when raw is not a valid http or https URL.
 */
export function parseTelemetryEndpoint(raw: string): string {
  if (!URL.canParse(raw)) throw new Error(`TELEMETRY_ENDPOINT_INVALID: "${raw}" is not a valid URL`);
  const parsed = new URL(raw);
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error(`TELEMETRY_ENDPOINT_INVALID: "${raw}" must use http or https`);
  }
  return parsed.href;
}

/**
 * Resolve the active telemetry beacon endpoint from the page origin and optional query override.
 * Production origin defaults to Corvis's public beacon sink; localhost/test origins stay off unless
 * `?telemetryEndpoint=<url>` is passed, and `?telemetryEndpoint=off` disables delivery everywhere.
 */
export function resolveTelemetryEndpoint(origin: string, rawParam: string | null): string | null {
  if (rawParam === null) return origin === PRODUCTION_ORIGIN ? DEFAULT_TELEMETRY_ENDPOINT : null;
  if (rawParam === "off") return null;
  return parseTelemetryEndpoint(rawParam);
}

/** Random-bytes provider subset of Web Crypto used to generate per-page-load hex session IDs. */
export interface RandomBytesSource {
  getRandomValues(array: Uint8Array): Uint8Array;
}

/** Generate one random 32-char lowercase hex session ID matching Corvis portal_telemetry validation. */
export function generateSessionId(cryptoObj: RandomBytesSource): string {
  const bytes = new Uint8Array(16);
  cryptoObj.getRandomValues(bytes);
  let hex = "";
  for (const byte of bytes) hex += byte.toString(16).padStart(2, "0");
  return hex;
}

const round3 = (n: number): number => Math.round(n * 1000) / 1000;

function compactFrame(f: FrameSample): FrameSample {
  return {
    tMs: round3(f.tMs), frameMs: round3(f.frameMs), bugMs: round3(f.bugMs),
    chunkMs: round3(f.chunkMs), treeMs: round3(f.treeMs), renderMs: round3(f.renderMs),
    x: round3(f.x), y: round3(f.y), z: round3(f.z), heading: round3(f.heading),
    planted: f.planted, missedFootholds: f.missedFootholds, legInSurface: f.legInSurface,
    bellyClip: round3(f.bellyClip), stretchOver: f.stretchOver, climbing: f.climbing,
  };
}

function compactEvent(e: TelemetryEvent): TelemetryEvent {
  return {
    atMs: round3(e.atMs), kind: e.kind, message: e.message.slice(0, BEACON_MAX_MESSAGE_CHARS),
    frameMs: round3(e.frameMs), bugMs: round3(e.bugMs), chunkMs: round3(e.chunkMs),
    treeMs: round3(e.treeMs), renderMs: round3(e.renderMs),
    x: round3(e.x), y: round3(e.y), z: round3(e.z), planted: e.planted,
  };
}

function compactReport(
  r: TelemetryReport,
  recentFrames: readonly FrameSample[],
  events: readonly TelemetryEvent[],
): TelemetryReport {
  return {
    schema: r.schema, reason: r.reason, at: r.at, uptimeMs: round3(r.uptimeMs),
    url: r.url, userAgent: r.userAgent,
    pose: {
      x: round3(r.pose.x), y: round3(r.pose.y), z: round3(r.pose.z), heading: round3(r.pose.heading),
      nx: round3(r.pose.nx), ny: round3(r.pose.ny), nz: round3(r.pose.nz),
      kind: r.pose.kind, climbing: r.pose.climbing,
    },
    camera: { az: round3(r.camera.az), el: round3(r.camera.el), dist: round3(r.camera.dist) },
    controls: {
      auto: r.controls.auto, dash: r.controls.dash, rear: r.controls.rear,
      driveX: round3(r.controls.driveX), driveY: round3(r.controls.driveY), driveMag: round3(r.controls.driveMag),
    },
    stats: { ...r.stats, bellyClip: round3(r.stats.bellyClip) },
    summary: { ...r.summary, maxFrameMs: round3(r.summary.maxFrameMs) },
    recentFrames, events,
  };
}

const UTF8_ENCODER = new TextEncoder();

/**
 * Encode a telemetry report into Corvis's POST /public/telemetry JSON envelope, compacting and
 * trimming older frames/events if needed so the serialized UTF-8 payload stays within maxBytes.
 */
export function encodeBeaconEnvelope(
  sessionId: string,
  report: TelemetryReport,
  maxBytes: number = BEACON_MAX_BYTES,
): string {
  let frames = report.recentFrames.slice(-BEACON_MAX_FRAMES).map(compactFrame);
  let events = report.events.slice(-BEACON_MAX_EVENTS).map(compactEvent);
  const pack = (): string => JSON.stringify({
    event_type: TELEMETRY_EVENT_TYPE,
    session_id: sessionId,
    payload: compactReport(report, frames, events),
  });
  let encoded = pack();
  while (UTF8_ENCODER.encode(encoded).length > maxBytes && (frames.length > 0 || events.length > 0)) {
    if (frames.length > 0) frames = frames.slice(Math.ceil(frames.length / 2));
    else events = events.slice(Math.ceil(events.length / 2));
    encoded = pack();
  }
  return encoded;
}

/** Encode a telemetry report as JSON. */
export const encodeTelemetryReport = (report: TelemetryReport): string => JSON.stringify(report);

function requireObject(raw: unknown, label: string): Map<string, unknown> {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    throw new TypeError(`STORED_TELEMETRY_NOT_OBJECT: ${label} is not a JSON object`);
  }
  return new Map(Object.entries(raw));
}

function rejectExtra(map: Map<string, unknown>, label: string): void {
  const extra = [...map.keys()];
  if (extra.length > 0) throw new TypeError(`STORED_TELEMETRY_UNKNOWN: ${label} names ${extra.join(", ")}`);
}

function requireNum(map: Map<string, unknown>, key: string, label: string): number {
  const v = map.get(key);
  if (typeof v !== "number" || !Number.isFinite(v)) {
    throw new TypeError(`STORED_TELEMETRY_INVALID: ${label}.${key} is ${JSON.stringify(v)}`);
  }
  map.delete(key);
  return v;
}

function requireInt(map: Map<string, unknown>, key: string, label: string): number {
  const v = requireNum(map, key, label);
  if (!Number.isInteger(v) || v < 0) {
    throw new TypeError(`STORED_TELEMETRY_INVALID: ${label}.${key} must be a non-negative integer`);
  }
  return v;
}

function requireBool(map: Map<string, unknown>, key: string, label: string): boolean {
  const v = map.get(key);
  if (typeof v !== "boolean") {
    throw new TypeError(`STORED_TELEMETRY_INVALID: ${label}.${key} is ${JSON.stringify(v)}`);
  }
  map.delete(key);
  return v;
}

function requireStr(map: Map<string, unknown>, key: string, label: string): string {
  const v = map.get(key);
  if (typeof v !== "string") {
    throw new TypeError(`STORED_TELEMETRY_INVALID: ${label}.${key} is ${JSON.stringify(v)}`);
  }
  map.delete(key);
  return v;
}

function requireReason(v: unknown, label: string): TelemetryReason {
  for (const r of Object.values(TelemetryReason)) if (r === v) return r;
  throw new TypeError(`STORED_TELEMETRY_INVALID: ${label} is ${JSON.stringify(v)}`);
}

function requireEventKind(v: unknown, label: string): TelemetryEventKind {
  for (const k of Object.values(TelemetryEventKind)) if (k === v) return k;
  throw new TypeError(`STORED_TELEMETRY_INVALID: ${label} is ${JSON.stringify(v)}`);
}

function requireSurfaceKind(v: unknown, label: string): SurfaceKind {
  for (const s of Object.values(SurfaceKind)) if (s === v) return s;
  throw new TypeError(`STORED_TELEMETRY_INVALID: ${label} is ${JSON.stringify(v)}`);
}

function decodePose(raw: unknown): TelemetryPose {
  const m = requireObject(raw, "pose");
  const kindVal = m.get("kind");
  m.delete("kind");
  const out: TelemetryPose = {
    x: requireNum(m, "x", "pose"), y: requireNum(m, "y", "pose"), z: requireNum(m, "z", "pose"),
    heading: requireNum(m, "heading", "pose"),
    nx: requireNum(m, "nx", "pose"), ny: requireNum(m, "ny", "pose"), nz: requireNum(m, "nz", "pose"),
    kind: requireSurfaceKind(kindVal, "pose.kind"),
    climbing: requireBool(m, "climbing", "pose"),
  };
  rejectExtra(m, "pose");
  return out;
}

function decodeCamera(raw: unknown): TelemetryCamera {
  const m = requireObject(raw, "camera");
  const out: TelemetryCamera = {
    az: requireNum(m, "az", "camera"), el: requireNum(m, "el", "camera"), dist: requireNum(m, "dist", "camera"),
  };
  rejectExtra(m, "camera");
  return out;
}

function decodeControls(raw: unknown): TelemetryControls {
  const m = requireObject(raw, "controls");
  const out: TelemetryControls = {
    auto: requireBool(m, "auto", "controls"), dash: requireBool(m, "dash", "controls"),
    rear: requireBool(m, "rear", "controls"),
    driveX: requireNum(m, "driveX", "controls"), driveY: requireNum(m, "driveY", "controls"),
    driveMag: requireNum(m, "driveMag", "controls"),
  };
  rejectExtra(m, "controls");
  return out;
}

function decodeStats(raw: unknown): TelemetryStats {
  const m = requireObject(raw, "stats");
  const out: TelemetryStats = {
    frames: requireInt(m, "frames", "stats"), planted: requireInt(m, "planted", "stats"),
    missedFootholds: requireInt(m, "missedFootholds", "stats"), forcedSteps: requireInt(m, "forcedSteps", "stats"),
    legInSurface: requireInt(m, "legInSurface", "stats"), bellyClip: requireNum(m, "bellyClip", "stats"),
    stretchOver: requireInt(m, "stretchOver", "stats"), contacts: requireInt(m, "contacts", "stats"),
    selfContacts: requireInt(m, "selfContacts", "stats"), wallContacts: requireInt(m, "wallContacts", "stats"),
    wraps: requireInt(m, "wraps", "stats"),
  };
  rejectExtra(m, "stats");
  return out;
}

function decodeSummary(raw: unknown): TelemetrySummary {
  const m = requireObject(raw, "summary");
  const lastVal = m.get("lastReason");
  m.delete("lastReason");
  const lastReason = lastVal === null ? null : requireReason(lastVal, "summary.lastReason");
  const out: TelemetrySummary = {
    frames: requireInt(m, "frames", "summary"),
    spikesOver33ms: requireInt(m, "spikesOver33ms", "summary"),
    spikesOver50ms: requireInt(m, "spikesOver50ms", "summary"),
    spikesOver100ms: requireInt(m, "spikesOver100ms", "summary"),
    maxFrameMs: requireNum(m, "maxFrameMs", "summary"),
    errors: requireInt(m, "errors", "summary"),
    contextLosses: requireInt(m, "contextLosses", "summary"),
    stuckAlerts: requireInt(m, "stuckAlerts", "summary"),
    clipBursts: requireInt(m, "clipBursts", "summary"),
    lastReason,
  };
  rejectExtra(m, "summary");
  return out;
}

function decodeFrame(raw: unknown, idx: number): FrameSample {
  const label = `recentFrames[${String(idx)}]`;
  const m = requireObject(raw, label);
  const out: FrameSample = {
    tMs: requireNum(m, "tMs", label),
    frameMs: requireNum(m, "frameMs", label), bugMs: requireNum(m, "bugMs", label),
    chunkMs: requireNum(m, "chunkMs", label), treeMs: requireNum(m, "treeMs", label),
    renderMs: requireNum(m, "renderMs", label),
    x: requireNum(m, "x", label), y: requireNum(m, "y", label), z: requireNum(m, "z", label),
    heading: requireNum(m, "heading", label),
    planted: requireInt(m, "planted", label), missedFootholds: requireInt(m, "missedFootholds", label),
    legInSurface: requireInt(m, "legInSurface", label), bellyClip: requireNum(m, "bellyClip", label),
    stretchOver: requireInt(m, "stretchOver", label), climbing: requireBool(m, "climbing", label),
  };
  rejectExtra(m, label);
  return out;
}

function decodeEvent(raw: unknown, idx: number): TelemetryEvent {
  const label = `events[${String(idx)}]`;
  const m = requireObject(raw, label);
  const kindVal = m.get("kind");
  m.delete("kind");
  const out: TelemetryEvent = {
    atMs: requireNum(m, "atMs", label),
    kind: requireEventKind(kindVal, `${label}.kind`),
    message: requireStr(m, "message", label),
    frameMs: requireNum(m, "frameMs", label), bugMs: requireNum(m, "bugMs", label),
    chunkMs: requireNum(m, "chunkMs", label), treeMs: requireNum(m, "treeMs", label),
    renderMs: requireNum(m, "renderMs", label),
    x: requireNum(m, "x", label), y: requireNum(m, "y", label), z: requireNum(m, "z", label),
    planted: requireInt(m, "planted", label),
  };
  rejectExtra(m, label);
  return out;
}

/**
 * Decode a stored telemetry report strictly.
 *
 * Raises:
 *   SyntaxError: when raw is not valid JSON.
 *   TypeError: STORED_TELEMETRY_NOT_OBJECT, STORED_TELEMETRY_INVALID, or STORED_TELEMETRY_UNKNOWN.
 */
export function decodeTelemetryReport(raw: string): TelemetryReport {
  const m = requireObject(JSON.parse(raw), "report");
  const schema = requireInt(m, "schema", "report");
  if (schema !== TELEMETRY_SCHEMA) throw new TypeError(`STORED_TELEMETRY_INVALID: report.schema is ${String(schema)}`);
  const reasonVal = m.get("reason");
  m.delete("reason");
  const framesRaw = m.get("recentFrames");
  m.delete("recentFrames");
  if (!Array.isArray(framesRaw)) throw new TypeError("STORED_TELEMETRY_INVALID: report.recentFrames is not an array");
  const eventsRaw = m.get("events");
  m.delete("events");
  if (!Array.isArray(eventsRaw)) throw new TypeError("STORED_TELEMETRY_INVALID: report.events is not an array");
  const poseRaw = m.get("pose"); m.delete("pose");
  const cameraRaw = m.get("camera"); m.delete("camera");
  const controlsRaw = m.get("controls"); m.delete("controls");
  const statsRaw = m.get("stats"); m.delete("stats");
  const summaryRaw = m.get("summary"); m.delete("summary");
  const out: TelemetryReport = {
    schema: 1,
    reason: requireReason(reasonVal, "report.reason"),
    at: requireStr(m, "at", "report"),
    uptimeMs: requireNum(m, "uptimeMs", "report"),
    url: requireStr(m, "url", "report"),
    userAgent: requireStr(m, "userAgent", "report"),
    pose: decodePose(poseRaw),
    camera: decodeCamera(cameraRaw),
    controls: decodeControls(controlsRaw),
    stats: decodeStats(statsRaw),
    summary: decodeSummary(summaryRaw),
    recentFrames: framesRaw.map((f, i) => decodeFrame(f, i)),
    events: eventsRaw.map((e, i) => decodeEvent(e, i)),
  };
  rejectExtra(m, "report");
  return out;
}

/** Telemetry report persistence backed by a browser Storage (localStorage). */
export class BrowserTelemetryStore implements TelemetryStore {
  private readonly storage: Storage;

  constructor(storage: Storage) { this.storage = storage; }

  load(): TelemetryReport | null {
    const raw = this.storage.getItem(TELEMETRY_STORE_KEY);
    return raw === null ? null : decodeTelemetryReport(raw);
  }

  save(report: TelemetryReport): void {
    this.storage.setItem(TELEMETRY_STORE_KEY, encodeTelemetryReport(report));
  }

  clear(): void { this.storage.removeItem(TELEMETRY_STORE_KEY); }
}
