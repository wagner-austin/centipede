/**
 * Static analysis guard — project-level check: effect-seam-twin.
 *
 * THE INCIDENT (board tasks 5895c980 and c96e8791). On 2026-10-07 the
 * harness gate killed a hung ``claude.exe install`` mid-swap and left
 * ``~/.local/bin`` with no ``claude.exe``, so every texted session
 * failed. Its suite stood at 100 percent, because every test reached the
 * installer through the ``_test_hooks`` ``run`` seam with a fake, which
 * is what the coding standards ask; the real ``run`` was covered by one
 * quick, successful command, and no test ran it failing.
 *
 * THE RULE. An EFFECT SEAM is a real implementation a ``_test_hooks``
 * module stands for (:file:`effect-seams.ts`) that reaches a process,
 * ssh, the network, a file swap or a service client
 * (:data:`EFFECT_PRIMITIVES`, followed through :file:`effect-graph.ts`).
 * Each needs a REAL TWIN, a test that runs that implementation and not a
 * fake (:file:`effect-twin.ts`), and one of its real tests must exercise
 * a failure: a timeout, a nonzero exit or a kill
 * (:file:`effect-failure.ts`). It reads ``src``, ``tests`` and
 * ``scripts``, and has no allow-list: the only way past it is the test.
 *
 * The Python guard's ``effect-seam-twin``
 * (``mcp-shared-py/src/mcp_shared_py/guard/rules/effect_seam.py``) and
 * API's ``libs/monorepo_guards`` carry the same definition.
 */

import * as path from "path";

import { buildIndex } from "./effect-modules.js";
import { seamCensus, seamEffect } from "./effect-seams.js";
import type { TsSeam } from "./effect-seam-shapes.js";
import { realTwins } from "./effect-twin.js";
import type { TwinRun } from "./effect-twin.js";
import type { Effect } from "./effect-graph.js";
import type { GuardIO, Violation } from "./types.js";

/** Rule name reported on violations. */
export const EFFECT_SEAM_RULE = "effect-seam-twin";

/**
 * The report for one seam that fails the rule.
 *
 * Args:
 *   seam: The seam.
 *   effect: What it reaches.
 *   runs: Its real tests, none of which exercises a failure.
 *   workspaceRoot: The repository root paths are spelled against.
 *
 * Returns:
 *   The violation, naming the seam, its effect and what is missing.
 */
function violation(
  seam: TsSeam,
  effect: Effect,
  runs: readonly TwinRun[],
  workspaceRoot: string,
): Violation {
  const where = `${path.basename(seam.hooks.path)}:${seam.name} (${effect.kind}: ${effect.chain.join(" -> ")})`;
  const kinds = "(a timeout, a nonzero exit, a kill, a refused connection or an OS error, as its kind has)";
  const missing =
    runs.length === 0
      ? "no test runs its real implementation; call it in a test by name, through " +
        `its module, or as <factory>().<field>, and make that test drive it into a ${effect.kind} failure ${kinds}`
      : `its real tests (${runs.map((run) => run.test).join(", ")}) exercise no ` +
        `${effect.kind} failure; one of them must drive it into one ${kinds}`;
  return {
    file: path.relative(workspaceRoot, seam.module.path),
    line: seam.line,
    rule: EFFECT_SEAM_RULE,
    text: `effect seam ${where}: ${missing} (board task c96e8791)`,
  };
}

/**
 * Report every effect seam with no real twin, or none that fails.
 *
 * Args:
 *   rootDir: The package root.
 *   workspaceRoot: The repository root violations are spelled against.
 *   scanDirs: The scan directories, relative to ``rootDir``.
 *   io: Injectable filesystem operations.
 *
 * Returns:
 *   One violation per effect seam that fails the rule.
 */
export function checkEffectSeamTwin(
  rootDir: string,
  workspaceRoot: string,
  scanDirs: readonly string[],
  io: GuardIO,
): readonly Violation[] {
  const index = buildIndex(rootDir, scanDirs, io);
  const census = seamCensus(index);
  const effects = census.seams.flatMap((seam): { readonly seam: TsSeam; readonly effect: Effect }[] => {
    const effect = seamEffect(index, seam);
    return effect === undefined ? [] : [{ seam, effect }];
  });
  return realTwins(index, census, effects).flatMap(([{ seam, effect }, runs]): Violation[] =>
    runs.some((run) => run.failures.has(effect.kind))
      ? []
      : [violation(seam, effect, runs, workspaceRoot)],
  );
}
