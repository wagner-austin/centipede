/**
 * The frame loop on the real page in Chromium, run by real animation frames: each frame ticks and
 * draws the game once with a step never longer than MAX_STEP, `?fps` shows a measured frame rate, the
 * help text fades after seven seconds, and a stopped loop draws nothing more and releases its game.
 */
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { MAX_STEP, start } from "../../src/loop.js";
import { STORE_KEY } from "../../src/store.js";
import { held } from "../../src/util.js";
import { mountPage } from "./page.js";

const nextFrame = (): Promise<void> => new Promise(resolve => { requestAnimationFrame(() => { resolve(); }); });
const wait = (ms: number): Promise<void> => new Promise(resolve => { window.setTimeout(resolve, ms); });
async function frames(n: number): Promise<void> { for (let k = 0; k < n; k++) await nextFrame(); }
const canvases = (): number => document.querySelectorAll("canvas").length;
const url = window.location.href;

beforeEach(() => { localStorage.removeItem(STORE_KEY); mountPage(document); });
afterEach(() => { history.replaceState(null, "", url); });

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
    // the centipede lives three of its own seconds to each one of the wall clock (the operator's "triple everything")
    expect(loop.game.bug.t).toBeCloseTo(3 * loop.game.t, 9);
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
    history.replaceState(null, "", "?frames=0.5");
    const loop = start(window, document);
    expect(loop.fps).toBeNull();
    const out = loop.frameTimes;
    if (out === null) throw new Error("no frame-time readout with ?frames");
    expect(out.parentElement).toBe(document.body);
    expect([out.style.position, out.style.top]).toStrictEqual(["fixed", "60px"]);
    expect(out.textContent).toBe("measuring frame times");
    // 5 s of warm-up, half a second measured, and a little to spare
    await wait(6500);
    const shown = /^frames (\d+) median (\d+\.\d) ms p95 (\d+\.\d) ms calls (\d+)\/(\d+) triangles (\d+)\/(\d+)$/.exec(out.textContent);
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
});
