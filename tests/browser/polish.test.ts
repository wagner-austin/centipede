import type {} from "@vitest/browser-playwright";
import { afterEach, beforeEach, expect, test } from "vitest";
import { cdp, page, userEvent } from "vitest/browser";
import { find } from "../../src/dom.js";
import type { Game } from "../../src/game.js";
import { makeGame } from "./page.js";

let game: Game;
let touching = false;

beforeEach(async (): Promise<void> => {
  await page.viewport(860, 412);
  game = makeGame();
});

afterEach(async (): Promise<void> => {
  await mouse("mouseReleased", 0, 0);
  if (touching) await cdp().send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  touching = false;
  await userEvent.cleanup();
  window.dispatchEvent(new Event("blur"));
  game.renderer.dispose();
  game.renderer.forceContextLoss();
});

/** The tester iframe's origin, so trusted Chromium input uses the same coordinates as the DOM. */
function frameOrigin(): DOMRect {
  const frame = window.frameElement;
  if (frame === null) throw new Error("TEST_FRAME_MISSING: trusted input needs a mounted tester iframe");
  return frame.getBoundingClientRect();
}

/** Send native mouse input to the actual game surface, including native pointer capture. */
async function mouse(type: "mousePressed" | "mouseReleased" | "mouseMoved", x: number, y: number): Promise<void> {
  const origin = frameOrigin();
  await cdp().send("Input.dispatchMouseEvent", { type, x: origin.x + x, y: origin.y + y,
    button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1 });
}

test("held action releases when the window loses focus", async (): Promise<void> => {
  const element = find(document, "#dash", HTMLButtonElement);
  const box = element.getBoundingClientRect();
  await mouse("mousePressed", box.x + box.width / 2, box.y + box.height / 2);
  expect(game.press.dash).toBe(true);
  window.dispatchEvent(new Event("blur"));
  expect(game.press.dash).toBe(false);
  expect(element.classList.contains("is-active")).toBe(false);
});

test("stick returns to rest when the window loses focus", async (): Promise<void> => {
  const element = find(document, "#stick", HTMLElement);
  const box = element.getBoundingClientRect();
  await mouse("mousePressed", box.x + box.width * 0.85, box.y + box.height / 2);
  expect(game.stick.active).toBe(true);
  window.dispatchEvent(new Event("blur"));
  expect(game.stick.active).toBe(false);
  expect(find(element, ".stick", HTMLElement).style.transform).toBe("translate(0px, 0px)");
});

test("Tab reaches controls and a focused action responds to Space", async (): Promise<void> => {
  const dash = find(document, "#dash", HTMLButtonElement);
  find(document, ".coll-chip", HTMLButtonElement).focus();
  await userEvent.tab();
  expect(document.activeElement).toBe(dash);
  await userEvent.keyboard("[Space>]");
  expect(game.press.dash).toBe(true);
  expect(game.held.held.has(" ")).toBe(false);
  await userEvent.keyboard("[/Space]");
  expect(game.press.dash).toBe(false);
});

test("typing in a field does not steer the animal", async (): Promise<void> => {
  const input = document.body.appendChild(document.createElement("input"));
  input.focus();
  await userEvent.keyboard("[KeyW>]");
  expect(input.value).toBe("w");
  expect(game.held.held.has("w")).toBe(false);
});

test("movement keys still work after clicking an action button", async (): Promise<void> => {
  const dash = find(document, "#dash", HTMLButtonElement);
  await userEvent.click(dash);
  expect(document.activeElement).toBe(dash);
  await userEvent.keyboard("[KeyW>]");
  expect(game.held.held.has("w")).toBe(true);
  game.readControls(1 / 60);
  expect(game.bug.steer.drive).not.toBeNull();
  await userEvent.keyboard("[/KeyW]");
  expect(game.held.held.has("w")).toBe(false);
});

test("camera stops dragging when pointer capture is lost", async (): Promise<void> => {
  await mouse("mousePressed", 430, 200);
  await mouse("mouseMoved", 450, 210);
  game.renderer.domElement.dispatchEvent(new PointerEvent("lostpointercapture", { pointerId: 1 }));
  const az = game.cam.az;
  await mouse("mouseMoved", 480, 220);
  expect(game.cam.az).toBe(az);
  await mouse("mouseReleased", 480, 220);
});

test("landscape framing brings the animal closer without changing user zoom", (): void => {
  game.cam.update(1 / 60, game.cam.target);
  // 17 world units at portrait rest, shortened by sqrt(height / width) in landscape.
  expect(game.camera.position.distanceTo(game.cam.target)).toBeCloseTo(17 * Math.sqrt(412 / 860), 6);
  expect(game.cam.dist).toBe(17);
});

test("scrolling out and back preserves zoom", async (): Promise<void> => {
  await userEvent.wheel(game.renderer.domElement, { delta: { y: 200 } });
  expect(game.cam.dist).not.toBe(17);
  await userEvent.wheel(game.renderer.domElement, { delta: { y: -200 } });
  expect(game.cam.dist).toBe(17);
});

test("a second finger cannot release the finger holding DASH", async (): Promise<void> => {
  const dash = find(document, "#dash", HTMLButtonElement);
  const trace: string[] = [];
  for (const type of ["pointerdown", "pointerup", "pointercancel", "lostpointercapture", "focus", "blur"]) {
    dash.addEventListener(type, (event): void => { trace.push(event instanceof PointerEvent ? `${type}:${event.pointerId}:${event.button}` : type); });
  }
  const box = dash.getBoundingClientRect();
  const origin = frameOrigin();
  const first = { id: 1, x: origin.x + box.x + box.width / 3, y: origin.y + box.y + box.height / 2 };
  const second = { id: 2, x: origin.x + box.x + box.width * 2 / 3, y: first.y };
  await cdp().send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [first] });
  touching = true;
  expect(game.press.dash, JSON.stringify(trace)).toBe(true);
  await cdp().send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [first, second] });
  expect(game.press.dash, JSON.stringify(trace)).toBe(true);
  await cdp().send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [second] });
  expect(game.press.dash, JSON.stringify(trace)).toBe(true);
  await cdp().send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  touching = false;
  expect(game.press.dash).toBe(false);
});

test("camera pinch keeps working with an extra finger and never spins", async (): Promise<void> => {
  const origin = frameOrigin();
  const first = { id: 1, x: origin.x + 300, y: origin.y + 300 };
  const second = { id: 2, x: origin.x + 400, y: first.y };
  const third = { id: 3, x: origin.x + 550, y: origin.y + 350 };
  await cdp().send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [first, second] });
  touching = true;
  await cdp().send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [first, second, third] });
  await cdp().send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [first, { ...second, x: second.x + 100 }, third] });
  expect(game.cam.dist).toBe(8.5);
  expect(game.cam.az).toBe(2.8);
});
