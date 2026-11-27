import { afterEach, beforeEach, expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { wireFullscreenToggle } from "../../src/boot/fullscreen.js";
import { find } from "../../src/dom.js";
import { mountPage } from "./page.js";

beforeEach((): void => { mountPage(document); });
afterEach(async (): Promise<void> => {
  if (document.fullscreenElement !== null) await document.exitFullscreen();
  await userEvent.cleanup();
});

test("the page's fullscreen button enters and exits native fullscreen", async (): Promise<void> => {
  wireFullscreenToggle();
  const button = find(document, "#fs-toggle", HTMLButtonElement);
  expect(button.hidden).toBe(false);
  await userEvent.click(button);
  await expect.poll(() => document.fullscreenElement).toBe(document.documentElement);
  await userEvent.click(button);
  await expect.poll(() => document.fullscreenElement).toBeNull();
});

test("a browser document denied fullscreen hides its control", (): void => {
  const frame = document.createElement("iframe");
  frame.allow = "fullscreen 'none'";
  document.body.append(frame);
  const doc = frame.contentDocument;
  if (doc === null) throw new Error("TEST_DOCUMENT_MISSING");
  const button = doc.body.appendChild(doc.createElement("button"));
  button.id = "fs-toggle";
  expect(doc.fullscreenEnabled).toBe(false);
  wireFullscreenToggle(doc);
  expect(button.hidden).toBe(true);
  frame.remove();
});

test("a page without a fullscreen control leaves native fullscreen alone", (): void => {
  find(document, "#fs-toggle", HTMLButtonElement).remove();
  wireFullscreenToggle();
  expect(document.getElementById("fs-toggle")).toBeNull();
  expect(document.fullscreenElement).toBeNull();
});
