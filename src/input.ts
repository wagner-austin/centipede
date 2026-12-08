/** Keyboard and analogue thumb movement expressed in the centipede's body-relative coordinates. */
import type { HeldKeys } from "./client/held-keys.js";
import type { AnalogJoystick } from "./overlay/AnalogJoystick.js";
import { releaseWhenInactive } from "./overlay/input-lifecycle.js";
import type { Drive } from "./steering.js";

/** Reject remote-desktop actions if a local-game overlay binding requests one. */
export function refuseExternalAction(): never {
  throw new Error("CENTIPEDE_EXTERNAL_ACTION: local game controls cannot navigate, launch commands or forward remote mouse input");
}

/** Feed game keys into held state while preserving native navigation and text entry. */
export function wireKeys(target: Window, held: HeldKeys): () => void {
  const controller = new AbortController();
  const options = { signal: controller.signal };
  target.addEventListener("keydown", (event): void => {
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.target instanceof Element) {
      if (event.target.closest("input,textarea,select,[contenteditable]:not([contenteditable=false])")) return;
    }
    if (!["w", "a", "s", "d", "arrowup", "arrowdown", "arrowleft", "arrowright", "shift"].includes(event.key.toLowerCase())) return;
    if (event.key.startsWith("Arrow")) event.preventDefault();
    held.down(event.key);
  }, options);
  target.addEventListener("keyup", (event): void => { held.up(event.key); }, options);
  target.addEventListener("focusin", (): void => { held.releaseAll(); }, options);
  const releaseLifecycle = releaseWhenInactive(target.document, (): void => { held.releaseAll(); });
  return (): void => {
    controller.abort();
    releaseLifecycle();
    held.releaseAll();
  };
}

/** A screen-space push: right and down positive, strength from zero to one. */
export interface Push { readonly x: number; readonly y: number; readonly mag: number }

/** Opposing keyboard directions cancel; a nonzero keyboard direction takes precedence over the stick. */
export function screenPush(stick: AnalogJoystick, keys: HeldKeys): Push | null {
  const held = keys.held;
  const x = Number(held.has("d") || held.has("arrowright")) - Number(held.has("a") || held.has("arrowleft"));
  const y = Number(held.has("s") || held.has("arrowdown")) - Number(held.has("w") || held.has("arrowup"));
  if (x !== 0 || y !== 0) return { x, y, mag: 1 };
  const mag = stick.magnitude();
  return mag > 0 ? { x: stick.x, y: stick.y, mag } : null;
}

/** Downward unit-push threshold above which the stick engages slow reverse (~20 deg below horizontal). */
export const REVERSE_CONE = 0.35;

/**
 * Convert a screen-space stick or keyboard push into a body-relative drive command:
 * up drives forward along the current heading, left/right steer left/right relative to the body,
 * and pulling down past REVERSE_CONE engages slow reverse.
 *
 * Args:
 *   push (Push | null): the stick's or the keys' push, null when neither pushes.
 *
 * Returns:
 *   Drive | null: the body-relative drive command, null with no push.
 */
export function bodyDrive(push: Push | null): Drive | null {
  if (push === null) return null;
  const len = Math.hypot(push.x, push.y);
  if (len === 0) return null;
  const ux = push.x / len, uy = push.y / len;
  const throttle = uy > REVERSE_CONE ? -push.mag : push.mag;
  return { x: push.x, y: push.y, mag: push.mag, throttle, steer: -ux };
}
