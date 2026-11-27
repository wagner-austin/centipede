/**
 * Static analysis guard — per-file rule evaluation + project aggregate.
 *
 * Three mechanisms in one runner:
 *
 *   * :func:`ruleAppliesTo` — the ``pathScope`` / ``pathExempt``
 *     filter predicate every per-file rule inherits.
 *   * :func:`checkContent` — per-file dispatch across three rule
 *     modes (ban / require / conditional).
 *   * :func:`runGuard` — the aggregate over every scanned directory,
 *     stitching in the extra rule sets the CLI detects for backend
 *     and corvis-db consumers, the two per-file companions the regex
 *     engine cannot express (:func:`checkFileLength` on every file,
 *     :func:`checkSilentCatches` under ``src/``) and the
 *     project-level :func:`checkWireTestRequired` scan.
 *
 * The recursive ``.ts`` walk lives in :file:`fs-walk.ts` so the
 * wire-test project-level check can consume the same primitive
 * without a runner ↔ wire-test import cycle.
 */

import * as path from "path";

import { checkSilentCatches } from "./catch-arms.js";
import { checkEffectSeamTwin } from "./effect-seam.js";
import { checkFileLength } from "./file-length.js";
import { findTsFiles } from "./fs-walk.js";
import { blankNonCode } from "./source-lexing.js";
import { checkStateChangeVerified } from "./state-change.js";
import type {
  ConditionalGuardRule,
  GuardIO,
  GuardResult,
  GuardRule,
  Violation,
} from "./types.js";
import { RULES } from "./rules/index.js";
import { checkWireTestRequired } from "./wire-test.js";

/** Path scope for the block-aware silent-catch analyzer. */
const SRC_SCOPE = /(?:^|[/\\])src[/\\]/;

/**
 * Resolve the workspace root a scanned package sits in.
 *
 * The root is the nearest directory at or above ``startDir`` carrying
 * a ``.git`` entry (a directory in a primary checkout, a file in a git
 * worktree). Rules are judged on paths relative to it
 * (:func:`ruleAppliesTo`), so a guard run outside any repository has
 * no spelling to judge them by and is refused, rather than judged on
 * package-relative paths that read every package's ``src/api-keys.ts``
 * as one file.
 *
 * Args:
 *   startDir: The scanned package's root, absolute.
 *   io: Injectable filesystem operations; only ``existsSync`` is asked.
 *
 * Returns:
 *   The workspace root, absolute.
 *
 * Raises:
 *   Error: When no directory at or above ``startDir`` carries ``.git``.
 */
export function findWorkspaceRoot(startDir: string, io: GuardIO): string {
  let dir = startDir;
  while (!io.existsSync(path.join(dir, ".git"))) {
    const parent = path.dirname(dir);
    if (parent === dir) {
      throw new Error(
        `guard: no .git entry at or above ${startDir}, so there is no workspace root to judge rule paths against`,
      );
    }
    dir = parent;
  }
  return dir;
}

// ---------------------------------------------------------------------------
// Rule applicability
// ---------------------------------------------------------------------------

/**
 * Decide whether a rule applies to a given file path.
 *
 * Args:
 *   rule: The rule under consideration.
 *   relativePath: The file path being scanned, relative to the
 *     WORKSPACE root (the repository), which is the spelling every
 *     ``pathScope`` and ``pathExempt`` is written against. A path
 *     relative to the scanned package cannot tell
 *     ``packages/tenant/src/api-keys.ts`` from
 *     ``mcp-proxy/src/api-keys.ts``, both ``src/api-keys.ts`` from
 *     inside their packages, which is how the tenant rule's full-path
 *     exemption matched nothing when ``make lint`` ran from
 *     ``packages/tenant`` at 7815345b (CI, 2026-09-24) and flagged the
 *     canonical writer it names.
 *
 * Returns:
 *   True when the rule should be evaluated for this file.
 */
export function ruleAppliesTo(
  rule: GuardRule,
  relativePath: string,
): boolean {
  if (rule.pathScope !== undefined && !rule.pathScope.test(relativePath)) {
    return false;
  }
  if (rule.pathExempt !== undefined && rule.pathExempt.test(relativePath)) {
    return false;
  }
  return true;
}

// ---------------------------------------------------------------------------
// Conditional-rule narrowing
// ---------------------------------------------------------------------------

/**
 * Type-guard for conditional rules.
 *
 * Lets ``Array.filter`` narrow ``GuardRule[]`` to
 * ``ConditionalGuardRule[]`` so the loop body can access
 * ``rule.coRequires`` as ``RegExp`` (not ``RegExp | undefined``)
 * without a defensive check or non-null assertion.
 *
 * Args:
 *   rule: A :class:`GuardRule` to test.
 *
 * Returns:
 *   True when ``rule.coRequires`` is defined; narrows the rule
 *   to :class:`ConditionalGuardRule` for the type checker.
 */
function isConditionalRule(rule: GuardRule): rule is ConditionalGuardRule {
  return rule.coRequires !== undefined;
}

// ---------------------------------------------------------------------------
// Per-file evaluation
// ---------------------------------------------------------------------------

/**
 * Check a single file's content against all guard rules.
 *
 * Args:
 *   content: The file content to check.
 *   relativePath: The relative path for violation reporting.
 *   rules: The rules to check against.
 *
 * Returns:
 *   Array of violations found.
 */
export function checkContent(
  content: string,
  relativePath: string,
  rules: readonly GuardRule[],
): readonly Violation[] {
  const lines = content.split("\n");
  const violations: Violation[] = [];
  const applicable = rules.filter((rule) => ruleAppliesTo(rule, relativePath));
  if (applicable.length === 0) {
    return violations;
  }

  // Split rules by mode:
  //   * ban rules fire per-line on a match (requireMatch !== true,
  //     coRequires === undefined).
  //   * require rules fire once per file when no line matches
  //     (requireMatch === true).
  //   * conditional rules fire once per file when ``pattern``
  //     matches but ``coRequires`` doesn't (coRequires !== undefined).
  //     The :func:`isConditionalRule` predicate narrows the type
  //     so ``coRequires`` is a non-optional RegExp inside the
  //     loop body — no defensive ``=== undefined`` check needed.
  const banRules = applicable.filter(
    (rule) => rule.requireMatch !== true && rule.coRequires === undefined,
  );
  const requireRules = applicable.filter((rule) => rule.requireMatch === true);
  const conditionalRules: ConditionalGuardRule[] =
    applicable.filter(isConditionalRule);

  // Two passes over two arrays rather than one pass indexing into
  // both. Cross-indexing would need ``codeLines[i] ?? line``, whose
  // right arm can never run because blankNonCode preserves every
  // newline and the arrays are therefore the same length: an
  // unreachable fallback, which is both banned here and unprovable
  // by any test.
  const plainRules = banRules.filter((rule) => rule.codeOnly !== true);
  const codeOnlyRules = banRules.filter((rule) => rule.codeOnly === true);

  for (const [index, line] of lines.entries()) {
    for (const rule of plainRules) {
      if (rule.pattern.test(line)) {
        violations.push({
          file: relativePath,
          line: index + 1,
          rule: rule.name,
          text: rule.message,
        });
      }
    }
  }

  // Lexed only when a rule asks for it: blankNonCode walks the file
  // character by character, and most scans have no codeOnly rule in
  // scope, so paying for it unconditionally would tax every file for
  // the benefit of one rule.
  if (codeOnlyRules.length > 0) {
    for (const [index, line] of blankNonCode(content).split("\n").entries()) {
      for (const rule of codeOnlyRules) {
        if (rule.pattern.test(line)) {
          violations.push({
            file: relativePath,
            line: index + 1,
            rule: rule.name,
            text: rule.message,
          });
        }
      }
    }
  }

  for (const rule of requireRules) {
    const found = lines.some((line) => rule.pattern.test(line));
    if (!found) {
      violations.push({
        file: relativePath,
        line: 1,
        rule: rule.name,
        text: rule.message,
      });
    }
  }

  for (const rule of conditionalRules) {
    const triggers = lines.some((line) => rule.pattern.test(line));
    if (!triggers) {
      continue;
    }
    const satisfied = lines.some((line) => rule.coRequires.test(line));
    if (satisfied) {
      continue;
    }
    violations.push({
      file: relativePath,
      line: 1,
      rule: rule.name,
      text: rule.message,
    });
  }

  return violations;
}

// ---------------------------------------------------------------------------
// Project aggregate
// ---------------------------------------------------------------------------

/**
 * Run the guard scan across all directories.
 *
 * Args:
 *   rootDir: The project root directory.
 *   workspaceRoot: The repository root the project sits in
 *     (:func:`findWorkspaceRoot`); every rule is judged on, and every
 *     violation names, the file's path relative to it.
 *   scanDirs: Directory names to scan (relative to rootDir).
 *   io: Injectable filesystem operations.
 *   extraRules: Additional rules to apply (e.g. BACKEND_RULES).
 *
 * Returns:
 *   GuardResult with all violations and pass/fail status.
 */
export function runGuard(
  rootDir: string,
  workspaceRoot: string,
  scanDirs: readonly string[],
  io: GuardIO,
  extraRules?: readonly GuardRule[],
): GuardResult {
  const allRules: readonly GuardRule[] =
    extraRules !== undefined && extraRules.length > 0
      ? [...RULES, ...extraRules]
      : RULES;
  const allViolations: Violation[] = [];

  for (const dir of scanDirs) {
    const fullDir = path.join(rootDir, dir);
    const files = findTsFiles(fullDir, io);
    for (const file of files) {
      const content = io.readFileSync(file, "utf8");
      // Every rule is judged on, and every violation names, the path
      // relative to the WORKSPACE root rather than to the scanned
      // package, so a rule can scope or exempt one package's file by
      // its full path (see ruleAppliesTo).
      const relativePath = path.relative(workspaceRoot, file);
      allViolations.push(...checkContent(content, relativePath, allRules));
      // The file-length ceiling applies to every scanned file, tests
      // and scripts included, with no exemption: the count is the
      // rule, and a file past it is split, not listed.
      allViolations.push(...checkFileLength(content, relativePath));
      // Block-aware companion to the per-line rules. Scoped to src/
      // for the same reason the old no-try-catch-in-core rule was:
      // test files legitimately drive failure paths, and a fixture
      // that swallows is the fixture doing its job.
      if (SRC_SCOPE.test(relativePath)) {
        allViolations.push(...checkSilentCatches(content, relativePath));
      }
    }
  }

  // Project-level checks — fire across the project as a whole,
  // not per-file. Each returns its own violations and slots
  // into the same list as the per-file regex rules.
  allViolations.push(...checkWireTestRequired(rootDir, io));
  // Every fake has a real twin that fails, and every change proves itself
  // or puts things back (board task c96e8791).
  allViolations.push(...checkEffectSeamTwin(rootDir, workspaceRoot, scanDirs, io));
  allViolations.push(...checkStateChangeVerified(rootDir, workspaceRoot, scanDirs, io));

  return {
    violations: allViolations,
    passed: allViolations.length === 0,
  };
}
