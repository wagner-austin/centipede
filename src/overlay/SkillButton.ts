/**
 * One overlay button as pure logic — press emits key_down +
 * haptic; release emits key_up.
 *
 * No DOM access here. The class consumes only its callbacks +
 * a binding. The production DOM-event wiring (Pointer Events
 * on an HTMLElement, classList + setPointerCapture) lives in
 * ``dom-wiring.ts`` and is excluded from coverage so the
 * testable surface stays portable across jsdom + real
 * browsers.
 */

import type { HapticPatternName } from "../services/HapticPatterns.js";
import type {
  HapticPulseSink,
  KeyDownSink,
  KeyUpSink,
} from "./_test_hooks.js";

/**
 * One held modifier for a chord button. Structurally identical
 * to :interface:`OverlayHeldModifier` in ``overlay-spec.ts``,
 * repeated here to keep :class:`SkillButton` free of a schema
 * dependency.
 */
export interface HeldModifier {
  readonly key: string;
  readonly code: string;
}

/**
 * Static binding for one overlay button — the (id, key, code,
 * haptic) tuple every press emits, plus an optional list of
 * modifiers held around the primary press.
 *
 * The button carries its ``{key, code}`` pair DIRECTLY. No
 * per-game role indirection sits between the profile and the
 * wire — the DOM values here match
 * :type:`KeyboardEvent.key` + :type:`KeyboardEvent.code`, which
 * Vibeshine maps to a Windows VK server-side.
 */
/**
 * Sink invoked when a navigate-mode button is pressed. Production
 * wires it to ``(url) => window.location.assign(url)``; tests pass
 * a recorder.
 */
export interface NavigateSink {
  (url: string): void;
}

/**
 * Sink invoked when a runCommand-mode button emits its command
 * payload. Production wires it to
 * ``session.sendRunCommand(cmd)`` which ships a single
 * ``{type: "run_command"}`` message over the reliable input
 * channel; Vibeshine forks the string as a process on the user
 * desktop. Tests pass a recorder. Renamed 2026-07-10 —
 * previously ``TextSink``, when the same launcher-button path
 * emitted IME text after a Win+R chord and lost the focus race.
 */
export interface RunCommandSink {
  (cmd: string): void;
}

/**
 * Sink invoked by :class:`SkillButton.press` / ``.release`` for
 * mouse-click buttons. The production wiring passes
 * ``session.sendMouseDown(button, cursor.x, cursor.y)`` when
 * ``down`` is true and ``session.sendMouseUp(...)`` otherwise —
 * the sink reads the cursor position at fire time.
 */
export interface MouseButtonSink {
  (button: number, down: boolean): void;
}

export interface SkillButtonBinding {
  /** Unique id within the parent :interface:`OverlaySpec`. */
  readonly id: string;
  /** ``KeyboardEvent.key`` string (e.g. ``"1"``, ``"Escape"``). */
  readonly key: string;
  /** ``KeyboardEvent.code`` string (e.g. ``"Digit1"``, ``"Escape"``). */
  readonly code: string;
  /** Haptic recipe fired on press. */
  readonly haptic: HapticPatternName;
  /**
   * Modifiers held during the press. Empty for a plain single-key
   * button. When non-empty, ``press()`` emits ``key_down`` for
   * every entry in declared order before the primary
   * ``key_down``; ``release()`` emits ``key_up`` for every entry
   * in REVERSE after the primary ``key_up``. Windows chord
   * semantics (Alt+F4, Ctrl+W) surface through this path without
   * touching the wire protocol.
   */
  readonly heldModifiers: readonly HeldModifier[];
  /**
   * Optional URL to navigate to on press. When set, ``press()``
   * fires ``onHaptic`` and ``onNavigate`` and emits NO key
   * events; ``release()`` is a no-op. Used by the games-hub
   * launcher.
   */
  readonly navigate: string | undefined;
  /**
   * Optional Windows shell command. When set, ``press()`` emits a
   * single ``run_command`` message (see :interface:`RunCommandSink`)
   * which Vibeshine forks as a process on the user desktop, then
   * NOTHING ELSE. ``release()`` is a no-op.
   *
   * Replaced the older Win+R keyboard-emulation path (2026-07-10)
   * which suffered from Windows opening the Run dialog on the
   * primary monitor instead of the streamed virtual display, plus
   * a focus race between the text emit and the dialog appearing.
   */
  readonly runCommand: string | undefined;
  /**
   * Optional mouse-button index. When set, ``press()`` fires
   * ``onMouseButton(button, true)`` and ``release()`` fires
   * ``onMouseButton(button, false)``. Skips the key/chord path.
   */
  readonly mouseButton: number | undefined;
}

/**
 * A single overlay button's state machine.
 */
export class SkillButton {
  private holding: boolean;

  /**
   * Build a button bound to a key + haptic recipe.
   *
   * Args:
   *   binding: (id, key, code, haptic, heldModifiers, navigate) tuple.
   *   onKeyDown: Sink for the key_down emit.
   *   onKeyUp: Sink for the key_up emit.
   *   onHaptic: Sink for the press-feedback pulse.
   *   onNavigate: Sink for a nav-button press. Fires with the
   *     binding's ``navigate`` URL. Ignored when the binding
   *     has ``navigate === undefined`` (key-mode button).
   */
  constructor(
    private readonly binding: SkillButtonBinding,
    private readonly onKeyDown: KeyDownSink,
    private readonly onKeyUp: KeyUpSink,
    private readonly onHaptic: HapticPulseSink,
    private readonly onNavigate: NavigateSink,
    private readonly onRunCommand: RunCommandSink,
    private readonly onMouseButton: MouseButtonSink,
  ) {
    this.holding = false;
  }

  /**
   * Whether the button is currently in the held state.
   *
   * Returns:
   *   true while the pointer is down on the button.
   */
  isHolding(): boolean {
    return this.holding;
  }

  /**
   * Read the binding the button was constructed with — useful
   * for the production DOM wiring and the tests.
   *
   * Returns:
   *   The :interface:`SkillButtonBinding`.
   */
  getBinding(): SkillButtonBinding {
    return this.binding;
  }

  /**
   * Begin a press. Re-entrant: a second press while already
   * holding is a no-op (matches the visual + state contract —
   * the user expects one keypress per touch).
   */
  press(): void {
    if (this.holding) {
      return;
    }
    this.holding = true;
    this.onHaptic(this.binding.haptic);
    // Compose runCommand + navigate: fire the run_command sink
    // FIRST so Vibeshine has the launch request in flight before
    // the SPA swaps its overlay via the hash. The games-hub
    // FIESTA button uses both at once: run FiestaOrchestrator on
    // the host + swap to the Fiesta overlay in one tap.
    if (this.binding.runCommand !== undefined) {
      this.onRunCommand(this.binding.runCommand);
    }
    if (this.binding.navigate !== undefined) {
      this.onNavigate(this.binding.navigate);
    }
    if (this.binding.mouseButton !== undefined) {
      // Mouse-click button — the sink resolves the current
      // cursor position (:class:`CursorState`) at fire time and
      // ships mouse_down at that (x, y). release() ships the
      // matching mouse_up.
      this.onMouseButton(this.binding.mouseButton, true);
      return;
    }
    if (
      this.binding.runCommand !== undefined ||
      this.binding.navigate !== undefined
    ) {
      // Action-mode button — no key/chord emit on the primary
      // ``{key, code}``. ``release()`` is a no-op.
      return;
    }
    for (const mod of this.binding.heldModifiers) {
      this.onKeyDown(mod.key, mod.code);
    }
    this.onKeyDown(this.binding.key, this.binding.code);
  }

  /**
   * End a press. Re-entrant: a release without a prior press
   * is a no-op so an out-of-order pointer event does not emit
   * an orphan key_up to Vibeshine. Modifiers release in REVERSE
   * declaration order so a chord like ``[Alt, F4]`` unwinds as
   * ``F4 up`` then ``Alt up`` — matching the Windows chord
   * unwind order that CloseWindow expects.
   */
  release(): void {
    if (!this.holding) {
      return;
    }
    this.holding = false;
    if (this.binding.mouseButton !== undefined) {
      // Mouse-click button — ship the matching mouse_up at
      // whatever cursor position the CursorState now holds.
      this.onMouseButton(this.binding.mouseButton, false);
      return;
    }
    if (
      this.binding.navigate !== undefined ||
      this.binding.runCommand !== undefined
    ) {
      // Action-mode button: press() already fired the full
      // runCommand + navigate flow; nothing held on the wire
      // to unwind.
      return;
    }
    this.onKeyUp(this.binding.key, this.binding.code);
    // Iterate the modifier list in reverse without indexed access
    // (noUncheckedIndexedAccess would type mods[i] as possibly
    // undefined and force an unreachable defensive branch).
    for (const mod of [...this.binding.heldModifiers].reverse()) {
      this.onKeyUp(mod.key, mod.code);
    }
  }
}
