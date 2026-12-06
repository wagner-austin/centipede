/**
 * The frame loop: one tick and one render per animation frame, with the step capped so a stalled tab
 * does not leap the centipede ahead, and an optional measured frame rate and frame-time report on screen.
 */
import * as THREE from "three";
import { HapticService } from "./services/HapticService.js";
import { buildHapticDeps } from "./services/production-hooks.js";
import { frameProbe } from "./frame-probe.js";
import { Game } from "./game.js";
import { routeStart } from "./routes.js";
import { BrowserPoseStore, BrowserStore } from "./store.js";

/** The longest step one frame may take (seconds): caps sub-steps to 6 so slow frames do not spiral. */
export const MAX_STEP = 1 / 30;
const HINT_MS = 7000;
const POSE_SAVE_MS = 1000;

/** A running loop: its game, frames drawn, the frame-rate and frame-time readouts when asked for, and how to stop it. */
export interface Loop {
  readonly game: Game;
  readonly frames: () => number;
  readonly fps: HTMLElement | null;
  /** The frame-time probe's readout (frame-probe.ts), with `?frames=<seconds>`. */
  readonly frameTimes: HTMLElement | null;
  /** Draw no more frames and release the game (its input, its canvas and its GPU context); again does nothing. */
  readonly stop: () => void;
}

/**
 * Start the game on a page: build it, fade the hint after a while, and draw every frame.
 *
 * Args:
 *   win (Window): the page's window; `?fps` in its URL shows the frame rate, `?frames=<seconds>`
 *     measures frame times for that long after a warm-up (frame-probe.ts) and `?route=<name>` starts
 *     the centipede on that fixed route (routes.ts).
 *   doc (Document): the page, holding the controls index.html declares.
 *
 * Returns:
 *   Loop: the running loop.
 *
 * Raises:
 *   Error: FRAMES_INVALID when `?frames` is not a positive number of seconds; ROUTE_UNKNOWN for an
 *     unknown route.
 */
export function start(win: Window, doc: Document): Loop {
  const params = new URLSearchParams(win.location.search), asked = params.get("frames");
  const seconds = asked === null ? null : Number(asked);
  if (seconds !== null && !(seconds > 0 && Number.isFinite(seconds))) throw new Error(`FRAMES_INVALID: ?frames=${String(asked)} is not a positive number of seconds`);
  const hasRoute = params.has("route");
  const poseStore = new BrowserPoseStore(win.localStorage);
  const saved = hasRoute ? null : poseStore.load();
  const start = saved !== null ? { x: saved.x, z: saved.z, heading: saved.heading } : routeStart(win.location.search);
  const game = new Game({ win, doc, store: new BrowserStore(win.localStorage),
    haptics: new HapticService(buildHapticDeps(win.navigator)), preserveDrawingBuffer: false, start, assets: import.meta.env.BASE_URL });
  if (saved !== null) game.cam.setView(saved.az, saved.el, saved.dist);
  const hint = win.setTimeout(() => game.hideHint(), HINT_MS);
  const readout = (top: number): HTMLElement => {
    const el = doc.body.appendChild(doc.createElement("div"));
    el.style.cssText = `position:fixed;top:${top}px;left:12px;font:13px monospace;color:#fff;text-shadow:0 1px 2px #000;z-index:4`;
    return el;
  };
  const fps = params.has("fps") ? readout(40) : null;
  const probe = seconds === null ? null : frameProbe(seconds, win.performance.now());
  const frameTimes = probe === null ? null : readout(60);
  if (frameTimes) frameTimes.textContent = "measuring frame times";
  const clock = new THREE.Clock();
  const events = new AbortController();
  const signal = events.signal;
  let drawn = 0, counted = 0, since = win.performance.now(), lastSaved = since, next = 0, contextLost = false;
  const savePose = (): void => { if (!hasRoute) poseStore.save(game.savedPose()); };
  const pause = (): void => {
    if (next !== 0) { win.cancelAnimationFrame(next); next = 0; }
    clock.stop();
  };
  const schedule = (): void => {
    if (!doc.hidden && !contextLost && next === 0) next = win.requestAnimationFrame(frame);
  };
  const resume = (): void => {
    clock.start();
    counted = 0;
    since = win.performance.now();
    schedule();
  };
  const frame = (): void => {
    next = 0;
    const dt = Math.min(clock.getDelta(), MAX_STEP);
    game.tick(dt);
    game.render(dt);
    drawn++;
    counted++;
    const now = win.performance.now();
    if (now - lastSaved >= POSE_SAVE_MS) {
      savePose();
      lastSaved = now;
    }
    if (fps && now - since >= 1000) {
      fps.textContent = `${Math.round((counted * 1000) / (now - since))} fps`;
      counted = 0; since = now;
    }
    if (probe && frameTimes) {
      const report = probe.frame(now, game.renderer.info.render);
      if (report !== null) frameTimes.textContent = report;
    }
    schedule();
  };
  doc.addEventListener("visibilitychange", (): void => {
    if (doc.hidden) { savePose(); pause(); }
    else resume();
  }, { signal });
  win.addEventListener("pageshow", (): void => { resume(); }, { signal });
  win.addEventListener("pagehide", (): void => { savePose(); }, { signal });
  game.renderer.domElement.addEventListener("webglcontextlost", (e: Event): void => {
    e.preventDefault();
    contextLost = true;
    pause();
  }, { signal });
  game.renderer.domElement.addEventListener("webglcontextrestored", (): void => {
    contextLost = false;
    game.onContextRestored();
    resume();
  }, { signal });
  frame();
  const stop = (): void => {
    events.abort();
    pause();
    win.clearTimeout(hint);
    fps?.remove();
    frameTimes?.remove();
    game.dispose();
  };
  return { game, frames: () => drawn, fps, frameTimes, stop };
}
