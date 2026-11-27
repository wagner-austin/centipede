/**
 * The frame loop: one tick and one render per animation frame, with the step capped so a stalled tab
 * does not leap the centipede ahead, and an optional measured frame rate on screen.
 */
import * as THREE from "three";
import { HapticService } from "./services/HapticService.js";
import { buildHapticDeps } from "./services/production-hooks.js";
import { Game } from "./game.js";
import { BrowserStore } from "./store.js";

/** The longest step one frame may take (seconds). */
export const MAX_STEP = 1 / 20;
const HINT_MS = 7000;

/** A running loop: its game, frames drawn, the frame-rate readout when one was asked for, and how to stop it. */
export interface Loop {
  readonly game: Game;
  readonly frames: () => number;
  readonly fps: HTMLElement | null;
  /** Draw no more frames and release the game (its input, its canvas and its GPU context); again does nothing. */
  readonly stop: () => void;
}

/**
 * Start the game on a page: build it, fade the hint after a while, and draw every frame.
 *
 * Args:
 *   win (Window): the page's window; `?fps` in its URL shows the frame rate.
 *   doc (Document): the page, holding the controls index.html declares.
 *
 * Returns:
 *   Loop: the running loop.
 */
export function start(win: Window, doc: Document): Loop {
  const game = new Game({ win, doc, store: new BrowserStore(win.localStorage),
    haptics: new HapticService(buildHapticDeps(win.navigator)), preserveDrawingBuffer: false });
  const hint = win.setTimeout(() => game.hideHint(), HINT_MS);
  const fps = new URLSearchParams(win.location.search).has("fps") ? doc.body.appendChild(doc.createElement("div")) : null;
  if (fps) fps.style.cssText = "position:fixed;top:40px;left:12px;font:13px monospace;color:#fff;text-shadow:0 1px 2px #000;z-index:4";
  const clock = new THREE.Clock();
  let drawn = 0, counted = 0, since = win.performance.now(), next = 0;
  const frame = (): void => {
    const dt = Math.min(clock.getDelta(), MAX_STEP);
    game.tick(dt);
    game.render(dt);
    drawn++;
    counted++;
    const now = win.performance.now();
    if (fps && now - since >= 1000) {
      fps.textContent = `${Math.round((counted * 1000) / (now - since))} fps`;
      counted = 0; since = now;
    }
    next = win.requestAnimationFrame(frame);
  };
  frame();
  const stop = (): void => {
    win.cancelAnimationFrame(next);
    win.clearTimeout(hint);
    fps?.remove();
    game.dispose();
  };
  return { game, frames: () => drawn, fps, stop };
}
