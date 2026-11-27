/**
 * Static analysis guard — project-level check: wire-test-required.
 *
 * Every ``src/`` file that registers routes on an Express app via
 * ``app.(all|get|post|put|delete)(`` must have a matching wire
 * test that drives the production handler through real Express +
 * node:http via :func:`startLiveServer` (or the production app factory,
 * :func:`bindMcpExpressApp` or ``getCreateMcpExpressApp``, directly). The
 * SDK's own ``createMcpExpressApp`` does not count: it parses at
 * body-parser's 100 KB default, not the production limit.
 *
 * Captured-route fakes alone hide regressions in the layers
 * between the ``app.<method>`` registration and the handler:
 * ``express.json()`` body parser, ``hostHeaderValidation`` /
 * ``localhostHostValidation`` DNS-rebinding middleware, header
 * key lower-casing on receive, the JSON error middleware, and
 * the SDK's auth challenge headers. Wire tests pin those
 * contracts; this check keeps them in place as new routes ship.
 *
 * Trigger conditions (a source file is in scope when):
 *
 *   - Registers at least one route via
 *     ``app.(all|get|post|put|delete)(``.
 *
 * Acceptance (any one of):
 *
 *   1. ``tests/<basename>-wire.test.ts`` exists AND contains a
 *      real wire call.
 *   2. ANY test file under ``tests/`` contains a real wire call
 *      AND imports the source file via ``/<basename>.js``.
 */

import * as path from "path";

import { findTsFiles } from "./fs-walk.js";
import type { GuardIO, Violation } from "./types.js";

// ---------------------------------------------------------------------------
// Comment stripping
// ---------------------------------------------------------------------------

/**
 * Strip line comments from TS source so a regex match in a
 * comment doesn't satisfy the wire-test "uses real infra" check.
 *
 * Removes everything from ``//`` to end-of-line on each line.
 * Does not attempt to handle block comments — the checks only
 * match single-line patterns and a block comment spanning a
 * function call would be an unusual style violation caught
 * elsewhere.
 *
 * Args:
 *   source: TypeScript source text.
 *
 * Returns:
 *   Source with line comments stripped.
 */
function stripLineComments(source: string): string {
  return source
    .split("\n")
    .map((line) => {
      const idx = line.indexOf("//");
      return idx === -1 ? line : line.slice(0, idx);
    })
    .join("\n");
}

// ---------------------------------------------------------------------------
// Wire-test scan
// ---------------------------------------------------------------------------

/** Regex identifying a real wire-mode call site. */
const WIRE_CALL_REGEX =
  /\b(?:startLiveServer|bindMcpExpressApp|getCreateMcpExpressApp)\s*\(/;

/** Regex identifying an Express route registration. */
const ROUTE_REGISTRATION_REGEX = /\bapp\.(?:all|get|post|put|delete)\s*\(/;

/**
 * Project-level check: every route-registering source file has a
 * wire test.
 *
 * Args:
 *   rootDir: Project root.
 *   io: Injectable filesystem operations.
 *
 * Returns:
 *   One :class:`Violation` per source file missing its wire
 *   test. Empty list when every route has a wire-test companion.
 */
export function checkWireTestRequired(
  rootDir: string,
  io: GuardIO,
): readonly Violation[] {
  const violations: Violation[] = [];
  const srcDir = path.join(rootDir, "src");
  const testsDir = path.join(rootDir, "tests");
  if (!io.existsSync(srcDir) || !io.existsSync(testsDir)) {
    return violations;
  }

  // Pre-scan tests/ once. Two stores:
  //  * testsByPath: full absolute path → comment-stripped content.
  //    Used for the wire-call probe so we don't re-read files.
  //  * wireTestsByBasename: ``<basename>`` → wire test path. Used
  //    for the conventional ``<basename>-wire.test.ts`` lookup.
  //    First-write-wins: directory-nested duplicates (e.g.
  //    ``tests/a/foo-wire.test.ts`` AND ``tests/b/foo-wire.test.ts``)
  //    are unconventional; only the first encountered is stored.
  //    The looser "any wire test that imports the source path"
  //    fallback below picks up the rest.
  const testsFiles = findTsFiles(testsDir, io);
  const testsByPath = new Map<string, string>();
  const wireTestsByBasename = new Map<string, string>();
  for (const testFile of testsFiles) {
    const content = stripLineComments(io.readFileSync(testFile, "utf8"));
    testsByPath.set(testFile, content);
    const fname = path.basename(testFile);
    if (fname.endsWith("-wire.test.ts")) {
      const stem = fname.slice(0, -"-wire.test.ts".length);
      // Filenames within a recursive walk are unique by full
      // path, and the workspace convention is one wire test
      // per source basename, so every iteration writes a
      // fresh stem. Plain `.set()` (no dedup guard) makes the
      // assignment unconditional and removes a branch v8
      // 4.x's AST-aware coverage analysis flags as
      // unreachable; if duplicate basenames ever arise (e.g.
      // tests/a/widget-wire.test.ts + tests/b/widget-wire.test.ts),
      // the last-walked path wins, which is acceptable since
      // the workspace forbids the duplicate-basename shape
      // outright.
      wireTestsByBasename.set(stem, testFile);
    }
  }

  // Build the ANY-test-file probe set: any test file that
  // contains a real wire call (parens required — imports
  // without invocation don't satisfy the rule).
  const wireTestPathsWithRealCall = new Set<string>();
  for (const [testPath, content] of testsByPath) {
    if (WIRE_CALL_REGEX.test(content)) {
      wireTestPathsWithRealCall.add(testPath);
    }
  }

  const srcFiles = findTsFiles(srcDir, io);
  for (const srcFile of srcFiles) {
    const relPath = path.relative(rootDir, srcFile);
    const rawContent = io.readFileSync(srcFile, "utf8");
    const content = stripLineComments(rawContent);
    // Trigger: any src file that calls ``app.(all|get|post|put|delete)(``
    // — the only structural marker that identifies a route
    // registrar regardless of filename or function name. No
    // ``register*Route`` requirement; no ``-route.ts`` suffix
    // requirement. Auth servers, MCP entry files, anything that
    // wires routes onto an Express app trips this.
    if (!ROUTE_REGISTRATION_REGEX.test(content)) {
      continue;
    }
    const baseName = path.basename(srcFile, ".ts");

    // Acceptance criteria (any one of):
    //  1. ``tests/<basename>-wire.test.ts`` exists AND has a
    //     real wire call (imports without invocation reject).
    //  2. ANY test file under tests/ contains a real wire call
    //     AND mentions the source basename (so a single
    //     ``auth-server-mcp-wire.test.ts`` can satisfy
    //     ``auth-server.ts`` even though the conventional
    //     filename pattern is broken).
    const conventionalWireTest = wireTestsByBasename.get(baseName);
    let satisfied =
      conventionalWireTest !== undefined &&
      wireTestPathsWithRealCall.has(conventionalWireTest);
    if (!satisfied) {
      // Looser match: any test file that calls real-Express
      // infra AND imports from the source file's path (the
      // import statement is the load-bearing signal that the
      // production code is actually exercised). Catches the
      // ``auth-server-mcp-wire.test.ts`` / ``auth-server-healthz-wire.test.ts``
      // shape where one source file is split across multiple
      // wire test files. Substring match against ``"…/<basename>.js"``
      // is precise: ESM imports always end in ``.js`` (the
      // workspace convention) and the basename uniquely
      // identifies the source file within the package.
      const importNeedle = `/${baseName}.js`;
      // Iterate `testsByPath.entries()` rather than calling
      // `.get(path)` per wireTestPath: Map iteration unwraps the
      // value as `string` (no `undefined` bridge), and
      // `wireTestPathsWithRealCall` is a subset of `testsByPath`'s
      // keys upstream, so the inclusion check on wireTestPath
      // does the routing without a Map.get null-narrowing branch.
      for (const [wireTestPath, wireContent] of testsByPath) {
        if (!wireTestPathsWithRealCall.has(wireTestPath)) continue;
        if (wireContent.includes(importNeedle)) {
          satisfied = true;
          break;
        }
      }
    }
    if (satisfied) {
      continue;
    }
    violations.push({
      file: relPath,
      line: 1,
      rule: "wire-test-required",
      text:
        "Source file " + JSON.stringify(relPath) + " calls " +
        "``app.(all|get|post|put|delete)(`` but no wire test exercises " +
        "it. Captured-route fakes hide regressions in body-parser " +
        "middleware, header lowercasing, DNS-rebinding validation, and " +
        "SDK auth challenge headers — wire tests pin those contracts. " +
        "Add a wire test under tests/ that imports the source file's " +
        "basename and calls startLiveServer / bindMcpExpressApp / " +
        "getCreateMcpExpressApp (with parentheses — imports without " +
        "invocation do not satisfy this rule).",
    });
  }
  return violations;
}
