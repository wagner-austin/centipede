/**
 * The page's entry point, imported on the real page as the phone loads it: it starts the game, keeps
 * it running when the page only goes into the back-forward cache, and stops it, taking its canvas
 * away, when the page is unloaded for good.
 */
import { describe, expect, test } from "vitest";
import { POSE_STORE_KEY, STORE_KEY } from "../../src/store.js";
import { mountPage } from "./page.js";

const nextFrame = (): Promise<void> => new Promise(resolve => { requestAnimationFrame(() => { resolve(); }); });
const canvases = (): number => document.querySelectorAll("canvas").length;

describe("main", () => {
  test("starts the game, survives a page cached for going back, and stops on a page unloaded for good", async () => {
    localStorage.removeItem(STORE_KEY);
    localStorage.removeItem(POSE_STORE_KEY);
    mountPage(document);
    expect(canvases()).toBe(0);
    await import("../../src/main.js");
    expect(canvases()).toBe(1);
    window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
    await nextFrame();
    expect(canvases()).toBe(1);
    window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: false }));
    expect(canvases()).toBe(0);
  });
});
