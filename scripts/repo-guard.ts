/**
 * The code-discipline guard, pointed at this repo.
 *
 * The engine and every rule under ``src/guard/``, and their tests
 * under ``tests/guard/``, are the corvis workspace's guard
 * (``MCPs/mcp-shared``), lifted byte for byte and held identical to the
 * workspace's committed copy by ``lift-lock.ts``. This module is this
 * repository's own part: it runs that engine over the directories this
 * repository owns and reports what it finds.
 *
 * The rules are the workspace's own, unedited: no ``@ts-`` escape
 * hatches, no ``eslint-`` or ``v8`` disable comments, no trivial or
 * function type aliases, no test mocks, weak assertions, fake fetches
 * or patched globals, no silent catch arms in ``src``, and the rest of
 * the corvis set, whose path scopes simply do not reach a repo shaped
 * like this one.
 */

import { existsSync, readFileSync, readdirSync } from "node:fs";

import { runGuard } from "../src/guard/runner.js";
import type { GuardIO } from "../src/guard/types.js";
import type { ReportWriter } from "./_test_hooks.js";
import { streamWriter } from "./report-writer.js";

/** Every directory holding TypeScript this repo owns. */
export const SCAN_DIRS: readonly string[] = ["src", "tests", "scripts"];

/** The guard's filesystem access, backed by ``node:fs``. */
export const nodeGuardIO: GuardIO = {
  existsSync: (dir: string): boolean => existsSync(dir),
  readdirSync: (dir, opts) => readdirSync(dir, opts),
  readFileSync: (filePath: string, encoding: "utf8"): string => readFileSync(filePath, encoding),
};

/**
 * Run the guard over a tree and report it.
 *
 * Args:
 *   root: The tree's root.
 *   dirs: Directories under ``root`` to scan.
 *   writer: Where the report goes.
 *
 * Returns:
 *   The process exit code: 0 when no rule fires, 1 otherwise.
 */
export function runRepoGuard(root: string, dirs: readonly string[], writer: ReportWriter): number {
  // ``root`` twice, deliberately. The lifted runner takes the scanned
  // root and the WORKSPACE root separately so a monorepo rule can scope
  // or exempt one package's file by its full path: upstream, scanning
  // ``packages/tenant`` has to judge paths against the repository above
  // it. This repo is a single package that IS its own repository, so the
  // two spellings coincide and there is nothing to walk up to. Resolving
  // it with the runner's ``findWorkspaceRoot`` instead would add a throw
  // for a tree with no ``.git`` and buy nothing, since every caller here
  // already passes the repository root.
  const result = runGuard(root, root, dirs, nodeGuardIO);
  if (!result.passed) {
    for (const violation of result.violations) {
      writer.err(`${violation.file}:${String(violation.line)} [${violation.rule}] ${violation.text}`);
    }
    writer.err(`guard: ${String(result.violations.length)} violation(s)`);
    return 1;
  }
  writer.out(`guard: ${dirs.join(", ")} clean`);
  return 0;
}

/**
 * The guard as ``make lint`` runs it: every directory this repo owns,
 * reported to the process streams.
 *
 * Args:
 *   root: This repo's root.
 *
 * Returns:
 *   The process exit code.
 */
export function main(root: string): number {
  return runRepoGuard(root, SCAN_DIRS, streamWriter(process.stdout, process.stderr));
}
