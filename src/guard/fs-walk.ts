/**
 * Static analysis guard — recursive ``.ts`` file walk.
 *
 * The single filesystem-recursion primitive every guard-subsystem
 * scan consumes. Split from :file:`runner.ts` so :file:`wire-test.ts`
 * (which needs the same walk to enumerate ``tests/``) can import it
 * without creating a runner ↔ wire-test import cycle.
 */

import * as path from "path";

import type { GuardIO } from "./types.js";

/**
 * The directories a package guard scans, relative to the package root.
 *
 * One list, two readers: ``runGuardCLI`` walks each of these under the
 * package it is run in, and the staged-index guard reaches a staged
 * ``.ts`` or ``.py`` file exactly when one of these is a directory
 * above it, so the two can never disagree about whether a file is in
 * scope. The Python guard's ``STANDARD_ROOTS`` names the same three.
 */
export const SCAN_DIRS: readonly string[] = Object.freeze([
  "src",
  "tests",
  "scripts",
]);

/**
 * Recursively find all ``.ts`` files in a directory.
 *
 * Args:
 *   dir: The directory to scan.
 *   io: Injectable filesystem operations. Only the two a walk uses,
 *     so a caller that never reads file contents is not made to
 *     supply a ``readFileSync`` nothing would call.
 *
 * Returns:
 *   Array of absolute file paths.
 */
export function findTsFiles(
  dir: string,
  io: Pick<GuardIO, "existsSync" | "readdirSync">,
): readonly string[] {
  const results: string[] = [];

  if (!io.existsSync(dir)) {
    return results;
  }

  const entries = io.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...findTsFiles(fullPath, io));
    } else if (entry.name.endsWith(".ts")) {
      results.push(fullPath);
    }
  }

  return results;
}
