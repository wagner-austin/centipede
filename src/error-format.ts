/**
 * Cause-chain–preserving error formatter.
 *
 * Node's global `fetch()` (undici) throws
 * `TypeError("fetch failed", { cause: <reason> })` for every
 * network-level failure: DNS resolution, TLS handshake,
 * `ECONNREFUSED`, `ECONNRESET`, abort, etc. The `.message` on the
 * outer `TypeError` is the literal string `"fetch failed"` —
 * information-free. The actual reason lives in `.cause`. The
 * canonical-but-wrong capture pattern
 * `err instanceof Error ? err.message : String(err)` discards
 * `.cause` and stores only `"fetch failed"`, reducing every
 * post-mortem to multi-step archaeology against
 * `docker logs`-shaped artefacts that may not exist anymore.
 *
 * `formatErrorChain` walks `Error.cause` recursively and joins
 * the messages of every `Error` in the chain with `": "`. Cycles
 * are short-circuited via an identity-based `seen` set so a
 * `cause` graph that loops back on itself terminates the walk
 * without infinite recursion. Non-`Error` causes terminate the
 * walk (their content is dropped to avoid mixing typed and
 * untyped payloads in a single string column). Non-`Error`
 * top-level inputs short-circuit to `String(input)`.
 *
 * The output is intentionally plain — no JSON encoding, no stack
 * trace, no error name prefix. It is meant for storage in
 * narrow string columns (e.g. `watcher_runs.error_message`) and
 * for inclusion in structured log events as a single field.
 * Callers that need the stack should log `err` directly through
 * the structured logger; this helper exists for the boundary
 * sites that store or surface a flat string.
 */

/**
 * Format an error and its cause chain into a single string.
 *
 * Args:
 *   err: The thrown value. May be an `Error`, a primitive, an
 *     object, `null`, or `undefined`.
 *
 * Returns:
 *   For non-`Error` inputs, the result of `String(err)`.
 *   For `Error` inputs, the `.message` of every `Error` in the
 *   `.cause` chain, in walk order, joined by `": "`. The walk
 *   stops at the first non-`Error` cause and at the first repeat
 *   (cycle detection). A message that already ends with the text of
 *   the chain below it carries that chain, so the chain is not
 *   repeated after it: a wrapper built as
 *   `new Error(\`x failed: ${formatErrorChain(inner)}\`, { cause: inner })`,
 *   which keeps the inner error reachable for its typed code, reads
 *   `x failed: <inner chain>` once (board task d4f2a874).
 */
export function formatErrorChain(err: unknown): string {
  if (!(err instanceof Error)) {
    return String(err);
  }
  const seen = new Set<Error>();
  const messages: string[] = [];
  let current: Error | undefined = err;
  while (current !== undefined && !seen.has(current)) {
    seen.add(current);
    messages.push(current.message);
    const next: unknown = current.cause;
    current = next instanceof Error ? next : undefined;
  }
  // Built from the innermost error outward, so each message is compared
  // with the whole chain below it.
  return messages.reduceRight((below, message) =>
    message.endsWith(below) ? message : `${message}: ${below}`,
  );
}
