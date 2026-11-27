/**
 * Parsing a jsonb column into a record.
 */

export function parseJsonbObject(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null) {
    return {};
  }
  const result: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) {
    result[k] = v;
  }
  return result;
}

// ---------------------------------------------------------------------------
// Discriminated decoders (non-throwing, for HTTP boundary use)
// ---------------------------------------------------------------------------
//
// HTTP route handlers must distinguish 400 (bad input) from 500
// (internal failure). Throwing validators force the handler to
// catch — which conflicts with the no-try/catch-in-core-logic
// rule. The `DecodeOk<T> | DecodeErr` discriminated pair lets a handler
// branch on input validity without try/catch:
//
//   const decoded = tryString(value, "field");
//   if (!decoded.ok) { res.status(400).json({error: decoded.error}); return; }
//   use(decoded.value);
//
// The `try*` helpers mirror `require*` but never throw, so a
// caller can compose them into a fully discriminated decoder.

/** Successful decode result. */
