/**
 * On-screen and keyboard controls, lifted from the slime game's overlay and its console-button face.
 *
 * Slime quantises the stick into WASD keys because its server takes a direction; a centipede wants
 * how far the stick is pushed too, so the stick here reports its analogue offset (with slime's dead
 * zone) and the keyboard is the same thing at full push. Both turn into one wish, a heading in world
 * terms and a magnitude, through slime's camera-space-in, world-space-out rule: pushing up walks away
 * from the camera whichever way it faces.
 */
import type { Drive } from "./steering.ts";
import { releaseWhenInactive } from "./input-lifecycle.ts";

/** Held keys, case-normalised, with a press latch so a tap between two frames still counts. */
export class HeldKeys {
  private readonly keys = new Set<string>();
  private readonly presses = new Set<string>();

  down(key: string): void {
    const k = key.toLowerCase();
    if (!this.keys.has(k)) this.presses.add(k);
    this.keys.add(k);
  }

  up(key: string): void { this.keys.delete(key.toLowerCase()); }

  /** A key held when the tab loses focus never gets its keyup. */
  releaseAll(): void { this.keys.clear(); this.presses.clear(); }

  /** Whether the key went down since this was last asked, clearing the latch. */
  consumePress(key: string): boolean { return this.presses.delete(key.toLowerCase()); }

  has(key: string): boolean { return this.keys.has(key.toLowerCase()); }
}

/** Feed game keys into held state while preserving navigation and text input. */
export function wireKeys(target: Window, held: HeldKeys): void {
  target.addEventListener("keydown", e => {
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.target instanceof Element) {
      if (e.target.closest("input,textarea,select,[contenteditable]:not([contenteditable=false])")) return;
      if (e.key === " " && e.target.closest("button")) return;
    }
    if (!["w", "a", "s", "d", "arrowup", "arrowdown", "arrowleft", "arrowright", "shift", " "].includes(e.key.toLowerCase())) return;
    if (e.key === " " || e.key.startsWith("Arrow")) e.preventDefault();
    held.down(e.key);
  });
  target.addEventListener("keyup", e => held.up(e.key));
  target.addEventListener("focusin", () => held.releaseAll());
  releaseWhenInactive(target.document, () => held.releaseAll());
}

/** The named vibration patterns, in milliseconds. */
export const HAPTICS = { pop: 50, loot: 35, error: [50, 100, 50], tick: 12 };

/** Something that vibrates: navigator.vibrate's shape. */
export interface Vibrate { (pattern: VibratePattern): boolean }

/**
 * How to vibrate on this browser: navigator.vibrate where the platform has it, and nothing where it
 * has none (iPhone Safari), which is that platform's defined behaviour rather than a failure.
 */
export function platformVibrate(nav: Navigator): Vibrate {
  return "vibrate" in nav ? (pattern): boolean => nav.vibrate(pattern) : (): boolean => false;
}

/** Plays named haptic patterns. */
export class Haptics {
  private readonly vibrate: Vibrate;

  constructor(vibrate: Vibrate) { this.vibrate = vibrate; }

  /** Play a pattern; whether the platform vibrated. */
  play(name: keyof typeof HAPTICS): boolean { return this.vibrate(HAPTICS[name]); }
}

export const DEAD_ZONE_FRACTION = 0.18;
const STICK_MAX_FRACTION = 0.9;

/** The joystick's state: its offset normalised to the base's radius, right and down positive. */
export class Stick {
  x = 0;
  y = 0;
  active = false;

  /** A new offset, capped at the rim. */
  update(nx: number, ny: number): void {
    const mag = Math.hypot(nx, ny);
    const k = mag > 1 ? 1 / mag : 1;
    this.x = nx * k; this.y = ny * k; this.active = true;
  }

  release(): void { this.x = 0; this.y = 0; this.active = false; }

  /** The push beyond the dead zone, rescaled to 0..1. */
  magnitude(): number {
    const m = Math.hypot(this.x, this.y);
    return m < DEAD_ZONE_FRACTION ? 0 : (m - DEAD_ZONE_FRACTION) / (1 - DEAD_ZONE_FRACTION);
  }
}

/** Drive a stick from pointer events on its base, moving the knob; one pointer at a time. */
export function wireStick(base: HTMLElement, knob: HTMLElement, stick: Stick, onTouch: () => void): void {
  let activePointer: number | null = null;
  const move = (e: PointerEvent): void => {
    const rect = base.getBoundingClientRect();
    const nx = (e.clientX - (rect.left + rect.width / 2)) / (rect.width / 2);
    const ny = (e.clientY - (rect.top + rect.height / 2)) / (rect.height / 2);
    const r = rect.width / 2, m = Math.hypot(nx, ny), k = m > STICK_MAX_FRACTION ? STICK_MAX_FRACTION / m : 1;
    knob.style.transform = `translate(${nx * k * r}px, ${ny * k * r}px)`;
    stick.update(nx, ny);
  };
  const reset = (): void => {
    const pointer = activePointer;
    activePointer = null;
    if (pointer !== null && base.hasPointerCapture(pointer)) base.releasePointerCapture(pointer);
    knob.style.transform = "translate(0px, 0px)";
    stick.release();
  };
  const release = (e: PointerEvent): void => { if (activePointer === e.pointerId) reset(); };
  base.addEventListener("pointerdown", e => {
    if (activePointer !== null || e.button !== 0) return;
    activePointer = e.pointerId;
    base.setPointerCapture(e.pointerId);
    onTouch();
    move(e);
  });
  base.addEventListener("pointermove", e => { if (activePointer === e.pointerId) move(e); });
  base.addEventListener("pointerup", release);
  base.addEventListener("pointercancel", release);
  base.addEventListener("lostpointercapture", release);
  releaseWhenInactive(base.ownerDocument, reset);
}

export const PRESSED_CLASS = "is-active";

/** A held button: press and release are re-entrant, one press per touch, and a stray release does nothing. */
export function wireButton(el: HTMLElement, haptics: Haptics, press: () => void, release: () => void): void {
  let pointer: number | null = null;
  const keys = new Set<string>();
  let holding = false;
  const sync = (): void => {
    const next = pointer !== null || keys.size > 0;
    if (next === holding) return;
    holding = next;
    el.classList.toggle(PRESSED_CLASS, next);
    if (next) { haptics.play("pop"); press(); }
    else release();
  };
  el.addEventListener("pointerdown", e => {
    if (pointer !== null || e.button !== 0) return;
    pointer = e.pointerId;
    el.setPointerCapture(e.pointerId);
    sync();
  });
  const up = (e: PointerEvent): void => {
    if (pointer !== e.pointerId) return;
    pointer = null;
    if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId);
    sync();
  };
  el.addEventListener("pointerup", up);
  el.addEventListener("pointercancel", up);
  el.addEventListener("lostpointercapture", up);
  el.addEventListener("keydown", e => {
    if (e.key !== " " && e.key !== "Enter") return;
    e.preventDefault();
    keys.add(e.key);
    sync();
  });
  el.addEventListener("keyup", e => {
    keys.delete(e.key);
    sync();
  });
  const reset = (): void => {
    const previous = pointer;
    pointer = null;
    keys.clear();
    if (previous !== null && el.hasPointerCapture(previous)) el.releasePointerCapture(previous);
    sync();
  };
  el.addEventListener("blur", reset);
  releaseWhenInactive(el.ownerDocument, reset);
}

/** Design pixels; --u scales them to the screen. */
export const ACTION_RADIUS = 110;
const PRIMARY = { right: 28, bottom: 100, size: 100 }, SIDE_SIZE = 66;

/** A side action placed round the primary: its element and its angle clockwise from straight up. */
export interface SideAction { readonly el: HTMLElement; readonly degrees: number }

/** Lay out the primary action and its side actions at an equal radius round it (slime's action layout). */
export function layoutActions(primary: HTMLElement, sides: readonly SideAction[]): void {
  const set = (el: HTMLElement, right: number, bottom: number, size: number): void => {
    el.style.right = `calc(3% + var(--u) * ${right} + env(safe-area-inset-right))`;
    el.style.bottom = `calc(var(--u) * ${bottom} + env(safe-area-inset-bottom))`;
    el.style.width = el.style.height = `calc(var(--u) * ${size})`;
  };
  set(primary, PRIMARY.right, PRIMARY.bottom, PRIMARY.size);
  for (const { el, degrees } of sides) {
    const a = (degrees * Math.PI) / 180;
    set(el, PRIMARY.right + PRIMARY.size / 2 - ACTION_RADIUS * Math.sin(a) - SIDE_SIZE / 2,
      PRIMARY.bottom + PRIMARY.size / 2 + ACTION_RADIUS * Math.cos(a) - SIDE_SIZE / 2, SIDE_SIZE);
  }
}

/** The fullscreen chip: hidden where the page cannot go fullscreen, else toggles it. */
export function wireFullscreen(el: HTMLElement, doc: Document): void {
  el.hidden = !doc.fullscreenEnabled;
  el.addEventListener("click", () => {
    if (doc.fullscreenElement !== null) void doc.exitFullscreen();
    else void doc.documentElement.requestFullscreen({ navigationUI: "hide" });
  });
}

/** A push on the screen: right and down positive, and how hard (0..1). */
export interface Push { readonly x: number; readonly y: number; readonly mag: number }

/** The screen push from the keys at full push (opposing keys cancel), else from the stick, else none. */
export function screenPush(stick: Stick, held: HeldKeys): Push | null {
  const x = Number(held.has("d") || held.has("arrowright")) - Number(held.has("a") || held.has("arrowleft"));
  const y = Number(held.has("s") || held.has("arrowdown")) - Number(held.has("w") || held.has("arrowup"));
  if (x !== 0 || y !== 0) return { x, y, mag: 1 };
  const mag = stick.magnitude();
  return mag > 0 ? { x: stick.x, y: stick.y, mag } : null;
}

/**
 * Camera space in, world space out. The camera sits at azimuth `az` round its target, so it looks
 * along -(sin az, cos az); up on the screen is that way, right is (cos az, -sin az).
 */
export function worldWish(push: Push | null, az: number): Drive | null {
  if (!push) return null;
  const dx = push.x * Math.cos(az) + push.y * Math.sin(az);
  const dz = -push.x * Math.sin(az) + push.y * Math.cos(az);
  return { heading: Math.atan2(dx, dz), mag: push.mag };
}
