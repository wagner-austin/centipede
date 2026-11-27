/**
 * Release held input when its page can no longer receive the matching release event.
 *
 * Args:
 *   doc: Document hosting the input surface.
 *   release: Idempotent release of every input held by that surface.
 *
 * Raises:
 *   Error: INPUT_WINDOW_MISSING when the document has no browsing context.
 */
export function releaseWhenInactive(doc: Document, release: () => void): void {
  const view = doc.defaultView;
  if (view === null) throw new Error("INPUT_WINDOW_MISSING: controls require an attached document");
  view.addEventListener("blur", release);
  view.addEventListener("pagehide", release);
  doc.addEventListener("visibilitychange", (): void => { if (doc.hidden) release(); });
}
