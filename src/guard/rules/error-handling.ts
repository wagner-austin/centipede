/**
 * Error-handling bans.
 *
 * One rule lives here now:
 *
 *   * ``no-bare-error-message-capture`` — bans the canonical
 *     wrong way to capture a thrown value
 *     (``instanceof Error ? err.message : String(err)``) that
 *     drops undici's ``TypeError.cause`` chain. Callers use
 *     ``formatErrorChain`` from ``mcp-shared`` instead.
 *
 * ``no-try-catch-in-core`` used to live here. It banned the
 * *syntax* ``try {`` under ``src/`` and carried a 40-entry basename
 * allow-list of files permitted to use it — one third of the whole
 * allow-list surface, for a rule whose subject was wrong. `try` is
 * not the defect; a discarded error is. Its replacement,
 * :func:`checkSilentCatches` in ``guard/catch-arms.ts``, is
 * block-aware: it inspects every catch arm and fires only on the
 * ones that neither rethrow, return, exit, nor reference the value
 * they caught. Strictly stronger coverage, no allow-list.
 */

import { GUARD_MODULE_PATH_EXEMPT } from "../allowlists.js";
import type { GuardRule } from "../types.js";

/** Error-handling ban rules, ordered for the aggregator. */
export const ERROR_HANDLING_RULES: readonly GuardRule[] = [
  {
    // Bans the canonical wrong way to capture a thrown value:
    //
    //   <id> instanceof Error ? <id>.message : String(<id>)
    //
    // Node's global ``fetch()`` (undici) throws
    // ``TypeError("fetch failed", { cause: <real reason> })`` for
    // every network-level failure. The naïve idiom above stores
    // ``"fetch failed"`` and discards ``cause``, reducing every
    // post-mortem to multi-step archaeology against ``docker logs``
    // that may not exist anymore.
    //
    // Replace with ``formatErrorChain(err)`` from mcp-shared, which
    // walks ``Error.cause`` recursively (with cycle detection) and
    // joins every layer's message with ``": "``. The result for an
    // undici DNS failure is
    // ``"fetch failed: getaddrinfo ENOTFOUND example.invalid"``
    // — a one-step diagnosis instead of a five-step investigation.
    //
    // The rule pattern matches the structural shape regardless of
    // identifier name (``err`` / ``e`` / ``error``). Pattern is
    // built with string concatenation so this rule's own definition
    // does not match itself, and ``error-format.ts`` (which carries
    // the documenting comment) is exempted.
    name: "no-bare-error-message-capture",
    pattern: new RegExp(
      "\\binstance" + "of\\s+Error\\s*\\?\\s*\\w+\\.message\\s*:\\s*String\\s*\\(\\s*\\w+\\s*\\)",
    ),
    message:
      "Do not capture err.message and discard err.cause — use formatErrorChain from mcp-shared. Node fetch's TypeError('fetch failed') buries the real reason in .cause, which the bare-message capture drops.",
    pathScope: /(?:^|[/\\])(?:src|scripts|tests)[/\\]/,
    pathExempt: new RegExp(
      "(?:^|[/\\\\])error-format\\.ts$" +
        `|${GUARD_MODULE_PATH_EXEMPT.source}`,
    ),
  },
];
