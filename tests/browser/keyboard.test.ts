import { afterEach, expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { HeldKeys } from "../../src/client/held-keys.js";
import { wireKeys } from "../../src/input.js";

const cleanups: (() => void)[] = [];

afterEach(async (): Promise<void> => {
  for (const cleanup of cleanups.splice(0)) cleanup();
  await userEvent.cleanup();
  document.body.replaceChildren();
});

test("disposing one keyboard lets the next receive arrows and Shift without capturing Space", async (): Promise<void> => {
  const surface = document.body.appendChild(document.createElement("div"));
  surface.tabIndex = 0;
  surface.focus();
  const oldKeys = new HeldKeys();
  const dispose = wireKeys(window, oldKeys);
  cleanups.push(dispose);
  await userEvent.keyboard("[ArrowUp>]");
  expect(oldKeys.held.has("arrowup")).toBe(true);
  dispose();
  expect(oldKeys.held.size).toBe(0);
  await userEvent.keyboard("[/ArrowUp]");
  const next = new HeldKeys();
  cleanups.push(wireKeys(window, next));
  await userEvent.keyboard("[ArrowUp>][ShiftLeft>][Space>]");
  expect([...next.held].sort()).toEqual(["arrowup", "shift"]);
  expect(oldKeys.held.size).toBe(0);
  window.dispatchEvent(new Event("pagehide"));
  expect(next.held.size).toBe(0);
});

test("respects already-consumed events and accepts window-targeted game input", (): void => {
  const held = new HeldKeys();
  cleanups.push(wireKeys(window, held));
  const consumed = new KeyboardEvent("keydown", { key: "w", cancelable: true });
  consumed.preventDefault();
  window.dispatchEvent(consumed);
  expect(held.held.size).toBe(0);
  window.dispatchEvent(new KeyboardEvent("keydown", { key: "w" }));
  expect(held.held.has("w")).toBe(true);
  window.dispatchEvent(new KeyboardEvent("keyup", { key: "w" }));
  expect(held.held.size).toBe(0);
});
