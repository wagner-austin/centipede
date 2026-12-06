import type {} from "@vitest/browser-playwright";
import { afterEach, beforeEach, expect, test } from "vitest";
import { cdp, page, userEvent } from "vitest/browser";
import { TEMPO } from "../../src/centipede.js";
import { find } from "../../src/dom.js";
import type { Game } from "../../src/game.js";
import { makeGame } from "./page.js";
import { MAX_DIST, MIN_DIST, START } from "../../src/camera.js";
import { refuseExternalAction } from "../../src/input.js";

let game: Game;
let touching = false;
const originalViewport = { width: window.innerWidth, height: window.innerHeight };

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
  await page.viewport(originalViewport.width, originalViewport.height);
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
  expect(find(document, "#hint", HTMLElement).style.opacity).toBe("0");
  window.dispatchEvent(new Event("blur"));
  expect(game.press.dash).toBe(false);
  expect(element.classList.contains("is-active")).toBe(false);
});

test("native joystick drag changes continuous heading and releases its owning finger", async (): Promise<void> => {
  const element = find(document, "#stick", HTMLElement);
  const box = element.getBoundingClientRect();
  await userEvent.click(element, { button: "right" });
  expect(game.stick.active).toBe(false);
  await mouse("mousePressed", box.x + box.width * 0.75, box.y + box.height / 2);
  await mouse("mouseMoved", box.x + box.width / 2, box.y + box.height * 0.8);
  expect(game.stick.x).toBeCloseTo(0);
  expect(game.stick.y).toBeCloseTo(0.6, 1);
  expect(game.stick.magnitude()).toBeGreaterThan(0.4);
  await mouse("mouseReleased", box.x + box.width / 2, box.y + box.height * 0.8);
  expect(game.stick.active).toBe(false);
  expect(game.stick.magnitude()).toBe(0);

  const origin = frameOrigin();
  const first = { id: 1, x: origin.x + box.x + box.width * 0.8, y: origin.y + box.y + box.height / 2 };
  const second = { id: 2, x: origin.x + box.x + box.width / 2, y: origin.y + box.y + box.height * 0.8 };
  await cdp().send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [first] });
  touching = true;
  const heading = game.stick.x;
  await cdp().send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [first, second] });
  expect(game.stick.x).toBe(heading);
  await cdp().send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [second] });
  expect(game.stick.active).toBe(true);
  expect(game.stick.x).toBe(heading);
  await cdp().send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  touching = false;
  expect(game.stick.active).toBe(false);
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

test("Space activates the native collection button and no rear control exists", async (): Promise<void> => {
  expect(document.querySelector("#rear")).toBeNull();
  find(document, ".coll-chip", HTMLButtonElement).focus();
  await userEvent.keyboard("[Space]");
  expect(find(document, ".coll-panel", HTMLElement).hidden).toBe(false);
  expect(game.held.held.has(" ")).toBe(false);
});

test("DASH can be held with Enter and releases on key-up", async (): Promise<void> => {
  find(document, "#dash", HTMLButtonElement).focus();
  await userEvent.keyboard("[Enter>]");
  expect(game.press.dash).toBe(true);
  game.readControls(1 / 60);
  expect(game.bug.steer.dash).toBe(true);
  await userEvent.keyboard("[/Enter]");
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
  game.renderer.domElement.releasePointerCapture(1);
  const az = game.cam.az;
  await mouse("mouseMoved", 480, 220);
  expect(game.cam.az).toBe(az);
  await mouse("mouseReleased", 480, 220);
});

test("a blur between capture release and its event leaves camera input at rest", async (): Promise<void> => {
  await mouse("mousePressed", 430, 200);
  await mouse("mouseMoved", 450, 210);
  const az = game.cam.az;
  game.renderer.domElement.releasePointerCapture(1);
  window.dispatchEvent(new Event("blur"));
  expect(game.renderer.domElement.hasPointerCapture(1)).toBe(false);
  await mouse("mouseMoved", 480, 220);
  expect(game.cam.az).toBe(az);
});

test("landscape framing keeps the full resting camera distance without shrinking by aspect", (): void => {
  game.cam.update(1 / 60, game.cam.target, game.cam.up);
  // Full START.dist resting distance in both portrait and landscape viewports.
  expect(game.camera.position.distanceTo(game.cam.target)).toBeCloseTo(START.dist, 6);
  expect(game.cam.dist).toBe(START.dist);
});

test("scrolling out and back preserves zoom", async (): Promise<void> => {
  await userEvent.wheel(game.renderer.domElement, { delta: { y: 200 } });
  expect(game.cam.dist).not.toBe(START.dist);
  await userEvent.wheel(game.renderer.domElement, { delta: { y: -200 } });
  expect(game.cam.dist).toBe(START.dist);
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
  expect(game.cam.dist).toBe(START.dist / 2);
  expect(game.cam.az).toBe(2.8);
});

test("browser shortcuts, unrelated keys and editable text leave movement idle", async (): Promise<void> => {
  for (const modifier of ["Control", "Meta", "Alt"]) {
    await userEvent.keyboard(`[${modifier}>]w[/${modifier}]`);
    expect(game.held.held.size).toBe(0);
  }
  await userEvent.keyboard("q");
  expect(game.held.held.size).toBe(0);
  const editor = document.body.appendChild(document.createElement("div"));
  editor.contentEditable = "true";
  editor.focus();
  await userEvent.keyboard("wasd");
  expect(editor.textContent).toBe("wasd");
  expect(game.held.held.size).toBe(0);
  expect(refuseExternalAction).toThrow("CENTIPEDE_EXTERNAL_ACTION");
});

test("arrow keys and dash release on focus changes and page exit", async (): Promise<void> => {
  game.renderer.domElement.tabIndex = 0;
  game.renderer.domElement.focus();
  await userEvent.keyboard("[ArrowUp>]");
  expect(game.held.held.has("arrowup")).toBe(true);
  find(document, "#dash", HTMLButtonElement).focus();
  expect(game.held.held.size).toBe(0);
  await userEvent.keyboard("[/ArrowUp]");
  game.renderer.domElement.focus();
  await userEvent.keyboard("[ShiftLeft>]");
  expect(game.held.held.has("shift")).toBe(true);
  game.readControls(1 / 60);
  expect(game.bug.steer.dash).toBe(true);
  window.dispatchEvent(new Event("pagehide"));
  expect(game.held.held.size).toBe(0);
  await userEvent.keyboard("[/ShiftLeft]");
});

test("camera limits zoom and elevation and can hold a fixed follow target", async (): Promise<void> => {
  await userEvent.wheel(game.renderer.domElement, { delta: { y: 10000 } });
  expect(game.cam.dist).toBe(MAX_DIST);
  await userEvent.wheel(game.renderer.domElement, { delta: { y: -10000 } });
  expect(game.cam.dist).toBe(MIN_DIST);
  await mouse("mousePressed", 430, 200);
  await mouse("mouseMoved", 430, 1000);
  expect(game.cam.el).toBe(1.45);
  await mouse("mouseMoved", 430, -1000);
  expect(game.cam.el).toBe(-0.75);
  await mouse("mouseReleased", 430, 200);
  game.cam.follow = false;
  const target = game.cam.target.clone();
  game.cam.update(1, target.clone().set(100, 100, 100), game.cam.up);
  expect(game.cam.target.equals(target)).toBe(true);
});

test("following, the camera closes its gap as quickly as the centipede lives, and the grass sways to the wall clock", (): void => {
  // eased at 2.2 a second at the pace the centipede was tuned at, and tripled with it: a hundredth of a
  // second closes 0.066 of a 10 m gap, whatever the camera's height
  game.cam.follow = true;
  const from = game.cam.target.clone();
  game.cam.update(0.01, from.clone().setX(from.x + 10), game.cam.up);
  expect(game.cam.target.x - from.x).toBeCloseTo(10 * 2.2 * TEMPO * 0.01, 9);
  // a step long enough to close more than the whole gap (half a second is 3.3 of it) lands on the goal, never past it
  const goal = game.cam.target.clone().setX(game.cam.target.x + 10);
  game.cam.update(0.5, goal, game.cam.up);
  expect(game.cam.target.x).toBeCloseTo(goal.x, 9);
  // the wind's clock is the game's own seconds, not the centipede's three times quicker ones
  game.tick(0.02);
  game.render(0.02);
  const uTime = game.world.chunks.grass.uniforms.uTime.value;
  expect(uTime).toBe(game.t);
  expect(uTime).not.toBe(game.bug.t);
});

test("camera ignores right-button dragging and releases its real capture on blur", async (): Promise<void> => {
  const origin = frameOrigin();
  await cdp().send("Input.dispatchMouseEvent", { type: "mousePressed", x: origin.x + 430, y: origin.y + 200, button: "right", buttons: 2 });
  await mouse("mouseMoved", 470, 220);
  expect(game.cam.az).toBe(2.8);
  await cdp().send("Input.dispatchMouseEvent", { type: "mouseReleased", x: origin.x + 470, y: origin.y + 220, button: "right", buttons: 0 });
  await mouse("mousePressed", 430, 200);
  await mouse("mouseMoved", 450, 200);
  const az = game.cam.az;
  window.dispatchEvent(new Event("blur"));
  expect(game.renderer.domElement.hasPointerCapture(1)).toBe(false);
  await mouse("mouseMoved", 470, 200);
  expect(game.cam.az).toBe(az);
});

test("disposing a game releases held input and lets a new game receive native keys", async (): Promise<void> => {
  const old = game;
  await userEvent.click(old.renderer.domElement);
  await userEvent.keyboard("[KeyW>]");
  expect(old.held.held.has("w")).toBe(true);
  old.dispose();
  old.dispose();
  expect(old.held.held.size).toBe(0);
  expect(old.renderer.domElement.isConnected).toBe(false);
  await userEvent.keyboard("[/KeyW]");
  game = makeGame();
  game.renderer.domElement.tabIndex = 0;
  game.renderer.domElement.focus();
  await userEvent.keyboard("[ArrowUp>][ShiftLeft>]");
  expect([...game.held.held].sort()).toEqual(["arrowup", "shift"]);
  expect(old.held.held.size).toBe(0);
  await page.viewport(840, 420);
  await expect.poll(() => game.camera.aspect).toBe(2);
  expect(game.renderer.domElement.style.width).toBe("840px");
  expect(game.renderer.domElement.style.height).toBe("420px");
  expect(old.camera.aspect).toBe(860 / 412);
});
