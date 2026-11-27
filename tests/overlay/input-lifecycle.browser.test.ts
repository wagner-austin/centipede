import { afterEach, describe, expect, it } from "vitest";
import { cdp, commands, userEvent } from "vitest/browser";
import { Joystick } from "../../src/overlay/Joystick.js";
import { AnalogJoystick } from "../../src/overlay/AnalogJoystick.js";
import { SkillButton } from "../../src/overlay/SkillButton.js";
import { wireJoystickToElements, wireSkillButtonToElement } from "../../src/overlay/dom-wiring.js";
import { HapticPatternName } from "../../src/services/HapticPatterns.js";
import { releaseWhenInactive } from "../../src/overlay/input-lifecycle.js";

let touching = false;

afterEach(async (): Promise<void> => {
  if (touching) await cdp().send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  touching = false;
  await commands.cameraPointer("up", 0, 0);
  await userEvent.cleanup();
  document.body.replaceChildren();
});

/** Real controls and native pointer capture; the key sink records what a consumer receives. */
function buttonRig(doc: Document = document): { element: HTMLButtonElement; button: SkillButton; events: string[]; dispose: () => void } {
  const element = doc.body.appendChild(doc.createElement("button"));
  element.style.cssText = "position:fixed;left:20px;top:20px;width:160px;height:100px;touch-action:none";
  element.textContent = "Dash";
  const events: string[] = [];
  const refuse = (): never => { throw new Error("TEST_UNEXPECTED_ACTION: key binding emitted another action"); };
  const button = new SkillButton({ id: "dash", key: "Shift", code: "ShiftLeft", haptic: HapticPatternName.Pop,
    heldModifiers: [], navigate: undefined, runCommand: undefined, mouseButton: undefined },
  (key): void => { events.push(`down:${key}`); }, (key): void => { events.push(`up:${key}`); },
  (): void => {}, refuse, refuse, refuse);
  const dispose = wireSkillButtonToElement(element, button);
  return { element, button, events, dispose };
}

describe("shared overlay input lifecycle", () => {
  it("preserves analogue heading and scaled strength through native DOM dragging", async (): Promise<void> => {
    const base = document.body.appendChild(document.createElement("div"));
    base.style.cssText = "position:fixed;left:20px;top:20px;width:160px;height:160px;touch-action:none";
    const knob = base.appendChild(document.createElement("div"));
    const joystick = new AnalogJoystick();
    const dispose = wireJoystickToElements(base, knob, 80, joystick);
    await commands.cameraPointer("down", 124, 132);
    expect(joystick.x).toBeCloseTo(0.3);
    expect(joystick.y).toBeCloseTo(0.4);
    expect(joystick.magnitude()).toBeCloseTo((0.5 - 0.18) / 0.82);
    await commands.cameraPointer("move", 108, 100);
    expect(joystick.magnitude()).toBe(0);
    await commands.cameraPointer("move", 196, 228);
    expect(joystick.x).toBeCloseTo(0.6);
    expect(joystick.y).toBeCloseTo(0.8);
    expect(joystick.magnitude()).toBe(1);
    expect(knob.style.transform).toBe("translate(72px, 72px)");
    await commands.cameraPointer("up", 196, 228);
    expect(joystick.active).toBe(false);
    expect(joystick.magnitude()).toBe(0);
    expect(knob.style.transform).toBe("translate(0px, 0px)");
    dispose();
  });

  it("keeps joystick keys and its visual position owned by the first finger", async (): Promise<void> => {
    const base = document.body.appendChild(document.createElement("div"));
    base.style.cssText = "position:fixed;left:20px;top:20px;width:160px;height:160px;touch-action:none";
    const knob = base.appendChild(document.createElement("div"));
    const held = new Set<string>();
    const joystick = new Joystick((key): void => { held.add(key); }, (key): void => { held.delete(key); });
    const dispose = wireJoystickToElements(base, knob, 80, joystick);
    const frame = window.frameElement;
    if (frame === null) throw new Error("TEST_FRAME_MISSING: native touch needs the browser test iframe");
    const origin = frame.getBoundingClientRect();
    const first = { id: 1, x: origin.x + 160, y: origin.y + 100 };
    const second = { id: 2, x: origin.x + 100, y: origin.y + 160 };
    await cdp().send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [first] });
    touching = true;
    expect([...held]).toEqual(["d"]);
    expect(knob.style.transform).toBe("translate(60px, 0px)");
    await cdp().send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [first, second] });
    expect([...held]).toEqual(["d"]);
    expect(knob.style.transform).toBe("translate(60px, 0px)");
    // the second finger dragged across the held base to (0, -0.75), where it would press w and move
    // the knob to translate(0px, -60px) if the base followed it, moves nothing: the first still steers
    const dragged = { id: 2, x: origin.x + 100, y: origin.y + 40 };
    await cdp().send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [first, dragged] });
    expect([...held]).toEqual(["d"]);
    expect(knob.style.transform).toBe("translate(60px, 0px)");
    await cdp().send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [dragged] });
    expect([...held]).toEqual(["d"]);
    expect(knob.style.transform).toBe("translate(60px, 0px)");
    await cdp().send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    touching = false;
    expect([...held]).toEqual([]);
    expect(knob.style.transform).toBe("translate(0px, 0px)");
    dispose();
  });

  it("releases an action when native pointer capture is lost before pointer-up", async (): Promise<void> => {
    const { element, button, events } = buttonRig();
    await commands.cameraPointer("down", 60, 60);
    // The next native event processes pending capture before it can be lost.
    await commands.cameraPointer("move", 70, 60);
    expect(button.isHolding()).toBe(true);
    element.releasePointerCapture(1);
    await commands.cameraPointer("move", 80, 60);
    expect(element.hasPointerCapture(1)).toBe(false);
    expect(button.isHolding()).toBe(false);
    expect(element.classList.contains("is-active")).toBe(false);
    expect(events).toEqual(["down:Shift", "up:Shift"]);
  });
  it("disposes a held action and ignores subsequent native presses", async (): Promise<void> => {
    const { element, button, events, dispose } = buttonRig();
    await commands.cameraPointer("down", 60, 60);
    expect(button.isHolding()).toBe(true);
    dispose();
    expect(button.isHolding()).toBe(false);
    expect(element.hasPointerCapture(1)).toBe(false);
    await commands.cameraPointer("up", 60, 60);
    await userEvent.click(element);
    element.focus();
    await userEvent.keyboard("[Space]");
    expect(events).toEqual(["down:Shift", "up:Shift"]);
  });
  it("rejects a detached document and leaves visible-page input alone", (): void => {
    const detached = document.implementation.createHTMLDocument();
    expect(() => releaseWhenInactive(detached, (): void => {})).toThrow("INPUT_WINDOW_MISSING");
    let releases = 0;
    const unsubscribe = releaseWhenInactive(document, (): void => { releases++; });
    expect(document.hidden).toBe(false);
    document.dispatchEvent(new Event("visibilitychange"));
    expect(releases).toBe(0);
    unsubscribe();
    window.dispatchEvent(new Event("blur"));
    window.dispatchEvent(new Event("pagehide"));
    document.dispatchEvent(new Event("visibilitychange"));
    expect(releases).toBe(0);
  });

  it("releases a held action during the document's native hidden transition", async (): Promise<void> => {
    const frame = document.body.appendChild(document.createElement("iframe"));
    const doc = frame.contentDocument;
    if (doc === null) throw new Error("TEST_DOCUMENT_MISSING: same-origin frame has no document");
    let button: SkillButton;
    let heldOnHidden = false;
    let releasedOnHidden = false;
    // Arm before the production listener and measure after it, isolating visibility from pagehide.
    doc.addEventListener("visibilitychange", (): void => {
      if (!doc.hidden) return;
      button.press();
      heldOnHidden = button.isHolding();
    });
    const rig = buttonRig(doc);
    button = rig.button;
    doc.addEventListener("visibilitychange", (): void => {
      if (doc.hidden) releasedOnHidden = !button.isHolding();
    });
    // Navigating retires the old Document. Its visibility is browser-owned, never patched.
    const loaded = new Promise<void>(resolve => frame.addEventListener("load", (): void => { resolve(); }, { once: true }));
    frame.srcdoc = "<!doctype html><title>New document</title>";
    await loaded;
    expect(doc.hidden).toBe(true);
    expect(heldOnHidden).toBe(true);
    expect(releasedOnHidden).toBe(true);
    expect(button.isHolding()).toBe(false);
    expect(rig.events).toEqual(["down:Shift", "up:Shift"]);
  });

  it("ignores right mouse and unrelated keys, and retains a key after its pointer lifts", async (): Promise<void> => {
    const { element, button, events } = buttonRig();
    await userEvent.click(element, { button: "right" });
    expect(button.isHolding()).toBe(false);
    element.focus();
    await userEvent.keyboard("x");
    expect(events).toEqual([]);
    await commands.cameraPointer("down", 60, 60);
    await userEvent.keyboard("[Enter>][Space>]");
    await commands.cameraPointer("up", 60, 60);
    expect(button.isHolding()).toBe(true);
    await userEvent.keyboard("[/Enter]");
    expect(button.isHolding()).toBe(true);
    await userEvent.keyboard("[/Space]");
    expect(button.isHolding()).toBe(false);
    expect(events).toEqual(["down:Shift", "up:Shift"]);
  });
  it("releases a held action and native capture on window blur", async (): Promise<void> => {
    const { element, button, events } = buttonRig();
    await commands.cameraPointer("down", 60, 60);
    expect(button.isHolding()).toBe(true);
    window.dispatchEvent(new Event("blur"));
    expect(button.isHolding()).toBe(false);
    expect(element.classList.contains("is-active")).toBe(false);
    expect(events).toEqual(["down:Shift", "up:Shift"]);
  });

  it("returns a displaced joystick to rest on pagehide", async (): Promise<void> => {
    const base = document.body.appendChild(document.createElement("div"));
    base.style.cssText = "position:fixed;left:20px;top:20px;width:160px;height:160px;touch-action:none";
    const knob = base.appendChild(document.createElement("div"));
    const held = new Set<string>();
    const joystick = new Joystick((key): void => { held.add(key); }, (key): void => { held.delete(key); });
    const dispose = wireJoystickToElements(base, knob, 80, joystick);
    await commands.cameraPointer("down", 160, 100);
    expect([...held]).toEqual(["d"]);
    window.dispatchEvent(new Event("pagehide"));
    expect([...held]).toEqual([]);
    expect(knob.style.transform).toBe("translate(0px, 0px)");
    dispose();
    await commands.cameraPointer("up", 160, 100);
    await commands.cameraPointer("down", 160, 100);
    expect([...held]).toEqual([]);
    expect(knob.style.transform).toBe("translate(0px, 0px)");
  });

  it("holds a focused action with Space and releases when focus moves", async (): Promise<void> => {
    const { element, button, events } = buttonRig();
    const other = document.body.appendChild(document.createElement("button"));
    element.focus();
    await userEvent.keyboard("[Space>]");
    expect(button.isHolding()).toBe(true);
    other.focus();
    expect(button.isHolding()).toBe(false);
    await userEvent.keyboard("[/Space]");
    expect(events).toEqual(["down:Shift", "up:Shift"]);
  });

  it("keeps the first finger holding when a second finger lifts", async (): Promise<void> => {
    const { button, events } = buttonRig();
    const frame = window.frameElement;
    if (frame === null) throw new Error("TEST_FRAME_MISSING: native touch needs the browser test iframe");
    const origin = frame.getBoundingClientRect();
    const first = { id: 1, x: origin.x + 60, y: origin.y + 60 };
    const second = { id: 2, x: origin.x + 130, y: origin.y + 60 };
    await cdp().send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [first] });
    touching = true;
    expect(button.isHolding()).toBe(true);
    await cdp().send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [first, second] });
    expect(button.isHolding()).toBe(true);
    await cdp().send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [second] });
    expect(button.isHolding()).toBe(true);
    await cdp().send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    touching = false;
    expect(button.isHolding()).toBe(false);
    expect(events).toEqual(["down:Shift", "up:Shift"]);
  });
});
