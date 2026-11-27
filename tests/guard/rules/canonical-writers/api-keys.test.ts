/**
 * The ``no-direct-tenant-api-keys-mutation`` rule: every INSERT INTO /
 * UPDATE / DELETE FROM ``tenant_api_keys`` outside the canonical writer
 * is a violation, and the writer at its full path, the guard's own
 * source, migrations and tests are not.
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

describe("no-direct-tenant-api-keys" + "-mutation rule", () => {
  const ruleName = "no-direct-tenant-api-keys" + "-mutation";
  const rule = RULES.find((r) => r.name === ruleName);

  const SQL_INSERT_KEYS = "INSERT" + " " + "INTO " + "tenant_api_keys";
  const SQL_UPDATE_KEYS = "UPDATE" + " " + "tenant_api_keys";
  const SQL_DELETE_KEYS = "DELETE" + " " + "FROM tenant_api_keys";

  function flagged(content: string, path: string): boolean {
    return checkContent(content, path, RULES).some((v) => v.rule === ruleName);
  }

  it("is registered in RULES with a message naming the writer's three entry points", () => {
    expect(rule?.name).toBe(ruleName);
    expect(rule?.message).toContain("packages/tenant/src/api-keys.ts");
    expect(rule?.message).toContain("createTenantApiKey");
    expect(rule?.message).toContain("revokeTenantApiKey");
    expect(rule?.message).toContain("ensureConfiguredApiKey");
  });

  it("flags a direct INSERT INTO tenant_api_keys in a src file", () => {
    const content =
      'await client.query("' +
      SQL_INSERT_KEYS +
      ' (tenant_id, name, key_hash) VALUES ($1, $2, $3)");\n';
    expect(flagged(content, "src/some-module.ts")).toBe(true);
  });

  it("flags a direct UPDATE tenant_api_keys in a src file", () => {
    const content =
      'await client.query("' +
      SQL_UPDATE_KEYS +
      ' SET revoked_at = NULL WHERE name = $1");\n';
    expect(flagged(content, "src/other-module.ts")).toBe(true);
  });

  it("flags a direct INSERT in scripts/", () => {
    const content = 'await client.query("' + SQL_INSERT_KEYS + ' VALUES (...)");\n';
    expect(flagged(content, "scripts/some-operator-helper.ts")).toBe(true);
  });

  it("does NOT flag a SELECT from tenant_api_keys anywhere", () => {
    const content =
      'await query("SELECT k.tenant_id FROM tenant_api_keys k WHERE k.key_hash = $1");\n';
    expect(flagged(content, "src/auth-server/mcp-auth-gate.ts")).toBe(false);
  });

  it("does NOT flag the canonical writer api-keys.ts", () => {
    const insertContent = 'await query("' + SQL_INSERT_KEYS + ' VALUES ($1)");\n';
    const updateContent = 'await query("' + SQL_UPDATE_KEYS + ' SET revoked_at = NOW()");\n';
    expect(flagged(insertContent, "packages/tenant/src/api-keys.ts")).toBe(false);
    expect(flagged(updateContent, "packages/tenant/src/api-keys.ts")).toBe(false);
  });

  it("flags a direct DELETE FROM tenant_api_keys, since a revoked row is history", () => {
    const content =
      'await client.query("' + SQL_DELETE_KEYS + ' WHERE revoked_at IS NOT NULL");\n';
    expect(flagged(content, "src/some-cleanup.ts")).toBe(true);
  });

  it("exempts the writer by its full path, not its basename", () => {
    // A basename exemption would let any src/ file called api-keys.ts
    // write the table directly (audit 6ed38af3); only the tenant
    // package's writer is exempt.
    const content = 'await query("' + SQL_INSERT_KEYS + ' VALUES ($1)");\n';
    expect(flagged(content, "mcp-proxy/src/api-keys.ts")).toBe(true);
    expect(flagged(content, "packages/other/src/api-keys.ts")).toBe(true);
    expect(flagged(content, "packages\\tenant\\src\\api-keys.ts")).toBe(false);
  });

  it("does NOT flag files under guard/ (rule self-authority)", () => {
    const content = 'pattern: new RegExp("' + SQL_INSERT_KEYS + '"),\n';
    expect(
      flagged(content, "mcp-shared/src/guard/rules/canonical-writers-tenancy.ts"),
    ).toBe(false);
  });

  it("does NOT flag .sql migration files (pathScope excludes migrations/)", () => {
    const content = SQL_INSERT_KEYS + " (tenant_id, name) VALUES ($1, $2);\n";
    expect(flagged(content, "packages/db/migrations/543_tenant_api_keys.sql")).toBe(false);
  });

  it("does NOT flag test files under tests/ (pathScope excludes tests/)", () => {
    const content = 'await client.query("' + SQL_INSERT_KEYS + ' VALUES ($1)");\n';
    expect(flagged(content, "packages/tenant/tests/test_api_keys/lifecycle.test.ts")).toBe(false);
  });
});
