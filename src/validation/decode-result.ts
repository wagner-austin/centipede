/**
 * The decode-result pattern: try narrowers that return
 * `DecodeOk<T> | DecodeErr` instead of throwing.
 *
 * This is the 400-vs-500 seam. A decode failure at an input boundary is
 * the caller's fault and must not reach jsonErrorMiddleware.
 */

import {
  formatErrorChain,
} from "../error-format.js";
import {
  describeType,
  isRecord,
} from "./predicates.js";

/**
 * Successful decode result carrying the decoded value.
 *
 * A decode result is written `DecodeOk<T> | DecodeErr` at each use: the
 * `ok` field discriminates the two, and no alias names the pair (board
 * task 34f7c8ba).
 */
export interface DecodeOk<T> {
  readonly ok: true;
  readonly value: T;
}

/**
 * Failed decode result with an error message.
 *
 * Attributes:
 *   ok: Always false.
 *   error: The failure as one sentence, the thrown value's whole cause
 *     chain for a failure :func:`tryAsync` or :func:`trySync` caught.
 *   cause: The value :func:`tryAsync` or :func:`trySync` caught, so a
 *     typed error's ``code`` survives the boundary (board task
 *     d4f2a874); absent for a failure :func:`decodeErr` describes, which
 *     caught nothing. Non-enumerable, as ``Error.cause`` itself is: an
 *     equality check, a spread and ``JSON.stringify`` read a failure by
 *     its ``ok`` and ``error`` alone, and the caught error is read by
 *     name where it is wanted.
 */
export interface DecodeErr {
  readonly ok: false;
  readonly error: string;
  readonly cause?: unknown;
}

/**
 * Construct a successful decode result.
 *
 * Args:
 *   value: The decoded value.
 *
 * Returns:
 *   A `DecodeOk<T>` wrapper.
 */
export function decodeOk<T>(value: T): DecodeOk<T> {
  return { ok: true, value };
}

/**
 * Construct a failed decode result.
 *
 * Args:
 *   error: Human-readable error message describing the failure.
 *
 * Returns:
 *   A `DecodeErr` wrapper.
 */
export function decodeErr(error: string): DecodeErr {
  return { ok: false, error };
}

/**
 * Non-throwing record check.
 *
 * Args:
 *   value: The value to check.
 *   context: Description for the error message.
 *
 * Returns:
 *   `decodeOk(value)` when value is a record; `decodeErr(...)`
 *   otherwise.
 */
export function tryRecord(
  value: unknown,
  context: string,
): DecodeOk<Readonly<Record<string, unknown>>> | DecodeErr {
  if (!isRecord(value)) {
    return decodeErr(`${context} must be a JSON object`);
  }
  return decodeOk(value);
}

/**
 * Non-throwing string check.
 *
 * Args:
 *   value: The value to check.
 *   field: Description for the error message.
 *
 * Returns:
 *   `decodeOk(value)` when value is a string; `decodeErr(...)`
 *   otherwise.
 */
export function tryString(
  value: unknown,
  field: string,
): DecodeOk<string> | DecodeErr {
  if (typeof value !== "string") {
    return decodeErr(`${field} must be a string, got ${describeType(value)}`);
  }
  return decodeOk(value);
}

/**
 * Non-throwing number check (rejects NaN).
 *
 * Args:
 *   value: The value to check.
 *   field: Description for the error message.
 *
 * Returns:
 *   `decodeOk(value)` when value is a finite-or-infinite number
 *   (excluding NaN); `decodeErr(...)` otherwise.
 */
export function tryNumber(
  value: unknown,
  field: string,
): DecodeOk<number> | DecodeErr {
  if (typeof value !== "number" || Number.isNaN(value)) {
    return decodeErr(`${field} must be a number, got ${describeType(value)}`);
  }
  return decodeOk(value);
}

/**
 * Non-throwing non-negative-integer-count check that accepts the
 * Postgres `bigint` wire shape.
 *
 * The node-postgres driver decodes `bigint` columns (which is what
 * `COUNT(*)` / `COUNT(*) OVER ()` / `SUM(int)` return) as strings
 * because a `bigint` can hold values past `Number.MAX_SAFE_INTEGER`
 * where a JS number silently loses integer precision. Every other
 * helper in this module works with `number`, so this is the single
 * boundary translator: validate the wire shape, return a number,
 * reject anything that would truncate.
 *
 * Accepted inputs:
 *   - JS number that is a non-negative safe integer (i.e.
 *     `Number.isSafeInteger(value) && value >= 0`).
 *   - String matching `/^(0|[1-9][0-9]*)$/` (no sign, no leading
 *     zeros, no decimal point, no whitespace) that parses to a
 *     non-negative safe integer.
 *
 * Rejected inputs (each with a context-aware error message):
 *   - Negative numbers, fractional numbers, NaN, ±Infinity, and
 *     numbers outside the safe-integer range.
 *   - Strings with sign, leading zeros, fractional parts,
 *     whitespace, or non-digit characters.
 *   - Strings whose digit value exceeds `Number.MAX_SAFE_INTEGER`
 *     (would silently lose precision when converted to number).
 *   - Any other type (`null`, `undefined`, `boolean`, `object`,
 *     `bigint`).
 *
 * Args:
 *   value: The value to check. Either a number or a string of
 *     digits as described above.
 *   field: Description for the error message (e.g.
 *     `"meetings.total_count"`).
 *
 * Returns:
 *   `decodeOk(parsed)` on success; `decodeErr(...)` otherwise.
 */
export function tryBigIntCount(
  value: unknown,
  field: string,
): DecodeOk<number> | DecodeErr {
  if (typeof value === "number") {
    if (Number.isSafeInteger(value) && value >= 0) {
      return decodeOk(value);
    }
    return decodeErr(
      `${field} must be a non-negative safe integer, got number ${String(value)}`,
    );
  }
  if (typeof value === "string") {
    if (!/^(0|[1-9][0-9]*)$/.test(value)) {
      return decodeErr(
        `${field} must be a non-negative integer string of digits, got "${value}"`,
      );
    }
    const parsed = Number(value);
    if (!Number.isSafeInteger(parsed)) {
      return decodeErr(
        `${field} exceeds Number.MAX_SAFE_INTEGER, got "${value}"`,
      );
    }
    return decodeOk(parsed);
  }
  return decodeErr(
    `${field} must be a string or number, got ${describeType(value)}`,
  );
}

/**
 * Non-throwing boolean check.
 *
 * Args:
 *   value: The value to check.
 *   field: Description for the error message.
 *
 * Returns:
 *   `decodeOk(value)` when value is a boolean; `decodeErr(...)`
 *   otherwise.
 */
export function tryBoolean(
  value: unknown,
  field: string,
): DecodeOk<boolean> | DecodeErr {
  if (typeof value !== "boolean") {
    return decodeErr(`${field} must be a boolean, got ${describeType(value)}`);
  }
  return decodeOk(value);
}

/**
 * Compile a user-supplied regex pattern string.
 *
 * The `RegExp` constructor is the only spec-compliant way to
 * validate a regex string, and it throws on invalid syntax. This
 * helper is the single boundary translator between the JS regex
 * API and a `DecodeOk | DecodeErr`, so handlers can branch on validity
 * without their own try/catch.
 *
 * Args:
 *   pattern: The regex source string supplied by the caller.
 *   field: Description for the error message.
 *
 * Returns:
 *   `decodeOk(regex)` on success; `decodeErr(...)` when the
 *   pattern is not a valid JavaScript regex.
 */
export function tryCompileRegex(
  pattern: string,
  field: string,
): DecodeOk<RegExp> | DecodeErr {
  try {
    return decodeOk(new RegExp(pattern));
  } catch (err: unknown) {
    // ECMA-262 §22.2.3.2 mandates that the RegExp constructor throws
    // SyntaxError (an Error subclass) on invalid patterns; no other
    // throw is reachable. `String(err)` works for both Error and
    // (hypothetical) non-Error values without branching, which keeps
    // the function single-path and 100% branch coverable.
    return decodeErr(`${field} is not a valid regex: ${String(err)}`);
  }
}

/**
 * Parse a JSON string into an unknown value.
 *
 * `JSON.parse` throws `SyntaxError` on malformed input. This helper
 * is the single boundary translator between the JS JSON API and a
 * `DecodeOk | DecodeErr`, so callers (HTTP handlers, SSE message handlers,
 * file readers) can branch on validity without writing their own
 * try/catch. Callers feed the returned `unknown` through
 * `tryRecord`/`tryString`/etc. to validate the inner shape.
 *
 * Args:
 *   source: The JSON-encoded source string.
 *   field: Description for the error message (e.g.
 *     "credential response", "rotation event payload").
 *
 * Returns:
 *   `decodeOk(parsed)` on success; `decodeErr(...)` when the source
 *   is not syntactically valid JSON.
 */
export function tryParseJson(
  source: string,
  field: string,
): DecodeOk<unknown> | DecodeErr {
  try {
    return decodeOk(JSON.parse(source));
  } catch (err: unknown) {
    // ECMA-262 §24.5.1 mandates that JSON.parse throws SyntaxError
    // (an Error subclass) on malformed input; no other throw is
    // reachable. `String(err)` works for both Error and any
    // hypothetical non-Error value without branching, matching
    // tryCompileRegex.
    return decodeErr(`${field} is not valid JSON: ${String(err)}`);
  }
}

/**
 * Run a synchronous function and capture its throw as a ``DecodeErr``.
 *
 * Generic typed-translator between any throw-API and the
 * ``DecodeOk | DecodeErr`` discriminated pair. The thrown value is rendered
 * through :func:`formatErrorChain` so the full ``Error.cause`` chain
 * is preserved — see ``CLAUDE.md`` ("Preserve the cause chain when
 * capturing thrown values"). Use for synchronous third-party calls
 * that can throw but whose failure the caller wants to branch on
 * without writing its own try/catch.
 *
 * Args:
 *   fn: The synchronous function to execute.
 *
 * Returns:
 *   ``decodeOk(value)`` when ``fn`` returns; when ``fn`` throws, a
 *   ``DecodeErr`` whose ``error`` is the thrown value's chain and whose
 *   ``cause`` is the thrown value.
 */
export function trySync<T>(fn: () => T): DecodeOk<T> | DecodeErr {
  try {
    return decodeOk(fn());
  } catch (err: unknown) {
    return caughtErr(err);
  }
}

/**
 * A failure for a thrown value: its cause chain as the sentence, and the
 * value itself as the non-enumerable ``cause``.
 *
 * Args:
 *   err: The value a try helper caught.
 *
 * Returns:
 *   The ``DecodeErr``.
 */
function caughtErr(err: unknown): DecodeErr {
  const failure = decodeErr(formatErrorChain(err));
  Object.defineProperty(failure, "cause", { value: err, enumerable: false });
  return failure;
}

/**
 * Run an asynchronous function and capture its rejection as a
 * ``DecodeErr``.
 *
 * Async twin of :func:`trySync`. Use for ``await``-able APIs that
 * may reject (pool acquire, ``fetch``, third-party SDK calls).
 *
 * Args:
 *   fn: The asynchronous function to execute.
 *
 * Returns:
 *   ``decodeOk(value)`` when ``fn`` resolves; when ``fn`` rejects, a
 *   ``DecodeErr`` whose ``error`` is the rejection's cause chain (via
 *   :func:`formatErrorChain`) and whose ``cause`` is the rejected value.
 */
export async function tryAsync<T>(
  fn: () => Promise<T>,
): Promise<DecodeOk<T> | DecodeErr> {
  try {
    return decodeOk(await fn());
  } catch (err: unknown) {
    return caughtErr(err);
  }
}
