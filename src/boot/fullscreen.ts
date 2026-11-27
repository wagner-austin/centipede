/**
 * Fullscreen-toggle boot: the ⛶ chip is the page's one way into
 * fullscreen. A launch asks for neither fullscreen nor an orientation
 * (board task 18dda596): a PC switch launches from the arrow's tap, so
 * a request made there was granted and turned a phone to landscape on
 * every switch.
 *
 * A refused request or exit is NOT swallowed. Both calls used to end in
 * ``.catch(() => undefined)``, which discarded the browser's reason and
 * left a tap that did nothing with nothing saying why; the exit arm could
 * not even be reached, since Chromium does not refuse an exit while the
 * page is fullscreen. A refusal now surfaces as an unhandled rejection
 * carrying the browser's own error.
 */

/** The part of ``document`` the ⛶ chip reads and drives. */
export interface FullscreenPage {
  getElementById(id: string): HTMLElement | null;
  readonly fullscreenEnabled: boolean;
  readonly fullscreenElement: Element | null;
  exitFullscreen(): Promise<void>;
  readonly documentElement: {
    requestFullscreen(options?: FullscreenOptions): Promise<void>;
  };
}

/**
 * Bind the ⛶ chip.
 *
 * Args:
 *   page: The document; tests pass one whose fullscreen support they
 *     choose.
 */
export function wireFullscreenToggle(page: FullscreenPage = document): void {
  const fsToggle = page.getElementById("fs-toggle");
  if (fsToggle === null) {
    return;
  }
  fsToggle.hidden = page.fullscreenEnabled !== true;
  if (fsToggle.hidden) return;
  fsToggle.addEventListener("click", (): void => {
    if (page.fullscreenElement !== null) {
      void page.exitFullscreen();
      return;
    }
    // No orientation lock — portrait is a first-class way to play.
    void page.documentElement.requestFullscreen({ navigationUI: "hide" });
  });
}
