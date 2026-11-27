/**
 * Dependency-injection contracts for the overlay components.
 *
 * Every overlay component takes its callbacks via constructor
 * DI — no module-level event emitter, no global side effect.
 * Tests pass per-case recorders implementing the protocols;
 * production wires the recorders to
 * :class:`PeerSession.sendKeyDown` / ``.sendKeyUp`` and
 * :func:`HapticService.vibratePattern`.
 */

import type { HapticPatternName } from "../services/HapticPatterns.js";

/**
 * Called by an overlay component when a key needs to be pressed
 * on the host. Production wires this to
 * :class:`PeerSession.sendKeyDown`.
 */
export interface KeyDownSink {
  (key: string, code: string): void;
}

/**
 * Called by an overlay component when a held key needs to be
 * released. Production wires this to
 * :class:`PeerSession.sendKeyUp`.
 */
export interface KeyUpSink {
  (key: string, code: string): void;
}

/**
 * Called by an overlay component for per-press haptic feedback.
 * Production wires this to
 * :func:`HapticService.vibratePattern`.
 */
export interface HapticPulseSink {
  (name: HapticPatternName): void;
}

/**
 * Bundle of every callback an overlay component consumes.
 */
export interface OverlayCallbacks {
  readonly onKeyDown: KeyDownSink;
  readonly onKeyUp: KeyUpSink;
  readonly onHaptic: HapticPulseSink;
}
