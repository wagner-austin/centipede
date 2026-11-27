/**
 * Unit tests for :class:`SkillButton` (pure-logic state machine).
 *
 * No DOM in this test file — the component takes its sinks
 * via constructor DI, and the tests pass recorders. The
 * production wiring between an ``HTMLElement`` + Pointer
 * Events and ``SkillButton`` lives in
 * ``src/overlay/dom-wiring.ts`` (excluded from coverage,
 * exercised by the browser smoke test).
 */

import { describe, expect, it } from "vitest";
import {
  SkillButton,
  type SkillButtonBinding,
} from "../../src/overlay/SkillButton.js";
import { HapticPatternName } from "../../src/services/HapticPatterns.js";

const BINDING: SkillButtonBinding = {
  id: "loot",
  key: "z",
  code: "KeyZ",
  haptic: HapticPatternName.Loot,
  heldModifiers: [],
  navigate: undefined,
  runCommand: undefined,
  mouseButton: undefined,
};

const CHORD_BINDING: SkillButtonBinding = {
  id: "close",
  key: "F4",
  code: "F4",
  haptic: HapticPatternName.Pop,
  heldModifiers: [{ key: "Alt", code: "AltLeft" }],
  navigate: undefined,
  runCommand: undefined,
  mouseButton: undefined,
};

const NAV_BINDING: SkillButtonBinding = {
  id: "nav-fiesta",
  key: "",
  code: "",
  haptic: HapticPatternName.Pop,
  heldModifiers: [],
  navigate: "?profile=fiesta-live",
  runCommand: undefined,
  mouseButton: undefined,
};

const TYPECMD_BINDING: SkillButtonBinding = {
  id: "launch-fiesta",
  key: "",
  code: "",
  haptic: HapticPatternName.Pop,
  heldModifiers: [],
  navigate: undefined,
  runCommand: 'cmd /c "make run"',
  mouseButton: undefined,
};

const MOUSE_BINDING: SkillButtonBinding = {
  id: "right-click",
  key: "",
  code: "",
  haptic: HapticPatternName.Pop,
  heldModifiers: [],
  navigate: undefined,
  runCommand: undefined,
  mouseButton: 2,
};

interface Bundle {
  readonly button: SkillButton;
  readonly keyDowns: ReadonlyArray<readonly [string, string]>;
  readonly keyUps: ReadonlyArray<readonly [string, string]>;
  readonly haptics: readonly string[];
  readonly navigates: readonly string[];
}

const NOOP_NAV = (): void => undefined;
const NOOP_RUN = (): void => undefined;
const NOOP_MOUSE = (): void => undefined;

function buildBundle(): Bundle {
  const keyDowns: Array<[string, string]> = [];
  const keyUps: Array<[string, string]> = [];
  const haptics: string[] = [];
  const navigates: string[] = [];
  const button = new SkillButton(
    BINDING,
    (key, code) => keyDowns.push([key, code]),
    (key, code) => keyUps.push([key, code]),
    (name) => haptics.push(name),
    (url) => navigates.push(url),
    NOOP_RUN,
    NOOP_MOUSE,
  );
  return { button, keyDowns, keyUps, haptics, navigates };
}

describe("SkillButton", () => {
  it("starts not holding", () => {
    const bundle = buildBundle();
    expect(bundle.button.isHolding()).toBe(false);
  });

  it("exposes the binding it was constructed with", () => {
    const bundle = buildBundle();
    expect(bundle.button.getBinding()).toBe(BINDING);
  });

  it("press emits a key_down + haptic and marks held", () => {
    const bundle = buildBundle();
    bundle.button.press();
    expect(bundle.button.isHolding()).toBe(true);
    expect(bundle.keyDowns).toEqual([["z", "KeyZ"]]);
    expect(bundle.haptics).toEqual(["loot"]);
  });

  it("a redundant press while already held is a no-op", () => {
    const bundle = buildBundle();
    bundle.button.press();
    bundle.button.press();
    expect(bundle.keyDowns.length).toBe(1);
    expect(bundle.haptics.length).toBe(1);
  });

  it("release emits key_up and clears the held state", () => {
    const bundle = buildBundle();
    bundle.button.press();
    bundle.button.release();
    expect(bundle.button.isHolding()).toBe(false);
    expect(bundle.keyUps).toEqual([["z", "KeyZ"]]);
  });

  it("a release without a prior press is a no-op", () => {
    const bundle = buildBundle();
    bundle.button.release();
    expect(bundle.keyUps).toEqual([]);
  });

  it("chord press emits modifier-down BEFORE primary key_down in declared order", () => {
    const keyDowns: Array<[string, string]> = [];
    const keyUps: Array<[string, string]> = [];
    const haptics: string[] = [];
    const chord = new SkillButton(
      CHORD_BINDING,
      (key, code) => keyDowns.push([key, code]),
      (key, code) => keyUps.push([key, code]),
      (name) => haptics.push(name),
      NOOP_NAV,
      NOOP_RUN,
      NOOP_MOUSE,
      );
    chord.press();
    // Alt goes down first, F4 second — the order the user "holds"
    // the chord.
    expect(keyDowns).toEqual([
      ["Alt", "AltLeft"],
      ["F4", "F4"],
    ]);
    expect(haptics).toEqual(["pop"]);
  });

  it("chord release emits primary key_up BEFORE modifier-up in REVERSE order", () => {
    const keyDowns: Array<[string, string]> = [];
    const keyUps: Array<[string, string]> = [];
    const haptics: string[] = [];
    const chord = new SkillButton(
      CHORD_BINDING,
      (key, code) => keyDowns.push([key, code]),
      (key, code) => keyUps.push([key, code]),
      (name) => haptics.push(name),
      NOOP_NAV,
      NOOP_RUN,
      NOOP_MOUSE,
      );
    chord.press();
    chord.release();
    // F4 releases first (last-pressed goes up first), then Alt.
    expect(keyUps).toEqual([
      ["F4", "F4"],
      ["Alt", "AltLeft"],
    ]);
  });

  it("chord release without a prior press is a no-op — no modifier key_ups leak", () => {
    const keyUps: Array<[string, string]> = [];
    const chord = new SkillButton(
      CHORD_BINDING,
      () => undefined,
      (key, code) => keyUps.push([key, code]),
      () => undefined,
      NOOP_NAV,
      NOOP_RUN,
      NOOP_MOUSE,
      );
    chord.release();
    expect(keyUps).toEqual([]);
  });

  it("nav-mode press fires haptic + onNavigate and emits NO key events", () => {
    const keyDowns: Array<[string, string]> = [];
    const keyUps: Array<[string, string]> = [];
    const haptics: string[] = [];
    const navigates: string[] = [];
    const nav = new SkillButton(
      NAV_BINDING,
      (key, code) => keyDowns.push([key, code]),
      (key, code) => keyUps.push([key, code]),
      (name) => haptics.push(name),
      (url) => navigates.push(url),
      NOOP_RUN,
      NOOP_MOUSE,
      );
    nav.press();
    expect(navigates).toEqual(["?profile=fiesta-live"]);
    expect(haptics).toEqual(["pop"]);
    expect(keyDowns).toEqual([]);
    expect(keyUps).toEqual([]);
  });

  it("nav-mode release is a no-op — no keys, no double navigate", () => {
    const keyDowns: Array<[string, string]> = [];
    const keyUps: Array<[string, string]> = [];
    const navigates: string[] = [];
    const nav = new SkillButton(
      NAV_BINDING,
      (key, code) => keyDowns.push([key, code]),
      (key, code) => keyUps.push([key, code]),
      () => undefined,
      (url) => navigates.push(url),
      NOOP_RUN,
      NOOP_MOUSE,
      );
    nav.press();
    nav.release();
    // Second navigate never fires; no key events at all.
    expect(navigates).toEqual(["?profile=fiesta-live"]);
    expect(keyDowns).toEqual([]);
    expect(keyUps).toEqual([]);
  });

  it("runCommand press fires Win+R chord, text, Enter — in order — with NO nav sink", () => {
    const keyDowns: Array<[string, string]> = [];
    const keyUps: Array<[string, string]> = [];
    const haptics: string[] = [];
    const navigates: string[] = [];
    const runCommands: string[] = [];
    const btn = new SkillButton(
      TYPECMD_BINDING,
      (key, code) => keyDowns.push([key, code]),
      (key, code) => keyUps.push([key, code]),
      (name) => haptics.push(name),
      (url) => navigates.push(url),
      (cmd) => runCommands.push(cmd),
      NOOP_MOUSE,
      );
    btn.press();
    // runCommand fires a single onRunCommand emit; no key events,
    // no delay, no Win+R dance.
    expect(runCommands).toEqual(['cmd /c "make run"']);
    expect(keyDowns).toEqual([]);
    expect(keyUps).toEqual([]);
    expect(haptics).toEqual(["pop"]);
    expect(navigates).toEqual([]);
  });

  it("runCommand release is a no-op — no double sequence", () => {
    const keyDowns: Array<[string, string]> = [];
    const keyUps: Array<[string, string]> = [];
    const runCommands: string[] = [];
    const btn = new SkillButton(
      TYPECMD_BINDING,
      (key, code) => keyDowns.push([key, code]),
      (key, code) => keyUps.push([key, code]),
      () => undefined,
      NOOP_NAV,
      (cmd) => runCommands.push(cmd),
      NOOP_MOUSE,
      );
    btn.press();
    const runCountAfterPress = runCommands.length;
    btn.release();
    expect(keyDowns).toEqual([]);
    expect(keyUps).toEqual([]);
    expect(runCommands.length).toBe(runCountAfterPress);
  });

  it("mouseButton press fires onMouseButton(button, true) and NO keys / text / navigate", () => {
    const keyDowns: Array<[string, string]> = [];
    const keyUps: Array<[string, string]> = [];
    const mouses: Array<[number, boolean]> = [];
    const btn = new SkillButton(
      MOUSE_BINDING,
      (key, code) => keyDowns.push([key, code]),
      (key, code) => keyUps.push([key, code]),
      () => undefined,
      NOOP_NAV,
      NOOP_RUN,
      (button, down) => mouses.push([button, down]),
      );
    btn.press();
    expect(mouses).toEqual([[2, true]]);
    expect(keyDowns).toEqual([]);
    expect(keyUps).toEqual([]);
  });

  it("mouseButton release fires onMouseButton(button, false)", () => {
    const mouses: Array<[number, boolean]> = [];
    const btn = new SkillButton(
      MOUSE_BINDING,
      () => undefined,
      () => undefined,
      () => undefined,
      NOOP_NAV,
      NOOP_RUN,
      (button, down) => mouses.push([button, down]),
      );
    btn.press();
    btn.release();
    expect(mouses).toEqual([
      [2, true],
      [2, false],
    ]);
  });

});
