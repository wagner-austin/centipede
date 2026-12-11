/**
 * The frame loop: one tick and one render per animation frame, with the step capped so a stalled tab
 * does not leap the centipede ahead, live spike/error/stuck telemetry with a "Stuck?" spawn-reset
 * button, and optional measured frame rate and frame-time readouts on screen.
 */
import * as THREE from "three";
import { find } from "./dom.js";
import { formatErrorChain } from "./error-format.js";
import { HapticService } from "./services/HapticService.js";
import { buildHapticDeps } from "./services/production-hooks.js";
import { frameProbe, probeWarmup } from "./frame-probe.js";
import { Game } from "./game.js";
import { routeStart } from "./routes.js";
import { BrowserPoseStore, BrowserStore } from "./store.js";
import { Telemetry, wireTelemetryErrors, type TelemetrySnapshot } from "./telemetry.js";
import {
  BrowserTelemetryStore,
  generateSessionId,
  resolveTelemetryEndpoint,
} from "./telemetry-store.js";

/** The longest step one frame may take (seconds): caps sub-steps to 6 so slow frames do not spiral. */
export const MAX_STEP = 1 / 30;
const HINT_MS = 7000;
const POSE_SAVE_MS = 1000;

/** A running loop: its game, telemetry collector, frames drawn, optional readouts, and how to stop it. */
export interface Loop {
  readonly game: Game;
  readonly telemetry: Telemetry;
  readonly frames: () => number;
  readonly fps: HTMLElement | null;
  /** The frame-time probe's readout (frame-probe.ts), with `?frames=<seconds>`. */
  readonly frameTimes: HTMLElement | null;
  /** The live telemetry summary readout, with `?telemetry`. */
  readonly telemetryHud: HTMLElement | null;
  /** Draw no more frames and release the game (its input, its canvas and its GPU context); again does nothing. */
  readonly stop: () => void;
}

/**
 * Start the game on a page: build it, fade the hint after a while, wire telemetry and the "Stuck?"
 * recovery button, and draw every frame.
 *
 * Args:
 *   win (Window): the page's window; `?fps` shows the frame rate, `?frames=<seconds>` measures frame
 *     times after a warm-up, `?telemetry` shows live spike/error/stuck telemetry,
 *     `?telemetryEndpoint=<url>` enables sendBeacon delivery, and `?route=<name>` starts on a route.
 *     `?warmup=<seconds>` changes the probe's settling window; `?still` with `?frames` suspends
 *     autopilot for repeatable stationary views. The ready time is navigation-to-construction,
 *     before first-frame shader compilation and texture residency; CPU render time is not GPU time.
 *   doc (Document): the page, holding the controls index.html declares.
 *
 * Returns:
 *   Loop: the running loop.
 *
 * Raises:
 *   Error: FRAMES_INVALID when `?frames` is not a positive number of seconds; TELEMETRY_ENDPOINT_INVALID
 *     when `?telemetryEndpoint` is not an http(s) URL; ROUTE_UNKNOWN for an unknown route.
 */
export function start(win: Window, doc: Document): Loop {
  const params = new URLSearchParams(win.location.search), asked = params.get("frames");
  const seconds = asked === null ? null : Number(asked);
  if (seconds !== null && !(seconds > 0 && Number.isFinite(seconds))) throw new Error(`FRAMES_INVALID: ?frames=${String(asked)} is not a positive number of seconds`);
  const warmup = probeWarmup(params.get("warmup"));
  const endpoint = resolveTelemetryEndpoint(win.location.origin, params.get("telemetryEndpoint"));
  const hasRoute = params.has("route");
  const poseStore = new BrowserPoseStore(win.localStorage);
  const saved = hasRoute ? null : poseStore.load();
  const start = saved !== null ? { x: saved.x, z: saved.z, heading: saved.heading } : routeStart(win.location.search);
  const game = new Game({ win, doc, store: new BrowserStore(win.localStorage),
    haptics: new HapticService(buildHapticDeps(win.navigator)), preserveDrawingBuffer: false, start, assets: import.meta.env.BASE_URL });
  if (saved !== null) game.cam.setView(saved.az, saved.el, saved.dist);
  const startedAt = win.performance.now();
  const telemetry = new Telemetry({
    store: new BrowserTelemetryStore(win.localStorage),
    sessionId: generateSessionId(win.crypto),
    endpoint,
    beacon: (url: string, payload: string): boolean => win.navigator.sendBeacon(url, new Blob([payload], { type: "application/json" })),
    url: win.location.href,
    userAgent: win.navigator.userAgent,
    startedAtMs: startedAt,
    wallClock: (): string => new Date().toISOString(),
  });
  const nowMs = (): number => win.performance.now();
  const snapshot = (): TelemetrySnapshot => game.telemetrySnapshot();
  win.__centipedeTelemetry = telemetry.handle(nowMs, snapshot);
  game.onFault = (message: string): void => { telemetry.recordFault(nowMs(), message, snapshot()); };
  const hint = win.setTimeout(() => game.hideHint(), HINT_MS);
  const readout = (top: number): HTMLElement => {
    const el = doc.body.appendChild(doc.createElement("div"));
    el.style.cssText = `position:fixed;top:${top}px;left:12px;font:13px monospace;color:#fff;text-shadow:0 1px 2px #000;z-index:4`;
    return el;
  };
  const fps = params.has("fps") ? readout(40) : null;
  const probe = seconds === null ? null : frameProbe(seconds, startedAt, warmup);
  const still = probe !== null && params.has("still");
  const frameTimes = probe === null ? null : readout(60);
  if (frameTimes) frameTimes.textContent = "measuring frame times";
  if (frameTimes) frameTimes.style.whiteSpace = "pre-wrap";
  const telemetryHud = params.has("telemetry") ? readout(80) : null;
  const paintHud = (): void => { if (telemetryHud) telemetryHud.textContent = telemetry.hudText(); };
  const clock = new THREE.Clock();
  const events = new AbortController();
  const signal = events.signal;
  let drawn = 0, counted = 0, since = startedAt, lastSaved = since, next = 0, contextLost = false, faulted = false;
  const savePose = (): void => { if (!hasRoute) poseStore.save(game.savedPose()); };
  const pause = (): void => {
    probe?.interrupt();
    if (frameTimes && probe) frameTimes.textContent = probe.report();
    if (next !== 0) { win.cancelAnimationFrame(next); next = 0; }
    clock.stop();
  };
  const schedule = (): void => {
    if (!doc.hidden && !contextLost && !faulted && next === 0) next = win.requestAnimationFrame(frame);
  };
  const resume = (): void => {
    clock.start();
    counted = 0;
    since = win.performance.now();
    schedule();
  };
  const frame = (): void => {
    next = 0;
    const t0 = win.performance.now();
    const dt = Math.min(clock.getDelta(), MAX_STEP);
    try {
      if (still) game.idle = 0;
      game.tick(dt);
      game.render(dt);
    } catch (err: unknown) {
      faulted = true;
      pause();
      game.showFault(formatErrorChain(err));
      paintHud();
      return;
    }
    const now = nowMs();
    telemetry.recordFrame(now, { frameMs: now - t0, ...game.lastTimings }, snapshot());
    paintHud();
    drawn++;
    counted++;
    if (now - lastSaved >= POSE_SAVE_MS) {
      savePose();
      lastSaved = now;
    }
    if (fps && now - since >= 1000) {
      fps.textContent = `${Math.round((counted * 1000) / (now - since))} fps`;
      counted = 0; since = now;
    }
    if (probe && frameTimes) {
      const report = probe.frame(now, game.renderer.info.render, game.lastTimings);
      if (report !== null) frameTimes.textContent = report
        + `\nratio ${game.renderer.getPixelRatio()} ready ${startedAt.toFixed(0)} ms`;
    }
    schedule();
  };
  find(doc, "#stuck", HTMLButtonElement).addEventListener("click", (): void => {
    telemetry.reportStuck(nowMs(), snapshot());
    poseStore.clear();
    faulted = false;
    game.clearFault();
    game.resetToSpawn();
    paintHud();
    resume();
  }, { signal });
  wireTelemetryErrors(win, telemetry, nowMs, snapshot, signal);
  doc.addEventListener("visibilitychange", (): void => {
    if (doc.hidden) { savePose(); pause(); }
    else resume();
  }, { signal });
  win.addEventListener("pageshow", (): void => { resume(); }, { signal });
  win.addEventListener("pagehide", (): void => {
    savePose();
    telemetry.onPagehide(win.performance.now(), game.telemetrySnapshot());
  }, { signal });
  game.renderer.domElement.addEventListener("webglcontextlost", (e: Event): void => {
    e.preventDefault();
    contextLost = true;
    telemetry.recordContextLost(win.performance.now(), game.telemetrySnapshot());
    pause();
  }, { signal });
  game.renderer.domElement.addEventListener("webglcontextrestored", (): void => {
    contextLost = false;
    telemetry.recordContextRestored(win.performance.now(), game.telemetrySnapshot());
    game.onContextRestored();
    resume();
  }, { signal });
  frame();
  const stop = (): void => {
    events.abort();
    pause();
    win.clearTimeout(hint);
    delete win.__centipedeTelemetry;
    fps?.remove();
    frameTimes?.remove();
    telemetryHud?.remove();
    game.dispose();
  };
  return { game, telemetry, frames: () => drawn, fps, frameTimes, telemetryHud, stop };
}
