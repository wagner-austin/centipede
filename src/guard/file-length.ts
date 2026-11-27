/**
 * Static analysis guard — the file-length ceiling.
 *
 * The operator's rule, given in review on 2026-09-19 after a session
 * grew three files already past the ceiling instead of making a
 * module: clear separation of concerns, no monolithic files, 400 to
 * 600 lines, tests included. One file carries one concern; a new
 * concern is a new module with its own test file.
 *
 * The rule is a count, not a pattern, so it cannot live in the
 * per-line regex engine in :file:`runner.ts`. Same shape as
 * :file:`catch-arms.ts` and :file:`wire-test.ts`: a bespoke check that
 * emits :class:`Violation` and slots into the same result list, run by
 * :func:`runGuard` over every file under every scanned directory
 * (``src``, ``tests`` and ``scripts``), with no allow-list. The tree
 * was brought under the ceiling before this landed (board task
 * 650f9665), so the only way past it is to split the file.
 *
 * The ceiling is one constant in one place: :data:`FILE_LENGTH_CEILING`.
 * The Python guard's ``file_length`` rule in ``mcp-shared-py`` carries
 * the same number, and the architecture test that reads both keeps
 * them equal.
 */

import type { Violation } from "./types.js";

/** Rule name reported on violations. */
export const FILE_LENGTH_RULE = "file-length";

/**
 * The ceiling, in lines, that every ``src``, ``tests`` and ``scripts``
 * file must stay at or under. A file of exactly this many lines
 * passes; one more fails.
 */
export const FILE_LENGTH_CEILING = 600;

/**
 * Count the lines of a file the way an editor shows them.
 *
 * A trailing newline ends the last line rather than starting an
 * empty one, so a file that ends with ``\n`` has as many lines as
 * ``wc -l`` reports; a file whose last line is unterminated still
 * counts that line, where ``wc -l`` would not.
 *
 * Args:
 *   content: Raw file content.
 *
 * Returns:
 *   The number of lines, zero for an empty file.
 */
export function countLines(content: string): number {
  if (content.length === 0) {
    return 0;
  }
  const segments = content.split("\n").length;
  return content.endsWith("\n") ? segments - 1 : segments;
}

/**
 * Report a file that is past the ceiling.
 *
 * Args:
 *   content: Raw file content.
 *   relativePath: Path used in the violation report.
 *
 * Returns:
 *   One violation naming the path and its line count when the file
 *   is over :data:`FILE_LENGTH_CEILING`, anchored at the first line
 *   past it; otherwise nothing.
 */
export function checkFileLength(
  content: string,
  relativePath: string,
): readonly Violation[] {
  const lines = countLines(content);
  if (lines <= FILE_LENGTH_CEILING) {
    return [];
  }
  return [
    {
      file: relativePath,
      line: FILE_LENGTH_CEILING + 1,
      rule: FILE_LENGTH_RULE,
      text:
        `${relativePath} is ${String(lines)} lines, past the ` +
        `${String(FILE_LENGTH_CEILING)}-line ceiling: one file carries one ` +
        "concern, so split it by concern into modules that each carry " +
        "their own test file (operator rule 2026-09-19, CODE_STANDARDS.md)",
    },
  ];
}
