import { test, expect } from "playwright/test";

test.beforeEach(async ({ page }) => {
  await page.goto("/tests/polish.html");
  await expect(page.locator("#state")).toContainText('"dash":false');
});

test("held action releases when the window loses focus", async ({ page }) => {
  await page.locator("#dash").hover();
  await page.mouse.down();
  await expect(page.locator("#state")).toContainText('"dash":true');
  await page.evaluate(() => window.dispatchEvent(new Event("blur")));
  await expect(page.locator("#state")).toContainText('"dash":false');
  await expect(page.locator("#dash")).not.toHaveClass(/is-active/);
});

test("stick returns to rest when the window loses focus", async ({ page }) => {
  await page.locator("#stick").hover({ position: { x: 135, y: 80 } });
  await page.mouse.down();
  await expect(page.locator("#state")).toContainText('"stick":true');
  await page.evaluate(() => window.dispatchEvent(new Event("blur")));
  await expect(page.locator("#state")).toContainText('"stick":false');
  await expect(page.locator("#knob")).toHaveCSS("transform", "matrix(1, 0, 0, 1, 0, 0)");
});

test("Tab reaches controls and a focused action responds to Space", async ({ page }) => {
  await page.keyboard.press("Tab");
  await expect(page.locator("#first")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.locator("#dash")).toBeFocused();
  await page.keyboard.down("Space");
  await expect(page.locator("#state")).toContainText('"dash":true');
  await expect(page.locator("#state")).toContainText('"space":false');
  await page.keyboard.up("Space");
  await expect(page.locator("#state")).toContainText('"dash":false');
});

test("typing in a field does not steer the animal", async ({ page }) => {
  await page.locator("#text").focus();
  await page.keyboard.down("w");
  await expect(page.locator("#text")).toHaveValue("w");
  await expect(page.locator("#state")).toContainText('"w":false');
});

test("movement keys still work after clicking an action button", async ({ page }) => {
  await page.locator("#dash").click();
  await expect(page.locator("#dash")).toBeFocused();
  await page.keyboard.down("w");
  await expect(page.locator("#state")).toContainText('"w":true');
  await page.keyboard.up("w");
  await expect(page.locator("#state")).toContainText('"w":false');
});

test("camera stops dragging when pointer capture is lost", async ({ page }) => {
  await page.locator("#view").hover({ position: { x: 100, y: 60 } });
  await page.mouse.down();
  await page.mouse.move(180, 240);
  await page.locator("#view").evaluate(el => el.dispatchEvent(new PointerEvent("lostpointercapture", { pointerId: 1 })));
  const before = await page.locator("#state").textContent();
  if (before === null) throw new Error("TEST_STATE_MISSING: fixture output is absent");
  await page.mouse.move(220, 250);
  await expect(page.locator("#state")).toHaveText(before);
});

test("landscape framing brings the animal closer without changing user zoom", async ({ page }) => {
  // 17 world units at portrait rest, shortened by sqrt(height / width) in landscape.
  const expected = 17 * Math.sqrt(412 / 860);
  const distance = await page.locator("#state").getAttribute("data-distance");
  expect(Number(distance)).toBeCloseTo(expected, 6);
  await expect(page.locator("#state")).toContainText('"dist":17');
});

test("scrolling out and back preserves zoom", async ({ page }) => {
  await page.locator("#view").hover();
  await page.mouse.wheel(0, 200);
  await expect(page.locator("#state")).not.toContainText('"dist":17');
  await page.mouse.wheel(0, -200);
  await expect(page.locator("#state")).toContainText('"dist":17');
});

test("a second finger cannot release the finger holding DASH", async ({ page, context }) => {
  const box = await page.locator("#dash").boundingBox();
  if (box === null) throw new Error("TEST_BUTTON_MISSING");
  const first = { id: 1, x: box.x + box.width / 3, y: box.y + box.height / 2 };
  const second = { id: 2, x: box.x + box.width * 2 / 3, y: box.y + box.height / 2 };
  const cdp = await context.newCDPSession(page);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [first] });
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [first, second] });
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [first] });
  await expect(page.locator("#state")).toContainText('"dash":true');
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await expect(page.locator("#state")).toContainText('"dash":false');
});

test("camera pinch keeps working with an extra finger and never spins", async ({ page, context }) => {
  const box = await page.locator("#view").boundingBox();
  if (box === null) throw new Error("TEST_VIEW_MISSING");
  const first = { id: 1, x: box.x + 100, y: box.y + 60 };
  const second = { id: 2, x: box.x + 200, y: box.y + 60 };
  const third = { id: 3, x: box.x + 350, y: box.y + 100 };
  const cdp = await context.newCDPSession(page);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [first, second] });
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [first, second, third] });
  await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [first, { ...second, x: second.x + 100 }, third] });
  await expect(page.locator("#state")).toContainText('"dist":8.5');
  await expect(page.locator("#state")).toContainText('"az":2.8');
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
});
