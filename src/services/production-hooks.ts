/**
 * Production wiring for fiesta's own browser services: haptics and the
 * audio unlock.
 *
 * These are thin browser-API forwarders that turn ``navigator`` /
 * ``window`` / ``Date.now`` into the :mod:`./_test_hooks` contracts the
 * services consume; ``tests/production-hooks.browser.test.ts`` runs them
 * in a real chromium. They live beside the services rather than in
 * ``src/production-hooks.ts``, which wires the stream app, so a
 * repository that lifts ``src/services`` (idle) gets them without the
 * stream client that file imports.
 */

import type { AudioUnlockDeps, HapticDeps } from "./_test_hooks.js";

/**
 * The set of HTML user-activation event names that grant
 * transient activation per the HTML spec
 * (https://html.spec.whatwg.org/multipage/interaction.html#activation).
 *
 * ``touchstart`` and ``pointerdown`` (touch variant) are
 * deliberately excluded — they fire BEFORE the activation
 * window opens, so resuming an AudioContext inside their
 * handler still hits a ``NotAllowedError``.
 */
export const HTML_ACTIVATION_EVENTS: readonly string[] = [
  "touchend",
  "pointerup",
  "click",
  "keydown",
  "mousedown",
];

/**
 * Build the production :interface:`HapticDeps` bundle backed
 * by ``navigator.vibrate`` / ``window.matchMedia`` /
 * ``Date.now`` / ``window.localStorage``.
 *
 * Args:
 *   platform: Native vibration capability; absence returns platform rejection.
 *
 * Returns:
 *   The production haptic dependencies without emulated vibration.
 */
export function buildHapticDeps(platform: { vibrate?: (pattern: number | number[]) => boolean } = navigator): HapticDeps {
  return {
    vibrate: (pattern: number | number[]): boolean =>
      typeof platform.vibrate === "function" && platform.vibrate(pattern),
    prefersReducedMotion: (): boolean => {
      // Intentionally NOT gating the tap-feedback pulse on
      // ``prefers-reduced-motion``. Rationale (2026-07-10 after
      // observed ``outcome: "disabled"`` on every button press):
      // the vibration is a 25 ms confirmation pulse on a discrete
      // user gesture, not an animation. WCAG 2.1's reduced-motion
      // hook is about vestibular triggers (parallax, autoplay
      // scroll, animated backgrounds) — the intent is dampening
      // NON-essential motion. A tap-confirmation buzz on a
      // deliberate press is neither non-essential nor vestibular.
      // Kana-pop (whose HapticService we ported from) honored this
      // as a general-purpose app; fiesta is a targeted control
      // surface where the tap feedback IS the feature. If a user
      // wants to silence the pulse they can still set
      // ``localStorage['fiesta.haptics'] = "false"``, which the
      // service continues to honor.
      return false;
    },
    now: (): number => Date.now(),
    storageGet: (key: string): string | null =>
      window.localStorage.getItem(key),
    storageSet: (key: string, value: string): void => {
      window.localStorage.setItem(key, value);
    },
  };
}

/**
 * Build the production :interface:`AudioUnlockDeps` bundle.
 */
export function buildAudioUnlockDeps(): AudioUnlockDeps {
  return {
    onActivation(handler: () => void): void {
      for (const evt of HTML_ACTIVATION_EVENTS) {
        window.addEventListener(evt, handler, true);
      }
    },
  };
}
