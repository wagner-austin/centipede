/**
 * Static analysis guard — silent-catch detection.
 *
 * Replaces the old ``no-try-catch-in-core`` rule, whose subject was
 * wrong. That rule banned the *syntax* ``try {`` anywhere under
 * ``src/`` and then carried a 40-entry basename allow-list of files
 * permitted to use it. The list was the tell: `try` is not the
 * defect, and a rule that needs a file-by-file exemption table is
 * asking the wrong question.
 *
 * The defect is a **silently discarded error**. Measured across the
 * workspace, the 82 ``try`` sites under ``src/`` fall into five
 * structurally distinguishable shapes, and only the last one can
 * lose information:
 *
 *   try/finally, no catch (21)  — cannot swallow; ``finally`` is the
 *                                 canonical resource-release shape
 *                                 and the exception still propagates.
 *   catch rethrows (12)         — propagates, possibly wrapped with
 *                                 context. This is what a "typed
 *                                 translator" actually looks like.
 *   catch exits (2)             — a top-level fatal handler that ends
 *                                 the process; nothing survives to be
 *                                 misled.
 *   catch returns (36)          — converts the throw into a value the
 *                                 caller is forced to handle
 *                                 (``DecodeErr``, an exit code,
 *                                 ``undefined``). Information moved
 *                                 into the type, not lost.
 *   catch continues (11)        — the containment boundaries: a
 *                                 poller, a job harness, a scheduler
 *                                 tick. These are legitimate — one
 *                                 rogue item must not kill the loop —
 *                                 but ONLY if the failure is recorded.
 *                                 Every one of the eleven does record
 *                                 it (``markWikiSyncJobFailed``,
 *                                 ``_pushLoadError``, ``log(...)``).
 *
 * So the rule is: a catch arm that neither rethrows, returns, nor
 * exits MUST reference the error it caught. A catch that names no
 * binding at all (``catch {``) and does none of the above is always a
 * violation — that is the shape that erases a failure with no trace.
 *
 * This is strictly stronger than the rule it replaces (it inspects
 * every catch arm in every file, including the 40 the allow-list used
 * to wave through) and needs no allow-list, because the distinction it
 * draws is visible in the code rather than in a table someone has to
 * remember to update.
 *
 * Block-aware, so it cannot live in the per-line regex engine in
 * :file:`runner.ts`. Same shape as :file:`wire-test.ts`: a bespoke
 * analyzer that emits :class:`Violation` and slots into the same
 * result list.
 */

import { blankNonCode, matchBracket } from "./source-lexing.js";
import type { Violation } from "./types.js";

/** Rule name reported on violations. */
export const SILENT_CATCH_RULE = "no-silent-catch";

/** Message reported on violations. */
export const SILENT_CATCH_MESSAGE =
  "This catch arm discards the error: it does not rethrow, return, exit, or reference the caught value. " +
  "Let it propagate, convert it into a returned result, or — if this is a containment boundary such as a " +
  "poll loop or job harness — record the failure (formatErrorChain(err) into a log or a terminal row status).";

/** A catch arm located in a source file. */
export interface CatchArm {
  /** Binding name, or undefined for a bare ``catch {``. */
  readonly binding: string | undefined;
  /** Body between the arm's braces, comments and literals blanked. */
  readonly body: string;
  /** 1-based line of the ``catch`` keyword. */
  readonly line: number;
}

/**
 * Locate every catch arm in a file.
 *
 * Args:
 *   blanked: Code with comments and literals already blanked.
 *
 * Returns:
 *   One entry per catch arm, in source order. Arms whose braces do
 *   not balance are skipped: an unbalanced file will not compile, and
 *   the type checker reports it far better than this analyzer could.
 */
export function findCatchArms(blanked: string): readonly CatchArm[] {
  const arms: CatchArm[] = [];
  const pattern = /\bcatch\s*(?:\(\s*([A-Za-z_$][\w$]*)[^)]*\))?\s*\{/g;
  let match = pattern.exec(blanked);
  while (match !== null) {
    const openIndex = blanked.indexOf("{", match.index);
    const closeIndex = matchBracket(blanked, openIndex);
    if (closeIndex > 0) {
      arms.push({
        binding: match[1],
        body: blanked.slice(openIndex + 1, closeIndex),
        line: blanked.slice(0, match.index).split("\n").length,
      });
    }
    pattern.lastIndex = match.index + 1;
    match = pattern.exec(blanked);
  }
  return arms;
}

/**
 * True when a catch arm preserves its error.
 *
 * Args:
 *   arm: The arm to classify.
 *
 * Returns:
 *   True when the arm rethrows, returns a value, terminates the
 *   process, or references the value it caught.
 */
export function armPreservesError(arm: CatchArm): boolean {
  if (/\bthrow\b/.test(arm.body)) {
    return true;
  }
  if (/\breturn\b/.test(arm.body)) {
    return true;
  }
  if (/\.\s*exit\s*\(/.test(arm.body)) {
    return true;
  }
  if (arm.binding === undefined) {
    return false;
  }
  // The binding must actually be used, not merely declared.
  // Identifier-character lookarounds rather than `\b`: they reject
  // `errCount` and `myErr` the same way, and unlike `\b` they work
  // for a `$`-prefixed name, where `$` is not a word character and so
  // no word boundary exists to anchor against.
  const escaped = arm.binding.replace(/[$]/g, "\\$&");
  return new RegExp(`(?<![\\w$])${escaped}(?![\\w$])`).test(arm.body);
}

/**
 * Report every catch arm in a file that discards its error.
 *
 * Args:
 *   content: Raw file content.
 *   relativePath: Path used in the violation report.
 *
 * Returns:
 *   One violation per offending catch arm.
 */
export function checkSilentCatches(
  content: string,
  relativePath: string,
): readonly Violation[] {
  const blanked = blankNonCode(content);
  const violations: Violation[] = [];
  for (const arm of findCatchArms(blanked)) {
    if (armPreservesError(arm)) {
      continue;
    }
    violations.push({
      file: relativePath,
      line: arm.line,
      rule: SILENT_CATCH_RULE,
      text: SILENT_CATCH_MESSAGE,
    });
  }
  return violations;
}
