// On-screen and keyboard controls, lifted from the slime game's overlay (src/overlay/Joystick.ts,
// SkillButton.ts, dom-wiring.ts; src/client/held-keys.ts, game-keys.ts, input.ts, action-layout.ts;
// src/services/HapticPatterns.ts; src/boot/fullscreen.ts) and its console-button face.
//
// What changed: slime quantises the stick into WASD keys because its server takes a direction; a
// centipede wants how far the stick is pushed too, so the stick here reports its analogue offset
// (with slime's dead zone) and the keyboard is the same thing at full push. Both turn into one wish,
// a heading in world terms and a magnitude, through slime's camera-space-in, world-space-out rule:
// pushing up walks away from the camera whichever way it faces.

// ---------- held keys (slime HeldKeys) ----------
// Case-normalised, with a press latch so a tap that goes down and up between two frames still counts.
export class HeldKeys {
  constructor() { this.keys = new Set(); this.presses = new Set(); }
  down(key) {
    const k = key.toLowerCase();
    if (!this.keys.has(k)) this.presses.add(k);
    this.keys.add(k);
  }
  up(key) { this.keys.delete(key.toLowerCase()); }
  // a key held when the tab loses focus never gets its keyup
  releaseAll() { this.keys.clear(); this.presses.clear(); }
  consumePress(key) { return this.presses.delete(key.toLowerCase()); }
  has(key) { return this.keys.has(key.toLowerCase()); }
}

export function wireKeys(target, held) {
  target.addEventListener("keydown", e => {
    if (e.key === "Tab" || e.key === " " || e.key.startsWith("Arrow")) e.preventDefault();
    held.down(e.key);
  });
  target.addEventListener("keyup", e => held.up(e.key));
  target.addEventListener("blur", () => held.releaseAll());
}

// ---------- haptics (slime HapticPatterns) ----------
const HAPTICS = { pop: 50, loot: 35, error: [50, 100, 50], tick: 12 };
// navigator.vibrate is absent on some browsers (iPhone Safari): no vibration then, never an exception.
export function haptic(name) {
  if (typeof navigator.vibrate !== "function") return false;
  return navigator.vibrate(HAPTICS[name]);
}

// ---------- the stick (slime Joystick + wireJoystickToElements) ----------
export const DEAD_ZONE_FRACTION = 0.18;
const STICK_MAX_FRACTION = 0.9;

export class Stick {
  constructor() { this.x = 0; this.y = 0; this.active = false; }
  // offsets normalised to the base's radius, right and down positive
  update(nx, ny) {
    const mag = Math.hypot(nx, ny);
    const k = mag > 1 ? 1 / mag : 1;
    this.x = nx * k; this.y = ny * k; this.active = true;
  }
  release() { this.x = 0; this.y = 0; this.active = false; }
  // push beyond the dead zone, rescaled to 0..1
  magnitude() {
    const m = Math.hypot(this.x, this.y);
    return m < DEAD_ZONE_FRACTION ? 0 : (m - DEAD_ZONE_FRACTION) / (1 - DEAD_ZONE_FRACTION);
  }
}

export function wireStick(base, knob, stick, onTouch) {
  let activePointer = null;
  const move = e => {
    const rect = base.getBoundingClientRect();
    const nx = (e.clientX - (rect.left + rect.width / 2)) / (rect.width / 2);
    const ny = (e.clientY - (rect.top + rect.height / 2)) / (rect.height / 2);
    const cap = STICK_MAX_FRACTION, r = rect.width / 2;
    const m = Math.hypot(nx, ny), k = m > cap ? cap / m : 1;
    knob.style.transform = `translate(${nx * k * r}px, ${ny * k * r}px)`;
    stick.update(nx, ny);
  };
  const release = e => {
    if (activePointer !== e.pointerId) return;
    activePointer = null;
    if (base.hasPointerCapture(e.pointerId)) base.releasePointerCapture(e.pointerId);
    knob.style.transform = "translate(0px, 0px)";
    stick.release();
  };
  base.addEventListener("pointerdown", e => {
    if (activePointer !== null) return;
    activePointer = e.pointerId;
    base.setPointerCapture(e.pointerId);
    onTouch?.();
    move(e);
  });
  base.addEventListener("pointermove", e => { if (activePointer === e.pointerId) move(e); });
  base.addEventListener("pointerup", release);
  base.addEventListener("pointercancel", release);
  base.addEventListener("lostpointercapture", release);
}

// ---------- buttons (slime SkillButton + wireSkillButtonToElement) ----------
export const PRESSED_CLASS = "is-active";

// press/release are re-entrant: one press per touch, and a stray release does nothing
export function wireButton(el, { press, release, haptics = "pop" }) {
  let holding = false;
  el.addEventListener("pointerdown", e => {
    el.setPointerCapture(e.pointerId);
    el.classList.add(PRESSED_CLASS);
    if (holding) return;
    holding = true;
    haptic(haptics);
    press?.();
  });
  const up = e => {
    if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId);
    el.classList.remove(PRESSED_CLASS);
    if (!holding) return;
    holding = false;
    release?.();
  };
  el.addEventListener("pointerup", up);
  el.addEventListener("pointercancel", up);
  el.addEventListener("lostpointercapture", up);
}

// ---------- layout (slime action-layout: equal-radius side actions round the primary) ----------
// Design pixels; --u scales them to the screen. Angles clockwise from straight up.
export const ACTION_RADIUS = 110;
const PRIMARY = { right: 28, bottom: 100, size: 100 }, SIDE_SIZE = 66;

export function layoutActions(primary, sides) {
  const set = (el, right, bottom, size) => {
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

// ---------- fullscreen chip (slime wireFullscreenToggle) ----------
export function wireFullscreen(el) {
  el.hidden = document.fullscreenEnabled !== true;
  if (el.hidden) return;
  el.addEventListener("click", () => {
    if (document.fullscreenElement !== null) { void document.exitFullscreen(); return; }
    void document.documentElement.requestFullscreen({ navigationUI: "hide" });
  });
}

// ---------- the wish (slime intentFromKeys, made analogue) ----------
const KEY_DIRS = { w: [0, -1], arrowup: [0, -1], s: [0, 1], arrowdown: [0, 1], a: [-1, 0], arrowleft: [-1, 0], d: [1, 0], arrowright: [1, 0] };

// Screen offset (right, down) from the stick, or from the keys at full push; opposing keys cancel.
export function screenPush(stick, held) {
  let x = 0, y = 0;
  for (const [k, [dx, dy]] of Object.entries(KEY_DIRS)) if (held.has(k)) { x += dx; y += dy; }
  x = Math.sign(x); y = Math.sign(y);
  if (x !== 0 || y !== 0) return { x, y, mag: 1 };
  const mag = stick.magnitude();
  return mag > 0 ? { x: stick.x, y: stick.y, mag } : null;
}

// Camera space in, world space out. The camera sits at azimuth `az` round its target, so it looks
// along -(sin az, cos az); up on the screen is that way, right is (cos az, -sin az).
export function worldWish(push, az) {
  if (!push) return null;
  const dx = push.x * Math.cos(az) + push.y * Math.sin(az);
  const dz = -push.x * Math.sin(az) + push.y * Math.cos(az);
  return { heading: Math.atan2(dx, dz), mag: push.mag };
}
