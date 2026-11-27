/**
 * Release input when a page can no longer receive the matching release event.
 *
 * Args:
 *   doc (Document): the document hosting the control.
 *   release (() => void): idempotently clears the control's active inputs.
 *
 * Raises:
 *   Error: INPUT_WINDOW_MISSING when the document has no browsing context.
 */
export function releaseWhenInactive(doc: Document, release: () => void): void {
  const view = doc.defaultView;
  if (view === null) throw new Error("INPUT_WINDOW_MISSING: controls require an attached document");
  view.addEventListener("blur", release);
  view.addEventListener("pagehide", release);
  doc.addEventListener("visibilitychange", () => { if (doc.hidden) release(); });
}
