/**
 * The rule that keeps every tool's size arguments on the shared
 * definitions (2026-10-08, the response contract).
 *
 * ``tool-paging.ts`` builds the ``offset``, ``limit``, ``cursor`` and
 * ``maxChars`` fields every paging tool takes, each with its maximum,
 * and ``CorvisToolServer`` refuses at registration a list or document
 * whose schema does not carry them. That refusal fires at boot and in
 * tests; this rule moves the same fact to ``make lint``, and reaches
 * the one case registration cannot see: a record tool that declares
 * its own ``limit`` for an embedded page, which the server admits as
 * paging a record may carry, and which would be the next unbounded
 * field. Measured before the contract (2026-10-08, this pattern over
 * every package's ``src``): 230 inline paging fields in 30 packages,
 * four of them with an upper bound.
 *
 * The pattern ends at ``z`` as a whole word, not ``z.``: most of those
 * fields were written as ``offset: z`` with ``.coerce.number()`` on
 * the next line, which a ``z.`` pattern reads as clean.
 *
 * Only source and scripts are scanned. A test that builds a hand-written
 * field is how the refusal itself is exercised, so tests are the one
 * place the shape belongs.
 */

import type { GuardRule } from "../types.js";

export const TOOL_RESPONSE_CONTRACT_RULES: readonly GuardRule[] = [
  {
    name: "tool-paging-shared",
    pattern: /^\s*(?:offset|limit|cursor|maxChars)\s*:\s*z\b/,
    message:
      "Do not write a tool's offset, limit, cursor or maxChars field by hand. Spread listPageFields, cursorPageFields or documentChunkFields from mcp-shared into the input schema: they carry the maxima (200 rows, 60000 characters), CorvisToolServer recognises them by identity, and every tool teaches a caller one contract.",
    pathScope: /(?:^|[/\\])(?:src|scripts)[/\\]/,
    pathExempt: /^mcp-shared[/\\]src[/\\]tool-paging\.ts$/,
    codeOnly: true,
  },
];
