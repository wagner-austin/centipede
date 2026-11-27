/**
 * The ``effect-seam-twin`` rule's verdict (board task c96e8791).
 *
 * THE INCIDENT (board task 5895c980): the harness gate's suite stood at
 * 100 percent while every test reached the installer through a fake, and
 * the real implementation was covered by one quick, successful command. A
 * hung install was killed mid-swap and the machine was left with no
 * launcher. These cases pin the two ways a seam fails the rule, and the
 * one way it passes.
 */

import * as path from "path";
import { afterEach, describe, expect, it } from "vitest";

import { checkEffectSeamTwin, EFFECT_SEAM_RULE } from "../../src/guard/effect-seam.js";

import { packageTree, REAL_IO, removeTrees, SCAN_DIRS } from "./_effect-tree.js";

afterEach(removeTrees);

const HOOKS = 'import { spawn } from "node:child_process";\n\nexport function run(): void {\n  spawn("x");\n}\n';

const KINDS = "(a timeout, a nonzero exit, a kill, a refused connection or an OS error, as its kind has)";

/**
 * The rule's violations for a package, paths spelled from its parent.
 *
 * Args:
 *   files: The package.
 *
 * Returns:
 *   The violations.
 */
function check(files: Readonly<Record<string, string>>): ReturnType<typeof checkEffectSeamTwin> {
  const root = packageTree(files);
  return checkEffectSeamTwin(root, path.dirname(root), SCAN_DIRS, REAL_IO);
}

describe("checkEffectSeamTwin", () => {
  it("reports a seam no test runs, naming its chain and what to write", () => {
    const violations = check({ "src/_test_hooks.ts": HOOKS, "tests/other.test.ts": 'it("x", () => {});\n' });

    expect(violations).toHaveLength(1);
    expect(violations[0]?.rule).toBe(EFFECT_SEAM_RULE);
    expect(violations[0]?.line).toBe(3);
    expect(violations[0]?.file.replace(/\\/g, "/")).toMatch(/^effect-tree-[^/]+\/src\/_test_hooks\.ts$/);
    expect(violations[0]?.text).toBe(
      "effect seam _test_hooks.ts:run (process: run -> child_process.spawn): no test runs its real " +
        "implementation; call it in a test by name, through its module, or as <factory>().<field>, " +
        `and make that test drive it into a process failure ${KINDS} (board task c96e8791)`,
    );
  });

  it("reports real tests that fail nothing of the seam's kind", () => {
    const violations = check({
      "src/_test_hooks.ts": HOOKS,
      "tests/run.test.ts": 'import { run } from "../src/_test_hooks.js";\nit("runs", () => { run(); expect(err.code).toBe("EACCES"); });\n',
    });

    expect(violations.map((violation) => violation.text)).toEqual([
      "effect seam _test_hooks.ts:run (process: run -> child_process.spawn): its real tests " +
        `(tests/run.test.ts::runs) exercise no process failure; one of them must drive it into one ${KINDS} ` +
        "(board task c96e8791)",
    ]);
  });

  it("passes a seam whose real test drives it into its own kind of failure, and ignores a quiet one", () => {
    const violations = check({
      "src/_test_hooks.ts": `${HOOKS}export function quiet(): void {}\n`,
      "tests/run.test.ts":
        'import { run } from "../src/_test_hooks.js";\nit("is killed", () => { run(); expect(result.signal).toBe("SIGKILL"); });\n',
    });

    expect(violations).toEqual([]);
  });
});
