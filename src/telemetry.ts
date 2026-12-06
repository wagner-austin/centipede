/**
 * Live lightweight telemetry collector: records a zero-allocation ring buffer of recent frames,
 * detects frame-spike bursts, sustained stuck states, clipping bursts, WebGL context losses, and
 * runtime errors automatically, and builds reproducible diagnostic bundles for the "Stuck?" button,
 * localStorage persistence, `?telemetry` HUD inspection, and optional navigator.sendBeacon delivery.
 */
import {
  TelemetryEventKind,
  TelemetryReason,
  encodeBeaconEnvelope,
  type FrameSample,
  type FrameTimings,
  type TelemetryCamera,
  type TelemetryControls,
  type TelemetryEvent,
  type TelemetryPose,
  type TelemetryReport,
  type TelemetryStats,
  type TelemetryStore,
  type TelemetrySummary,
} from "./telemetry-store.js";
import { held } from "./util.js";

export const FRAME_RING_SIZE = 120;
export const EVENT_RING_SIZE = 60;
export const SPIKE_MS = 33;
export const BURST_SPIKE_MS = 50;
export const SEVERE_SPIKE_MS = 100;
export const SPIKE_BURST_COUNT = 5;
export const ANOMALY_WINDOW_MS = 5000;
export const AUTO_STUCK_ZERO_FRAMES = 20;
export const AUTO_STUCK_WINDOW_MS = 2000;
export const AUTO_STUCK_MIN_MOVE = 0.5;
export const CLIP_BURST_LEGS = 5;
export const REPORT_COOLDOWN_MS = 10_000;

/** Live state read once per frame or on demand when building a report. */
export interface TelemetrySnapshot {
  readonly pose: TelemetryPose;
  readonly camera: TelemetryCamera;
  readonly controls: TelemetryControls;
  readonly stats: TelemetryStats;
}

/** Fire-and-forget beacon transport (navigator.sendBeacon in production). */
export interface TelemetryBeacon {
  (endpoint: string, payload: string): boolean;
}

/** Public browser inspection handle exposed as window.__centipedeTelemetry. */
export interface TelemetryHandle {
  readonly report: (reason?: TelemetryReason) => TelemetryReport;
  readonly latestSaved: () => TelemetryReport | null;
  readonly clear: () => void;
}

declare global {
  interface Window {
    __centipedeTelemetry?: TelemetryHandle;
  }
}

/** Configuration for a Telemetry collector. */
export interface TelemetryDeps {
  readonly store: TelemetryStore;
  readonly sessionId: string;
  readonly endpoint: string | null;
  readonly beacon: TelemetryBeacon;
  readonly url: string;
  readonly userAgent: string;
  readonly startedAtMs: number;
  readonly wallClock: () => string;
}

interface MutableFrameSlot {
  tMs: number;
  frameMs: number;
  bugMs: number;
  chunkMs: number;
  treeMs: number;
  renderMs: number;
  x: number;
  y: number;
  z: number;
  heading: number;
  planted: number;
  missedFootholds: number;
  legInSurface: number;
  bellyClip: number;
  stretchOver: number;
  climbing: boolean;
}

const emptySlot = (): MutableFrameSlot => ({
  tMs: 0, frameMs: 0, bugMs: 0, chunkMs: 0, treeMs: 0, renderMs: 0,
  x: 0, y: 0, z: 0, heading: 0, planted: 0, missedFootholds: 0,
  legInSurface: 0, bellyClip: 0, stretchOver: 0, climbing: false,
});

const ZERO_TIMINGS: FrameTimings = { frameMs: 0, bugMs: 0, chunkMs: 0, treeMs: 0, renderMs: 0 };

export class Telemetry {
  private readonly deps: TelemetryDeps;
  private readonly frameRing: MutableFrameSlot[] = Array.from({ length: FRAME_RING_SIZE }, emptySlot);
  private frameHead = 0;
  private frameCount = 0;
  private readonly events: TelemetryEvent[] = [];
  private readonly burstTimes: number[] = [];
  private readonly lastReportByReason = new Map<TelemetryReason, number>();

  private totalFrames = 0;
  private spikesOver33ms = 0;
  private spikesOver50ms = 0;
  private spikesOver100ms = 0;
  private maxFrameMs = 0;
  private errors = 0;
  private contextLosses = 0;
  private stuckAlerts = 0;
  private clipBursts = 0;
  private lastReason: TelemetryReason | null = null;

  private zeroPlantedStreak = 0;
  private drivenAnchorMs = -1;
  private drivenAnchorX = 0;
  private drivenAnchorY = 0;
  private drivenAnchorZ = 0;
  private prevLegInSurface = 0;
  private prevBellyClip = 0;
  private lastPlanted = 28;
  private lastX = 0;
  private lastY = 0;
  private lastZ = 0;

  constructor(deps: TelemetryDeps) {
    this.deps = deps;
  }

  /** Current session summary counters. */
  summary(): TelemetrySummary {
    return {
      frames: this.totalFrames,
      spikesOver33ms: this.spikesOver33ms,
      spikesOver50ms: this.spikesOver50ms,
      spikesOver100ms: this.spikesOver100ms,
      maxFrameMs: this.maxFrameMs,
      errors: this.errors,
      contextLosses: this.contextLosses,
      stuckAlerts: this.stuckAlerts,
      clipBursts: this.clipBursts,
      lastReason: this.lastReason,
    };
  }

  /** Compact one-line status string for the `?telemetry` on-screen readout. */
  hudText(): string {
    const tail = this.lastReason === null ? "ok" : this.lastReason;
    return `max ${this.maxFrameMs.toFixed(1)}ms | spikes ${this.spikesOver33ms} | err ${this.errors} | legs ${this.lastPlanted}/28 | (${this.lastX.toFixed(1)},${this.lastY.toFixed(1)},${this.lastZ.toFixed(1)}) | ${tail}`;
  }

  /**
   * Record one completed animation frame into the pre-allocated ring buffer and run automatic
   * anomaly detection (spike bursts, sustained stuck states, and clipping bursts).
   *
   * Args:
   *   nowMs (number): monotonic clock in milliseconds.
   *   timings (FrameTimings): measured phase timings for this frame.
   *   snap (TelemetrySnapshot): live simulation state snapshot.
   */
  recordFrame(nowMs: number, timings: FrameTimings, snap: TelemetrySnapshot): void {
    const { pose, controls, stats } = snap;
    const slot = held(this.frameRing[this.frameHead], this.frameHead, FRAME_RING_SIZE);
    slot.tMs = nowMs - this.deps.startedAtMs;
    slot.frameMs = timings.frameMs;
    slot.bugMs = timings.bugMs;
    slot.chunkMs = timings.chunkMs;
    slot.treeMs = timings.treeMs;
    slot.renderMs = timings.renderMs;
    slot.x = pose.x; slot.y = pose.y; slot.z = pose.z; slot.heading = pose.heading;
    slot.planted = stats.planted;
    slot.missedFootholds = stats.missedFootholds;
    slot.legInSurface = stats.legInSurface;
    slot.bellyClip = stats.bellyClip;
    slot.stretchOver = stats.stretchOver;
    slot.climbing = pose.climbing;
    this.frameHead = (this.frameHead + 1) % FRAME_RING_SIZE;
    if (this.frameCount < FRAME_RING_SIZE) this.frameCount++;

    this.totalFrames++;
    if (timings.frameMs > this.maxFrameMs) this.maxFrameMs = timings.frameMs;
    this.lastPlanted = stats.planted;
    this.lastX = pose.x; this.lastY = pose.y; this.lastZ = pose.z;

    if (timings.frameMs > SPIKE_MS) {
      this.spikesOver33ms++;
      this.pushEvent(nowMs, TelemetryEventKind.Spike, `frame ${timings.frameMs.toFixed(1)}ms (bug=${timings.bugMs.toFixed(1)} chunk=${timings.chunkMs.toFixed(1)} tree=${timings.treeMs.toFixed(1)} render=${timings.renderMs.toFixed(1)})`, timings, snap);
    }
    if (timings.frameMs > BURST_SPIKE_MS) {
      this.spikesOver50ms++;
      this.burstTimes.push(nowMs);
      while (this.burstTimes.length > 0 && nowMs - held(this.burstTimes[0], 0, this.burstTimes.length) > ANOMALY_WINDOW_MS) {
        this.burstTimes.shift();
      }
      if (timings.frameMs > SEVERE_SPIKE_MS) this.spikesOver100ms++;
      if (timings.frameMs > SEVERE_SPIKE_MS || this.burstTimes.length >= SPIKE_BURST_COUNT) {
        this.autoFlush(TelemetryReason.SpikeBurst, nowMs, snap);
      }
    }

    const driven = !controls.auto && controls.driveMag > 0.25;
    if (driven) {
      if (stats.planted === 0) this.zeroPlantedStreak++;
      else this.zeroPlantedStreak = 0;
      if (this.drivenAnchorMs < 0) {
        this.drivenAnchorMs = nowMs;
        this.drivenAnchorX = pose.x; this.drivenAnchorY = pose.y; this.drivenAnchorZ = pose.z;
      } else if (nowMs - this.drivenAnchorMs >= AUTO_STUCK_WINDOW_MS) {
        const moved = Math.hypot(pose.x - this.drivenAnchorX, pose.y - this.drivenAnchorY, pose.z - this.drivenAnchorZ);
        if (moved < AUTO_STUCK_MIN_MOVE) {
          this.triggerAutoStuck(nowMs, `driven ${(nowMs - this.drivenAnchorMs).toFixed(0)}ms moved ${moved.toFixed(2)}`, timings, snap);
        }
        this.drivenAnchorMs = nowMs;
        this.drivenAnchorX = pose.x; this.drivenAnchorY = pose.y; this.drivenAnchorZ = pose.z;
      }
      if (this.zeroPlantedStreak === AUTO_STUCK_ZERO_FRAMES) {
        this.triggerAutoStuck(nowMs, `planted=0 for ${AUTO_STUCK_ZERO_FRAMES} driven frames`, timings, snap);
      }
    } else {
      this.zeroPlantedStreak = 0;
      this.drivenAnchorMs = -1;
    }

    const legDelta = stats.legInSurface - this.prevLegInSurface;
    const bellyDelta = stats.bellyClip - this.prevBellyClip;
    this.prevLegInSurface = stats.legInSurface;
    this.prevBellyClip = stats.bellyClip;
    if (legDelta >= CLIP_BURST_LEGS || bellyDelta > 1e-4) {
      this.clipBursts++;
      this.pushEvent(nowMs, TelemetryEventKind.ClipBurst, `legInSurface +${legDelta}, bellyClip +${bellyDelta.toFixed(3)}`, timings, snap);
      this.autoFlush(TelemetryReason.ClipBurst, nowMs, snap);
    }
  }

  /** Record an uncaught browser error or unhandled promise rejection and flush a rate-limited report. */
  recordError(nowMs: number, source: string, message: string, snap: TelemetrySnapshot): void {
    this.errors++;
    this.pushEvent(nowMs, TelemetryEventKind.Error, `${source}: ${message}`, ZERO_TIMINGS, snap);
    this.autoFlush(TelemetryReason.ErrorBurst, nowMs, snap);
  }

  /** Record a page-level fault (e.g. bark texture load failure) and flush immediately. */
  recordFault(nowMs: number, message: string, snap: TelemetrySnapshot): TelemetryReport {
    this.errors++;
    this.pushEvent(nowMs, TelemetryEventKind.Fault, message, ZERO_TIMINGS, snap);
    return this.flush(TelemetryReason.Fault, nowMs, snap, true);
  }

  /** Record a WebGL context loss and flush immediately. */
  recordContextLost(nowMs: number, snap: TelemetrySnapshot): TelemetryReport {
    this.contextLosses++;
    this.pushEvent(nowMs, TelemetryEventKind.WebglContextLost, "webglcontextlost", ZERO_TIMINGS, snap);
    return this.flush(TelemetryReason.WebglContextLost, nowMs, snap, true);
  }

  /** Record a WebGL context restore event into the event ring. */
  recordContextRestored(nowMs: number, snap: TelemetrySnapshot): void {
    this.pushEvent(nowMs, TelemetryEventKind.WebglContextRestored, "webglcontextrestored", ZERO_TIMINGS, snap);
  }

  /** Record an explicit operator/player "Stuck?" click and flush immediately before resetting to spawn. */
  reportStuck(nowMs: number, snap: TelemetrySnapshot): TelemetryReport {
    this.stuckAlerts++;
    this.pushEvent(nowMs, TelemetryEventKind.StuckButton, "player clicked Stuck? reset", ZERO_TIMINGS, snap);
    this.zeroPlantedStreak = 0;
    this.drivenAnchorMs = -1;
    return this.flush(TelemetryReason.StuckButton, nowMs, snap, true);
  }

  /** Send a pagehide summary beacon when an endpoint is configured without clobbering saved local anomalies. */
  onPagehide(nowMs: number, snap: TelemetrySnapshot): void {
    if (this.deps.endpoint !== null) this.flush(TelemetryReason.Pagehide, nowMs, snap, false);
  }

  /** Build an immutable reproducible report snapshot from the current ring buffers. */
  buildReport(reason: TelemetryReason, nowMs: number, snap: TelemetrySnapshot): TelemetryReport {
    const recentFrames: FrameSample[] = [];
    const start = this.frameCount < FRAME_RING_SIZE ? 0 : this.frameHead;
    for (let k = 0; k < this.frameCount; k++) {
      const idx = (start + k) % FRAME_RING_SIZE;
      const s = held(this.frameRing[idx], idx, FRAME_RING_SIZE);
      recentFrames.push({ ...s });
    }
    return {
      schema: 1,
      reason,
      at: this.deps.wallClock(),
      uptimeMs: Math.max(0, nowMs - this.deps.startedAtMs),
      url: this.deps.url,
      userAgent: this.deps.userAgent,
      pose: { ...snap.pose },
      camera: { ...snap.camera },
      controls: { ...snap.controls },
      stats: { ...snap.stats },
      summary: this.summary(),
      recentFrames,
      events: [...this.events],
    };
  }

  /** Create the public window.__centipedeTelemetry inspection handle. */
  handle(nowMs: () => number, snapshot: () => TelemetrySnapshot): TelemetryHandle {
    return {
      report: (reason: TelemetryReason = TelemetryReason.Manual): TelemetryReport => this.buildReport(reason, nowMs(), snapshot()),
      latestSaved: (): TelemetryReport | null => this.deps.store.load(),
      clear: (): void => { this.deps.store.clear(); },
    };
  }

  private triggerAutoStuck(nowMs: number, message: string, timings: FrameTimings, snap: TelemetrySnapshot): void {
    this.stuckAlerts++;
    this.pushEvent(nowMs, TelemetryEventKind.AutoStuck, message, timings, snap);
    this.autoFlush(TelemetryReason.AutoStuck, nowMs, snap);
  }

  private pushEvent(nowMs: number, kind: TelemetryEventKind, message: string, timings: FrameTimings, snap: TelemetrySnapshot): void {
    const ev: TelemetryEvent = {
      atMs: Math.max(0, nowMs - this.deps.startedAtMs),
      kind,
      message,
      frameMs: timings.frameMs,
      bugMs: timings.bugMs,
      chunkMs: timings.chunkMs,
      treeMs: timings.treeMs,
      renderMs: timings.renderMs,
      x: snap.pose.x,
      y: snap.pose.y,
      z: snap.pose.z,
      planted: snap.stats.planted,
    };
    if (this.events.length >= EVENT_RING_SIZE) this.events.shift();
    this.events.push(ev);
  }

  private autoFlush(reason: TelemetryReason, nowMs: number, snap: TelemetrySnapshot): void {
    const prev = this.lastReportByReason.get(reason);
    if (prev !== undefined && nowMs - prev < REPORT_COOLDOWN_MS) return;
    this.lastReportByReason.set(reason, nowMs);
    this.flush(reason, nowMs, snap, true);
  }

  private flush(reason: TelemetryReason, nowMs: number, snap: TelemetrySnapshot, persist: boolean): TelemetryReport {
    this.lastReason = reason;
    const report = this.buildReport(reason, nowMs, snap);
    if (persist) this.deps.store.save(report);
    if (this.deps.endpoint !== null) {
      this.deps.beacon(this.deps.endpoint, encodeBeaconEnvelope(this.deps.sessionId, report));
    }
    return report;
  }
}

/**
 * Subscribe a Telemetry collector to `error` and `unhandledrejection` events on `target` (window in production).
 */
export function wireTelemetryErrors(
  target: EventTarget,
  telemetry: Telemetry,
  nowMs: () => number,
  snapshot: () => TelemetrySnapshot,
  signal: AbortSignal,
): void {
  target.addEventListener("error", (e: Event): void => {
    const message = "message" in e && typeof e.message === "string" ? e.message : "unknown error";
    telemetry.recordError(nowMs(), "window.error", message, snapshot());
  }, { signal });
  target.addEventListener("unhandledrejection", (e: Event): void => {
    const reason = "reason" in e ? String(e.reason) : "unknown rejection";
    telemetry.recordError(nowMs(), "unhandledrejection", reason, snapshot());
  }, { signal });
}
