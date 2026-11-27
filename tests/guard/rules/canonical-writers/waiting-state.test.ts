/**
 * ``waiting-state-no-hatch`` (board task 5685db18, A4): the board's
 * waiting-state and short-wait writers read no environment variable and
 * carry no identifier naming an override, force, skip, allowlist,
 * exemption or bypass. Each planted hatch fails; the prose saying there is
 * none passes, because the rule reads code only; files outside its four
 * writers are out of scope.
 */

import { describe, expect, it } from "vitest";
import { RULES } from "../../../../src/guard/rules/index.js";
import { checkContent } from "../../../../src/guard/runner.js";

describe("waiting-state-no" + "-hatch rule", () => {
  const ruleName = "waiting-state-no" + "-hatch";
  const rule = RULES.find((r) => r.name === ruleName);
  const scoped = [
    "packages/db/src/agent-tasks/waiting.ts",
    "packages/db/src/agent-tasks/short-wait.ts",
    "packages/db/src/agent-tasks/status.ts",
    "src/agent-tasks/closure-release.ts",
  ];

  it("is registered and names the writers and the migration in its message", () => {
    expect(rule?.name).toBe(ruleName);
    expect(rule?.codeOnly).toBe(true);
    for (const word of ["waiting.ts", "short-wait.ts", "status.ts", "closure-release.ts", "mig 659"]) {
      expect(rule?.message).toContain(word);
    }
  });

  it("fails every planted hatch in every writer", () => {
    const hatches = [
      "const fromEnv = process" + ".env.WAIT_BOUND;",
      "if (params.force" + "Open) {",
      "const skip" + "Waits = true;",
      "const ROOM_ALLOW" + "LIST = ['coordination'];",
      "export const WAIT_" + "EXEMPT_TASKS = [];",
      "function bypass" + "Invariant(): void {}",
      "const override" + "Bound = 30;",
      "const escape" + "Hatch = 1;",
      "const white" + "_list = [];",
    ];
    for (const path of scoped) {
      for (const hatch of hatches) {
        const violations = checkContent(`const a = 1;\n${hatch}\n`, path, RULES);
        expect(violations.filter((v) => v.rule === ruleName)).toEqual([
          { file: path, line: 2, rule: ruleName, text: rule?.message },
        ]);
      }
    }
  });

  it("passes the writers' own prose and a string naming a hatch", () => {
    const prose =
      "/**\n * There is no override, flag, allow" + "list or force argument here.\n */\n" +
      'const said = "no by' + 'pass";\n';
    expect(checkContent(prose, scoped[0] ?? "", RULES).filter((v) => v.rule === ruleName)).toEqual([]);
  });

  it("leaves every other file to the other rules", () => {
    const hatch = "const skip" + "Waits = true;\n";
    for (const path of [
      "packages/db/src/agent-tasks/claim.ts",
      "taskboard-mcp/src/tools/update.ts",
      "packages/db/tests/agent-tasks/waiting.test.ts",
    ]) {
      expect(checkContent(hatch, path, RULES).filter((v) => v.rule === ruleName)).toEqual([]);
    }
  });
});
