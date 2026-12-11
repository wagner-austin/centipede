/**
 * The frame loop on the real page in Chromium, run by real animation frames: each frame ticks and
 * draws the game once with a step never longer than MAX_STEP, `?fps` shows a measured frame rate, the
 * help text fades after seven seconds, and a stopped loop draws nothing more and releases its game.
 */
import * as THREE from "three";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { TEMPO } from "../../src/centipede.js";
import { find } from "../../src/dom.js";
import { MAX_STEP, start } from "../../src/loop.js";
import { ROUTES } from "../../src/routes.js";
import { ORIGIN_START } from "../../src/start.js";
import { BrowserPoseStore, POSE_STORE_KEY, STORE_KEY } from "../../src/store.js";
import { BrowserTelemetryStore, TELEMETRY_STORE_KEY, TelemetryReason } from "../../src/telemetry-store.js";
import { held } from "../../src/util.js";
import { mountPage } from "./page.js";

const nextFrame = (): Promise<void> => new Promise(resolve => { requestAnimationFrame(() => { resolve(); }); });
const wait = (ms: number): Promise<void> => new Promise(resolve => { window.setTimeout(resolve, ms); });
async function frames(n: number): Promise<void> { for (let k = 0; k < n; k++) await nextFrame(); }
const canvases = (): number => document.querySelectorAll("canvas").length;
const url = window.location.href;

beforeEach(() => { localStorage.removeItem(STORE_KEY); localStorage.removeItem(POSE_STORE_KEY); localStorage.removeItem(TELEMETRY_STORE_KEY); mountPage(document); });
afterEach(() => { localStorage.removeItem(POSE_STORE_KEY); localStorage.removeItem(TELEMETRY_STORE_KEY); history.replaceState(null, "", url); });

describe("the frame loop", () => {
  test("ticks and draws once a frame with steps no longer than MAX_STEP, and stops for good", async () => {
    const loop = start(window, document);
    expect(loop.fps).toBeNull();
    expect(loop.frameTimes).toBeNull();
    expect(loop.game.renderer.getContextAttributes()?.preserveDrawingBuffer).toBe(false);
    expect(canvases()).toBe(1);
    await frames(12);
    const drawn = loop.frames();
    expect(drawn).toBeGreaterThanOrEqual(12);
    expect(loop.game.bug.stats.frames).toBe(drawn);
    expect(loop.game.t).toBeGreaterThan(0);
    expect(loop.game.t).toBeLessThanOrEqual(drawn * MAX_STEP + 1e-9);
    // the centipede lives TEMPO of its own seconds to each one of the wall clock
    expect(loop.game.bug.t).toBeCloseTo(TEMPO * loop.game.t, 9);
    expect(loop.game.renderer.info.render.frame).toBeGreaterThanOrEqual(drawn);
    loop.stop();
    await frames(5);
    expect(loop.frames()).toBe(drawn);
    expect(canvases()).toBe(0);
    loop.stop();
    expect(loop.frames()).toBe(drawn);
  });

  test("with ?fps in the address, shows the frame rate measured over each second, and takes it away when stopped", async () => {
    history.replaceState(null, "", "?fps");
    const loop = start(window, document);
    const fps = loop.fps;
    if (fps === null) throw new Error("no frame-rate readout with ?fps");
    expect(fps.parentElement).toBe(document.body);
    expect([fps.style.position, fps.style.top]).toStrictEqual(["fixed", "40px"]);
    // the count of frames over the last second or more, rounded, never more than were drawn in all
    await wait(2500);
    const shown = /^(\d+) fps$/.exec(fps.textContent);
    if (shown === null) throw new Error(`the readout says "${fps.textContent}"`);
    expect(Number(shown[1])).toBeLessThanOrEqual(loop.frames());
    loop.stop();
    expect(fps.isConnected).toBe(false);
  });

  test("with ?frames=<seconds>, measures frame times after the warm-up and shows the report, and takes it away when stopped", async () => {
    history.replaceState(null, "", "?frames=0.5&warmup=5&still&pixelRatio=1.25");
    const loop = start(window, document);
    expect(loop.fps).toBeNull();
    const out = loop.frameTimes;
    if (out === null) throw new Error("no frame-time readout with ?frames");
    expect(out.parentElement).toBe(document.body);
    expect([out.style.position, out.style.top]).toStrictEqual(["fixed", "60px"]);
    expect(out.textContent).toBe("measuring frame times");
    loop.game.idle = 10;
    await wait(6500);
    expect(loop.game.bug.steer.auto).toBe(false);
    expect(out.textContent).toContain("CPU renderMs");
    expect(out.textContent).toContain(`ratio ${Math.min(window.devicePixelRatio, 1.25)} ready`);
    const shown = /^frames (\d+) median (\d+\.\d) ms p95 (\d+\.\d) ms calls (\d+)\/(\d+) triangles (\d+)\/(\d+)/.exec(out.textContent);
    if (shown === null) throw new Error(`the readout says "${out.textContent}"`);
    const [, n, median, p95, calls] = shown.map(Number);
    // the frames of half a second, each no shorter than a few ms, the 95th no faster than the median, and the scene drawn
    expect(n).toBeGreaterThan(0);
    expect(n).toBeLessThan(loop.frames());
    expect(Number(p95)).toBeGreaterThanOrEqual(Number(median));
    expect(Number(median)).toBeGreaterThan(1);
    expect(calls).toBeGreaterThan(10);
    loop.stop();
    expect(out.isConnected).toBe(false);
  });

  test("refuses ?frames that is not a positive number of seconds, by name", () => {
    for (const bad of ["0", "-2", "soon", "Infinity"]) {
      history.replaceState(null, "", `?frames=${bad}`);
      expect(() => start(window, document)).toThrow(`FRAMES_INVALID: ?frames=${bad} is not a positive number of seconds`);
    }
    expect(canvases()).toBe(0);
  });

  test("fades the help text after seven seconds, and not before", async () => {
    // the clock starts before the game is built: its timer is set once the game is, and the first
    // frame, which compiles every shader, runs after that and can take seconds of its own
    const began = performance.now();
    const loop = start(window, document);
    // held from the autopilot, the centipede stands still, and with the wild butterflies round it let
    // go (new ones come 8 or more ahead), none drifts over its body to be caught and fade the hint first
    loop.game.idle = -1e9;
    for (const b of loop.game.flock.wild) b.dispose();
    loop.game.flock.wild = [];
    const hints = [...document.querySelectorAll<HTMLElement>("#hint")];
    const hint = held(hints[0], 0, hints.length);
    expect(hint.style.opacity).toBe("");
    let faded = 0;
    for (let polls = 0; faded === 0 && polls < 300; polls++) {
      await wait(100);
      if (hint.style.opacity === "0") faded = performance.now();
    }
    expect(faded - began).toBeGreaterThanOrEqual(7000);
    expect(faded - began).toBeLessThan(30_000);
    loop.stop();
  });

  test("stopped before seven seconds, never touches the help text", async () => {
    const loop = start(window, document);
    const hints = [...document.querySelectorAll<HTMLElement>("#hint")];
    const hint = held(hints[0], 0, hints.length);
    loop.stop();
    hint.style.opacity = "1";
    await wait(7300);
    expect(hint.style.opacity).toBe("1");
  });

  test("pauses while hidden or context-lost, restores environment on context recovery, and persists pose across reload", async () => {
    const loop = start(window, document);
    try {
      await frames(5);
      // Simulate walking to a new open-ground pose and orbiting the camera
      loop.game.carry(15, -20);
      loop.game.cam.setView(1.5, 0.4, 28);
      loop.game.tick(1 / 60);
      // Hide the document: saves pose immediately and pauses rAF
      Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
      document.dispatchEvent(new Event("visibilitychange"));
      const pausedFrames = loop.frames();
      window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
      await frames(4);
      expect(loop.frames()).toBe(pausedFrames);
      // WebGL context loss calls preventDefault and keeps rendering paused even when visible again
      const lost = new Event("webglcontextlost", { cancelable: true });
      loop.game.renderer.domElement.dispatchEvent(lost);
      expect(lost.defaultPrevented).toBe(true);
      Object.defineProperty(document, "hidden", { configurable: true, get: () => false });
      document.dispatchEvent(new Event("visibilitychange"));
      await frames(3);
      expect(loop.frames()).toBe(pausedFrames);
      // Context restore resets baked environment (also check idempotent reset when env is null) and resumes drawing
      loop.game.renderer.domElement.dispatchEvent(new Event("webglcontextrestored"));
      loop.game.world.resetEnvironment();
      window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
      await frames(4);
      expect(loop.frames()).toBeGreaterThan(pausedFrames);
      // Periodic pose save + pagehide save
      await wait(1100);
      window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
    } finally {
      Reflect.deleteProperty(document, "hidden");
      loop.stop();
    }
    const saved = new BrowserPoseStore(localStorage).load();
    if (saved === null) throw new Error("EXPECTED_SAVED_POSE");
    expect(saved.dist).toBeCloseTo(28, 6);

    // Reloading without ?route= restores saved centipede location and camera view
    mountPage(document);
    const reloaded = start(window, document);
    expect(reloaded.game.bug.trail.head.x).toBeCloseTo(saved.x, 2);
    expect(reloaded.game.bug.trail.head.z).toBeCloseTo(saved.z, 2);
    expect(reloaded.game.cam.az).toBeCloseTo(saved.az, 6);
    expect(reloaded.game.cam.el).toBeCloseTo(saved.el, 6);
    expect(reloaded.game.cam.dist).toBeCloseTo(saved.dist, 6);
    reloaded.stop();
    const afterReload = new BrowserPoseStore(localStorage).load();

    // Explicit ?route=foot ignores saved pose, does not overwrite it, and keeps lastSafePose off tree walls
    mountPage(document);
    history.replaceState(null, "", "?route=foot");
    const routed = start(window, document);
    const foot = ROUTES.get("foot");
    if (foot === undefined) throw new Error("no foot route");
    expect(routed.game.bug.trail.head.x).toBeCloseTo(foot.x, 3);
    routed.game.tick(1 / 60);
    window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
    expect(new BrowserPoseStore(localStorage).load()).toStrictEqual(afterReload);
    routed.stop();
  });

  test("?telemetry HUD, window.__centipedeTelemetry, Home reset button, error/fault capture, and ?telemetryEndpoint beacon", async () => {
    history.replaceState(null, "", "?telemetryEndpoint=not-a-url");
    expect(() => start(window, document)).toThrow(/^TELEMETRY_ENDPOINT_INVALID:/);
    expect(canvases()).toBe(0);

    history.replaceState(null, "", "?telemetryEndpoint=off");
    const disabled = start(window, document);
    disabled.stop();

    const endpoint = encodeURIComponent(`${window.location.origin}/telemetry-noop`);
    history.replaceState(null, "", `?telemetry&telemetryEndpoint=${endpoint}`);
    const loop = start(window, document);
    try {
      const hud = loop.telemetryHud;
      if (hud === null) throw new Error("NO_TELEMETRY_HUD");
      expect(hud.parentElement).toBe(document.body);
      expect(hud.textContent).toContain("legs ");
      const handle = window.__centipedeTelemetry;
      if (handle === undefined) throw new Error("NO_TELEMETRY_HANDLE");
      expect(handle.report().reason).toBe(TelemetryReason.Manual);

      // Move off spawn, save a pose, read driven telemetry snapshot, then trigger page fault and Home reset
      loop.game.carry(18, -14);
      loop.game.tick(1 / 60);
      loop.game.bug.steer.drive = { x: 0.2, y: -0.9, mag: 0.92, up: { x: 0, y: 1, z: 0 }, ahead: { x: 0, y: 0, z: 1 } };
      expect(loop.game.telemetrySnapshot().controls.driveMag).toBeCloseTo(0.92, 6);
      new BrowserPoseStore(localStorage).save(loop.game.savedPose());
      loop.game.showFault("SYNTHETIC_FAULT");
      expect(loop.telemetry.summary().errors).toBe(1);

      const home = find(document, "#stuck", HTMLButtonElement);
      expect(home.textContent).toBe("Home");
      expect(home.getAttribute("aria-label")).toBe("Home: reset to spawn");
      home.click();
      expect(loop.game.bug.trail.head.x).toBeCloseTo(ORIGIN_START.x, 3);
      expect(loop.game.bug.trail.head.z).toBeCloseTo(ORIGIN_START.z, 3);
      expect(new BrowserPoseStore(localStorage).load()).toBeNull();
      const saved = new BrowserTelemetryStore(localStorage).load();
      if (saved === null) throw new Error("EXPECTED_STUCK_REPORT");
      expect(saved.reason).toBe(TelemetryReason.StuckButton);
      expect(saved.recentFrames.length).toBeGreaterThan(0);
      expect(hud.textContent).toContain(TelemetryReason.StuckButton);

      window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
    } finally {
      loop.stop();
    }
    expect(window.__centipedeTelemetry).toBeUndefined();
  });

  test("catches throws from Game.tick and Game.render through showFault and telemetry, stays paused without silent retry, and revives on Home", async () => {
    history.replaceState(null, "", "?telemetry");
    const loop = start(window, document);
    try {
      await frames(3);
      const hint = find(document, "#hint", HTMLElement);
      const stuck = find(document, "#stuck", HTMLButtonElement);

      // 1) Throw inside Game.tick: drive forward with head moved off every exposed surface
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "w" }));
      loop.game.bug.trail.head.y = 1e6;
      await frames(3);
      window.dispatchEvent(new KeyboardEvent("keyup", { key: "w" }));
      expect(loop.game.fault).toMatch(/^SURFACE_NONE:/);
      expect(hint.textContent).toBe(loop.game.fault);
      expect(hint.style.opacity).toBe("1");
      expect(loop.telemetry.summary().errors).toBe(1);
      const frozenAfterTick = loop.frames();
      // Visibility/pageshow events must not silently retry a faulted loop
      document.dispatchEvent(new Event("visibilitychange"));
      window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
      await frames(3);
      expect(loop.frames()).toBe(frozenAfterTick);

      // Clicking Home clears the fault, resets to spawn, and resumes drawing frames
      stuck.click();
      expect(loop.game.fault).toBeNull();
      expect(hint.style.opacity).toBe("0");
      expect(loop.game.bug.trail.head.x).toBeCloseTo(ORIGIN_START.x, 3);
      expect(loop.game.bug.trail.head.z).toBeCloseTo(ORIGIN_START.z, 3);
      await frames(4);
      expect(loop.frames()).toBeGreaterThan(frozenAfterTick);

      // 2) Throw inside Game.render: attach a mesh whose onBeforeRender throws
      const faultMesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
      faultMesh.frustumCulled = false;
      faultMesh.onBeforeRender = (): void => { throw new Error("RENDER_FAULT_TEST"); };
      loop.game.scene.add(faultMesh);
      await frames(3);
      expect(loop.game.fault).toBe("RENDER_FAULT_TEST");
      expect(hint.textContent).toBe("RENDER_FAULT_TEST");
      expect(hint.style.opacity).toBe("1");
      expect(loop.telemetry.summary().errors).toBe(2);
      const frozenAfterRender = loop.frames();
      await frames(3);
      expect(loop.frames()).toBe(frozenAfterRender);

      // Removing the faulting mesh and clicking Home revives rendering cleanly
      loop.game.scene.remove(faultMesh);
      faultMesh.geometry.dispose();
      faultMesh.material.dispose();
      stuck.click();
      expect(loop.game.fault).toBeNull();
      await frames(4);
      expect(loop.frames()).toBeGreaterThan(frozenAfterRender);
    } finally {
      loop.stop();
    }
  });
});
