/**
 * Production DOM wiring for the overlay state machines.
 *
 * Native pointer ownership, keyboard activation and page-inactivity release are exercised
 * in Chromium with real pointer capture. The state machines remain independent of the DOM.
 *
 * The boundary keeps:
 *   - the workspace's ``no-monkey-patching-globals`` rule
 *     happy (no PointerEvent polyfill in tests),
 *   - the overlay logic jsdom-portable (no DOM globals
 *     required to exercise state),
 *   - the production DOM mutation pattern centralised — every
 *     ``setPointerCapture`` / classList toggle / stick
 *     translate update lives here, not in component code.
 */

import type { SkillButton } from "./SkillButton.js";
import { releaseWhenInactive } from "./input-lifecycle.js";

/** The input surface shared by digital, analogue and mouse joysticks. */
export interface JoystickInput {
  updatePosition(normX: number, normY: number): void;
  release(): void;
}

/** CSS class flipped during a press for the depressed visual. */
export const PRESSED_CLASS = "is-active";

/**
 * Callback fired at the DOM boundary when the user physically
 * touches a button, BEFORE the state machine's ``press()`` runs.
 * Consumers use it for telemetry ("which button did the user
 * tap?") — the SkillButton itself has no id and no notion of
 * remote-log emission by design.
 */
export interface OnPressSink {
  (): void;
}

/**
 * Wire a real ``HTMLElement`` to a :class:`SkillButton` state
 * machine. Press → setPointerCapture + visual class + emit.
 * Release → release capture + clear class + emit.
 *
 * Args:
 *   element: The button element the user taps.
 *   button: State machine consuming the press/release calls.
 *   onPress: Optional side-channel called on every physical press
 *     (before ``button.press()``). Composition-root binds a
 *     telemetry emit here; internal callers can omit it.
 *
 * Returns:
 *   Dispose the control's subscriptions and release its held input.
 */
export function wireSkillButtonToElement(
  element: HTMLElement,
  button: SkillButton,
  onPress?: OnPressSink,
): () => void {
  const controller = new AbortController();
  const options = { signal: controller.signal };
  let pointer: number | null = null;
  const keys = new Set<string>();
  const sync = (): void => {
    const held = pointer !== null || keys.size > 0;
    element.classList.toggle(PRESSED_CLASS, held);
    if (held) button.press();
    else button.release();
  };
  element.addEventListener("pointerdown", (event: PointerEvent): void => {
    if (pointer !== null || event.button !== 0) return;
    pointer = event.pointerId;
    element.setPointerCapture(event.pointerId);
    if (onPress !== undefined) {
      onPress();
    }
    sync();
  }, options);
  const releaseButton = (event: PointerEvent): void => {
    if (pointer !== event.pointerId) return;
    pointer = null;
    if (element.hasPointerCapture(event.pointerId)) {
      element.releasePointerCapture(event.pointerId);
    }
    sync();
  };
  element.addEventListener("pointerup", releaseButton, options);
  element.addEventListener("pointercancel", releaseButton, options);
  element.addEventListener("lostpointercapture", releaseButton, options);
  element.addEventListener("keydown", (event): void => {
    if (event.key !== " " && event.key !== "Enter") return;
    event.preventDefault();
    keys.add(event.key);
    sync();
  }, options);
  element.addEventListener("keyup", (event): void => {
    keys.delete(event.key);
    sync();
  }, options);
  const reset = (): void => {
    const previous = pointer;
    pointer = null;
    keys.clear();
    if (previous !== null && element.hasPointerCapture(previous)) element.releasePointerCapture(previous);
    sync();
  };
  element.addEventListener("blur", reset, options);
  const unsubscribe = releaseWhenInactive(element.ownerDocument, reset);
  return (): void => {
    controller.abort();
    unsubscribe();
    reset();
  };
}

/**
 * Wire a base + stick element pair to a :class:`Joystick` state
 * machine. Pointer down/move → compute normalized offset →
 * update the joystick + the on-screen stick transform.
 * Pointer up/cancel → joystick.release + stick reset.
 *
 * Args:
 *   base: The joystick container element.
 *   stick: The visual stick child (whose ``transform`` is
 *     updated to follow the finger).
 *   radius: Joystick base radius in pixels (used to normalize
 *     the pointer offset).
 *   joystick: State machine.
 *
 * Returns:
 *   Dispose the control's subscriptions and release its held input.
 */
export function wireJoystickToElements(
  base: HTMLElement,
  stick: HTMLElement,
  radius: number,
  joystick: JoystickInput,
): () => void {
  const controller = new AbortController();
  const options = { signal: controller.signal };
  const STICK_MAX_FRACTION = 0.9;
  let activePointerId: number | null = null;

  const updateStick = (event: PointerEvent): void => {
    const rect = base.getBoundingClientRect();
    const centerX = rect.left + rect.width / 2;
    const centerY = rect.top + rect.height / 2;
    const dx = event.clientX - centerX;
    const dy = event.clientY - centerY;
    const normX = dx / (rect.width / 2);
    const normY = dy / (rect.height / 2);
    const cap = STICK_MAX_FRACTION;
    const stickX = Math.max(-cap, Math.min(cap, normX)) * radius;
    const stickY = Math.max(-cap, Math.min(cap, normY)) * radius;
    stick.style.transform = `translate(${stickX}px, ${stickY}px)`;
    joystick.updatePosition(normX, normY);
  };

  const reset = (): void => {
    const pointer = activePointerId;
    activePointerId = null;
    if (pointer !== null && base.hasPointerCapture(pointer)) base.releasePointerCapture(pointer);
    stick.style.transform = "translate(0px, 0px)";
    joystick.release();
  };
  const releaseStick = (event: PointerEvent): void => {
    if (activePointerId === event.pointerId) reset();
  };

  base.addEventListener("pointerdown", (event: PointerEvent): void => {
    if (activePointerId !== null || event.button !== 0) {
      return;
    }
    activePointerId = event.pointerId;
    base.setPointerCapture(event.pointerId);
    updateStick(event);
  }, options);
  base.addEventListener("pointermove", (event: PointerEvent): void => {
    if (activePointerId !== event.pointerId) {
      return;
    }
    updateStick(event);
  }, options);
  base.addEventListener("pointerup", releaseStick, options);
  base.addEventListener("pointercancel", releaseStick, options);
  base.addEventListener("lostpointercapture", releaseStick, options);
  const unsubscribe = releaseWhenInactive(base.ownerDocument, reset);
  return (): void => {
    controller.abort();
    unsubscribe();
    reset();
  };
}
