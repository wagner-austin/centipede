/**
 * The ``no-direct-sms-texts-mutation`` rule: every INSERT INTO / UPDATE /
 * DELETE FROM ``sms_texts`` outside the canonical writer is a violation,
 * and the writer at its full path, the guard's own source, migrations and
 * tests are not.
 */
import { describe, expect, it } from "vitest";
import { RULES } from "../../../../src/guard/rules/index.js";
import { checkContent } from "../../../../src/guard/runner.js";

describe("no-direct-sms-texts" + "-mutation rule", () => {
  const ruleName = "no-direct-sms-texts" + "-mutation";
  const rule = RULES.find((r) => r.name === ruleName);

  const SQL_INSERT = "INSERT" + " " + "INTO " + "sms_texts";
  const SQL_UPDATE = "UPDATE" + " " + "sms_texts";
  const SQL_DELETE = "DELETE" + " " + "FROM sms_texts";

  function flagged(content: string, path: string): boolean {
    return checkContent(content, path, RULES).some((v) => v.rule === ruleName);
  }

  it("is registered in RULES with a message naming the writer's three entry points", () => {
    expect(rule?.name).toBe(ruleName);
    expect(rule?.message).toContain("packages/tenant/src/sms-texts.ts");
    expect(rule?.message).toContain("recordReceivedText");
    expect(rule?.message).toContain("recordOutgoingText");
    expect(rule?.message).toContain("settleOutgoingText");
  });

  it("flags a direct INSERT, UPDATE and DELETE in a src file", () => {
    expect(flagged(`await q("${SQL_INSERT} (body) VALUES ($1)");\n`, "src/some-module.ts")).toBe(true);
    expect(flagged(`await q("${SQL_UPDATE} SET body = $1");\n`, "src/other.ts")).toBe(true);
    expect(flagged(`await q("${SQL_DELETE} WHERE id = $1");\n`, "src/cleanup.ts")).toBe(true);
  });

  it("flags a direct write in scripts/", () => {
    expect(flagged(`await q("${SQL_UPDATE} SET outcome = 'handed'");\n`, "scripts/helper.ts")).toBe(true);
  });

  it("does NOT flag a SELECT anywhere, nor a table whose name only starts the same", () => {
    expect(flagged('await q("SELECT id FROM sms_texts WHERE phone_e164 = $1");\n', "mcp-proxy/src/x.ts")).toBe(false);
    expect(flagged(`await q("${SQL_INSERT}_archive (id) VALUES ($1)");\n`, "src/other.ts")).toBe(false);
  });

  it("exempts the writer by its full path, not its basename", () => {
    const content = `await q("${SQL_INSERT} VALUES ($1)");\n`;
    expect(flagged(content, "packages/tenant/src/sms-texts.ts")).toBe(false);
    expect(flagged(content, "packages\\tenant\\src\\sms-texts.ts")).toBe(false);
    expect(flagged(content, "mcp-proxy/src/sms-texts.ts")).toBe(true);
  });

  it("does NOT flag the guard's own source, migrations or tests", () => {
    const content = `${SQL_INSERT} (body) VALUES ($1);\n`;
    expect(flagged(content, "mcp-shared/src/guard/rules/canonical-writers-tenancy.ts")).toBe(false);
    expect(flagged(content, "packages/db/migrations/670_sms_texts.sql")).toBe(false);
    expect(flagged(content, "packages/tenant/tests/test_sms_texts/writer.test.ts")).toBe(false);
  });
});
