/**
 * ``no-direct-harness-promoted-build-mutation`` — the promoted build
 * mirror's canonical-writer ban (mig 528, board task 8cb7a08e).
 *
 * Structured as the session-ledger twin beside it: registration, one
 * case per banned statement shape, the exemption, the load-bearing
 * negative (a same-named directory OUTSIDE ``packages/db`` is still
 * flagged), and the out-of-scope paths.
 */

import { describe, expect, it } from "vitest";
import { HARNESS_BUILD_WRITER_RULES } from "../../../../src/guard/rules/harness-build-writer.js";
import { RULES } from "../../../../src/guard/rules/index.js";
import { checkContent } from "../../../../src/guard/runner.js";

describe("no-direct-harness-promoted-build" + "-mutation rule", () => {
  const ruleName = "no-direct-harness-promoted-build" + "-mutation";
  const rule = RULES.find((r) => r.name === ruleName);

  const SQL_INSERT = "INSERT" + " " + "INTO " + "harness_promoted_build";
  const SQL_UPDATE = "UPDATE" + " " + "harness_promoted_build";
  const SQL_DELETE = "DELETE" + " " + "FROM " + "harness_promoted_build";

  it("is registered in RULES from its own module", () => {
    expect(rule?.name).toBe(ruleName);
    expect(HARNESS_BUILD_WRITER_RULES.map((r) => r.name)).toEqual([ruleName]);
    expect(HARNESS_BUILD_WRITER_RULES[0]).toBe(rule);
  });

  it("names the canonical writer, the reader and the file the row mirrors", () => {
    const message = rule?.message ?? "";
    expect(message).toContain("packages/db/src/harness-build/");
    expect(message).toContain("recordPromotedBuild");
    expect(message).toContain("readPromotedBuild");
    expect(message).toContain("fleet-mcp/state/promoted-build.json");
  });

  it("flags direct INSERT / UPDATE / DELETE in arbitrary src and scripts files", () => {
    for (const statement of [SQL_INSERT, SQL_UPDATE, SQL_DELETE]) {
      for (const path of ["pcsession-mcp/src/ledger/promoted.ts", "scripts/replay.ts"]) {
        const violations = checkContent(
          `await client.query("${statement} ...");\n`,
          path,
          RULES,
        );
        expect(violations.some((v) => v.rule === ruleName)).toBe(true);
      }
    }
  });

  it("does NOT flag the canonical writer's own module (exempt)", () => {
    for (const path of [
      "packages/db/src/harness-build/promoted.ts",
      "src/harness-build/promoted.ts",
    ]) {
      const violations = checkContent(
        `await client.query("${SQL_UPDATE} SET version = $1");\n`,
        path,
        RULES,
      );
      expect(violations.some((v) => v.rule === ruleName)).toBe(false);
    }
  });

  it("DOES flag a harness-build directory outside packages/db", () => {
    for (const path of [
      "pcsession-mcp/src/harness-build/promoted.ts",
      "taskboard-mcp/src/harness-build/index.ts",
    ]) {
      const violations = checkContent(
        `await client.query("${SQL_INSERT} VALUES ($1)");\n`,
        path,
        RULES,
      );
      expect(violations.some((v) => v.rule === ruleName)).toBe(true);
    }
  });

  it("does NOT flag test files or the migration (out of pathScope)", () => {
    for (const path of [
      "packages/db/tests/harness-build/promoted.test.ts",
      "packages/db/migrations/528_harness_promoted_build.sql",
    ]) {
      const violations = checkContent(
        `${SQL_INSERT} (tenant_id, version) VALUES ($1, $2);\n`,
        path,
        RULES,
      );
      expect(violations.some((v) => v.rule === ruleName)).toBe(false);
    }
  });
});
