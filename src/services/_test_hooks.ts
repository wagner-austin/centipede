/**
 * Dependency-injection hook surfaces for the Fiesta browser
 * services.
 *
 * Every service consumes ONE hooks bundle through its
 * constructor. Production wires real browser APIs via
 * :func:`buildHapticDeps` / :func:`buildAudioUnlockDeps` in
 * ``production-hooks.ts``; tests pass per-case fakes directly to
 * the constructor and never touch ``navigator`` / ``window`` /
 * ``Date.now`` / ``localStorage`` from inside the service.
 *
 * Constructor DI (not the module-level slot pattern used by
 * cloudflared/) keeps a single test from contaminating another
 * via shared state — every service instance owns its own deps.
 *
 * No `any`, no casts: every hook is a strict Protocol-shape
 * interface so test fakes catch missing methods at compile
 * time.
 */

// ---------------------------------------------------------------------------
// Haptic service dependencies
// ---------------------------------------------------------------------------

/**
 * Real-world contract the haptic service consumes.
 *
 * The interface mirrors the browser surface 1:1 (no broader
 * "Browser" abstraction) so production can implement each method
 * as a 1-line forwarder and the protocol shape stays honest.
 */
export interface HapticDeps {
  /**
   * Trigger a vibration matching the Web Vibration API.
   *
   * Args:
   *   pattern: Single duration in ms OR an alternating ON/OFF
   *     schedule.
   *
   * Returns:
   *   true if the platform accepted the pattern; false if it
   *   rejected the call or vibration is unavailable.
   */
  vibrate(pattern: number | number[]): boolean;

  /**
   * Read the user's reduced-motion accessibility preference.
   *
   * Returns:
   *   true when ``prefers-reduced-motion: reduce`` matches.
   */
  prefersReducedMotion(): boolean;

  /**
   * Wall-clock milliseconds since the Unix epoch (Date.now).
   *
   * Returns:
   *   Current time in milliseconds.
   */
  now(): number;

  /**
   * Read a persisted string value by key.
   *
   * Args:
   *   key: Storage slot identifier.
   *
   * Returns:
   *   The stored string, or null when no value is stored.
   */
  storageGet(key: string): string | null;

  /**
   * Persist a string value under a key.
   *
   * Args:
   *   key: Storage slot identifier.
   *   value: New value to persist.
   */
  storageSet(key: string, value: string): void;
}

// ---------------------------------------------------------------------------
// AudioUnlock service dependencies
// ---------------------------------------------------------------------------

/**
 * Minimal Protocol shape of an AudioContext consumed by the
 * unlock service.
 *
 * Limited to the fields the service actually reads + the verbs
 * it actually invokes; matches the real ``AudioContext`` so
 * production passes contexts directly without an adapter.
 */
export interface AudioContextLike {
  /** Current AudioContext state — ``"suspended"`` is the gate. */
  readonly state: AudioContextState;

  /**
   * Resume a suspended context.
   *
   * Returns:
   *   A promise that resolves when the context state advances.
   */
  resume(): Promise<void>;

  /**
   * Register a statechange observer.
   *
   * Args:
   *   type: The DOM event type — always ``"statechange"`` here.
   *   listener: Callback fired when the context's state changes.
   */
  addEventListener(type: "statechange", listener: () => void): void;
}

/**
 * Real-world contract the audio-unlock service consumes.
 */
export interface AudioUnlockDeps {
  /**
   * Register a callback that fires on a user-activation gesture.
   *
   * Production binds to the HTML-activation events: touchend,
   * pointerup, click, keydown, mousedown (NOT touchstart /
   * pointerdown — those grant no activation per the HTML spec).
   *
   * Args:
   *   handler: Callback invoked for every activation gesture.
   */
  onActivation(handler: () => void): void;
}
