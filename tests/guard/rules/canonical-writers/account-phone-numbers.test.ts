/**
 * The ``no-direct-account-phone-numbers-mutation`` rule: every INSERT
 * INTO / UPDATE / DELETE FROM ``account_phone_numbers`` outside the
 * canonical writer is a violation, and the writer at its full path, the
 * guard's own source, migrations and tests are not.
 */
import {
  describe,
  expect,
  it,
} from "vitest";
import {
  RULES,
} from "../../../../src/guard/rules/index.js";
import {
  checkContent,
} from "../../../../src/guard/runner.js";

describe("no-direct-account-phone-numbers" + "-mutation rule", () => {
  const ruleName = "no-direct-account-phone-numbers" + "-mutation";
  const rule = RULES.find((r) => r.name === ruleName);

  const SQL_INSERT = "INSERT" + " " + "INTO " + "account_phone_numbers";
  const SQL_UPDATE = "UPDATE" + " " + "account_phone_numbers";
  const SQL_DELETE = "DELETE" + " " + "FROM account_phone_numbers";

  function flagged(content: string, path: string): boolean {
    return checkContent(content, path, RULES).some((v) => v.rule === ruleName);
  }

  it("is registered in RULES with a message naming the writer's two entry points", () => {
    expect(rule?.name).toBe(ruleName);
    expect(rule?.message).toContain("packages/tenant/src/phone-numbers.ts");
    expect(rule?.message).toContain("attachVerifiedPhoneInTx");
    expect(rule?.message).toContain("removeAccountPhone");
  });

  it("flags a direct INSERT, UPDATE and DELETE in a src file", () => {
    expect(flagged(`await q("${SQL_INSERT} (id) VALUES ($1)");\n`, "src/some-module.ts")).toBe(true);
    expect(flagged(`await q("${SQL_UPDATE} SET verified_at = NOW()");\n`, "src/other.ts")).toBe(true);
    expect(flagged(`await q("${SQL_DELETE} WHERE id = $1");\n`, "src/cleanup.ts")).toBe(true);
  });

  it("flags a direct write in scripts/", () => {
    expect(flagged(`await q("${SQL_UPDATE} SET removed_at = NULL");\n`, "scripts/helper.ts")).toBe(true);
  });

  it("does NOT flag a SELECT anywhere", () => {
    const content = 'await q("SELECT p.id FROM account_phone_numbers p WHERE p.phone_e164 = $1");\n';
    expect(flagged(content, "packages/tenant/src/api-keys.ts")).toBe(false);
  });

  it("exempts the writer by its full path, not its basename", () => {
    const content = `await q("${SQL_INSERT} VALUES ($1)");\n`;
    expect(flagged(content, "packages/tenant/src/phone-numbers.ts")).toBe(false);
    expect(flagged(content, "packages\\tenant\\src\\phone-numbers.ts")).toBe(false);
    expect(flagged(content, "mcp-proxy/src/phone-numbers.ts")).toBe(true);
  });

  it("does NOT flag the guard's own source, migrations or tests", () => {
    const content = `${SQL_INSERT} (id) VALUES ($1);\n`;
    expect(flagged(content, "mcp-shared/src/guard/rules/canonical-writers-tenancy.ts")).toBe(false);
    expect(flagged(content, "packages/db/migrations/624_account_phone_numbers.sql")).toBe(false);
    expect(flagged(content, "packages/tenant/tests/test_phone_numbers.test.ts")).toBe(false);
  });
});
