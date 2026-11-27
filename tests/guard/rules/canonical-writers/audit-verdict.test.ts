/**
 * ``audit-verdict-no-hatch`` (board task 8aca0fb7, A5): the board's audit
 * modules, which take a verdict from the audit program alone and count its
 * failures, read no environment variable and carry no identifier naming an
 * override, force, skip, allowlist, exemption or bypass. Each planted hatch
 * fails in each module; the prose saying there is none passes, because the
 * rule reads code only; files outside the six modules are out of scope.
 * Since mig 941 (board task e98698bd) the six are the verdict, review, hold,
 * closure, verifier and failure modules.
 */

import { describe, expect, it } from "vitest";
import { RULES } from "../../../../src/guard/rules/index.js";
import { checkContent } from "../../../../src/guard/runner.js";

describe("audit-verdict-no" + "-hatch rule", () => {
  const ruleName = "audit-verdict-no" + "-hatch";
  const rule = RULES.find((r) => r.name === ruleName);
  const scoped = [
    "packages/db/src/agent-tasks/verdicts.ts",
    "packages/db/src/agent-tasks/closure-reviews.ts",
    "packages/db/src/agent-tasks/audited-closure.ts",
    "packages/db/src/agent-tasks/audit-holds.ts",
    "packages/db/src/agent-tasks/audit-verifier.ts",
    "src/agent-tasks/audit-failures.ts",
  ];

  it("is registered and names the modules and the migrations in its message", () => {
    expect(rule?.name).toBe(ruleName);
    expect(rule?.codeOnly).toBe(true);
    for (const word of [
      "verdicts.ts",
      "closure-reviews.ts",
      "audited-closure.ts",
      "audit-holds.ts",
      "audit-verifier.ts",
      "audit-failures.ts",
      "mig 661",
      "mig 941",
    ]) {
      expect(rule?.message).toContain(word);
    }
  });

  it("fails every planted hatch in every module", () => {
    const hatches = [
      "const fromEnv = process" + ".env.AUDIT_VERIFIER_LABEL;",
      "if (params.force" + "Verdict) {",
      "const skip" + "Verifier = true;",
      "const LABEL_ALLOW" + "LIST = ['manager-audit-1004'];",
      "export const AUDIT_" + "EXEMPT_ROOMS = [];",
      "function bypass" + "Identity(): void {}",
      "const override" + "Limit = 5;",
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

  it("passes the modules' own prose and a string naming a hatch", () => {
    const prose =
      "/**\n * No session's verdict is taken, and no flag or over" + "ride makes one.\n */\n" +
      'const said = "no by' + 'pass";\n';
    expect(checkContent(prose, scoped[0] ?? "", RULES).filter((v) => v.rule === ruleName)).toEqual([]);
  });

  it("leaves every other file to the other rules", () => {
    const hatch = "const skip" + "Verifier = true;\n";
    for (const path of [
      "packages/db/src/agent-tasks/claim.ts",
      "packages/db/src/agent-tasks/audit-settlement.ts",
      "packages/db/src/agent-tasks/verdicts-extra.ts",
      "packages/db/tests/agent-tasks/audit-failures.test.ts",
    ]) {
      expect(checkContent(hatch, path, RULES).filter((v) => v.rule === ruleName)).toEqual([]);
    }
  });
});
