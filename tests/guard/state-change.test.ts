/**
 * The ``state-change-verified`` rule (board task c96e8791).
 *
 * THE INCIDENT (board task 5895c980): the harness gate's ``promote()`` ran
 * an install that swaps the launcher, the install hung and was killed
 * mid-swap, and ``promote()`` neither checked that the launcher existed
 * afterwards nor had anything to put back. The operator, 2026-10-07: "this
 * cannot stand". These cases pin which functions are state changes and
 * what each must reach to pass.
 */

import * as path from "path";
import { afterEach, describe, expect, it } from "vitest";

import { checkStateChangeVerified, STATE_CHANGE_RULE } from "../../src/guard/state-change.js";

import { packageTree, REAL_IO, removeTrees, SCAN_DIRS } from "./_effect-tree.js";

afterEach(removeTrees);

const VERIFY = "verify the resulting state (a verify*, check*, probe* or *exists* call)";
const RESTORE =
  "restore the previous state on failure (a restore*, rollback* or revert* call under an if, catch or finally)";
const TAIL = "a function that changes nothing should not lead with the verb (board task c96e8791)";

/**
 * The texts the rule reports for one module of a package.
 *
 * Args:
 *   source: The source of ``src/ops.ts``.
 *   extra: Further files, path to source.
 *
 * Returns:
 *   Each violation's text.
 */
function reported(source: string, extra: Readonly<Record<string, string>> = {}): readonly string[] {
  const root = packageTree({ "src/ops.ts": source, ...extra });
  return checkStateChangeVerified(root, path.dirname(root), SCAN_DIRS, REAL_IO).map((violation) => violation.text);
}

describe("checkStateChangeVerified", () => {
  it("names both obligations an install owes when it meets neither", () => {
    const root = packageTree({
      "src/ops.ts": 'import { spawn } from "node:child_process";\n\nexport function installLauncher(): void {\n  spawn("claude");\n}\n',
    });
    const violations = checkStateChangeVerified(root, path.dirname(root), SCAN_DIRS, REAL_IO);

    expect(violations).toHaveLength(1);
    expect(violations[0]?.rule).toBe(STATE_CHANGE_RULE);
    expect(violations[0]?.line).toBe(3);
    expect(violations[0]?.text).toBe(
      "installLauncher changes state (install, through installLauncher -> child_process.spawn) but does not " +
        `${VERIFY} and does not ${RESTORE}; ${TAIL}`,
    );
  });

  it.each([
    'import { spawn } from "node:child_process";\nexport function recordDeploy(): void { spawn("x"); }\n',
    'export function installSignalHandler(): void { process.on("SIGINT", () => {}); }\n',
    "export function deployReasons(): string[] { return []; }\n",
    'import { spawn } from "node:child_process";\nexport default function (): void { spawn("x"); }\n',
  ])("is no state change without a leading verb and an effect: %s", (source) => {
    expect(reported(source)).toEqual([]);
  });

  it("still owes the restore when it only verifies", () => {
    expect(
      reported(
        'import { renameSync } from "node:fs";\nexport function swapLauncher(): void {\n' +
          '  renameSync("a", "b");\n  launcherExists();\n  restorePrevious();\n}\n',
      ),
    ).toEqual([
      `swapLauncher changes state (swap, through swapLauncher -> fs.renameSync) but does not ${RESTORE}; ${TAIL}`,
    ]);
  });

  it.each([
    "if (!checkUp()) { restorePrevious(); }",
    "if (checkUp()) { done(); } else { rollback(); }",
    "if (checkUp()) done(); else rollback();",
    "const _ = checkUp() ? done() : revert();",
    'try { checkUp(); } catch { rollBackTo("x"); }',
    "try { checkUp(); } finally { restorePrevious(); }",
    "switch (checkUp()) { case false: restorePrevious(); break; default: done(); }",
    "switch (checkUp()) { default: restorePrevious(); }",
    "if (!probe()) { putBack(); }",
    "try { verify(); } catch { ops.putBack(); }",
    "const _ = checkUp() ? done() : new Restorer();\nif (!checkUp()) { restoreState(); }",
  ])("is satisfied by a restore under a branch: %s", (guarded) => {
    const source =
      'import { spawn } from "node:child_process";\nimport * as ops from "./ops.js";\n' +
      "export function putBack(): void { restorePrevious(); }\n" +
      `export function restartService(): void {\n  spawn("x");\n  ${guarded}\n}\n`;

    expect(reported(source)).toEqual([]);
  });

  it("does not count a branch that restores nothing", () => {
    expect(
      reported(
        'import { spawn } from "node:child_process";\nfunction log(): void {}\n' +
          'export function deploy(): void {\n  spawn("x");\n  checkUp();\n' +
          '  if (FAILED) { log(); HANDLERS[0](); console.error("failed"); }\n  try { done(); } catch {}\n}\n',
      ),
    ).toEqual([`deploy changes state (deploy, through deploy -> child_process.spawn) but does not ${RESTORE}; ${TAIL}`]);
  });

  it("reaches both obligations through helpers in other modules", () => {
    expect(
      reported(
        'import * as safety from "./safety.js";\nimport { guarded } from "./safety.js";\n' +
          "export function upgrade(): void { safety.moveIntoPlace(); guarded(); }\n",
        {
          "src/safety.ts":
            'import { renameSync } from "node:fs";\nexport function moveIntoPlace(): void { renameSync("a", "b"); }\n' +
            "export function guarded(): void { if (!verifySwap()) { revertSwap(); } }\n",
        },
      ),
    ).toEqual([]);
  });

  it("counts a hooks call as an effect only for an effect seam's name", () => {
    const hooks =
      'import { spawn } from "node:child_process";\nfunction run(): void { spawn("x"); }\nfunction now(): number { return 0; }\n' +
      "export function createDefaultHooks(): unknown { return { run, now }; }\n";

    expect(
      reported(
        "export function promote(hooks: Hooks): void { hooks.run(); }\n" +
          "export function restartClock(hooks: Hooks): void { hooks.now(); }\n",
        { "src/_test_hooks.ts": hooks },
      ),
    ).toEqual([
      `promote changes state (promote, through promote -> hooks.run) but does not ${VERIFY} and does not ${RESTORE}; ${TAIL}`,
    ]);
  });

  it("reads nested functions and never test code", () => {
    const texts = reported(
      'import { spawn } from "node:child_process";\nexport function outer(): void {\n' +
        '  const installInner = (): void => { spawn("x"); };\n  installInner();\n}\n',
      { "tests/ops.test.ts": 'import { spawn } from "node:child_process";\nfunction installFixture(): void { spawn("x"); }\n' },
    );

    expect(texts.map((text) => text.split(" changes state")[0])).toEqual(["installInner"]);
  });
});
