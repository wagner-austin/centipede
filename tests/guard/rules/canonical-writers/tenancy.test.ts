/**
 * tenants, accounts, memberships and invites — the provisioning
 * surface whose only canonical writer is provisionTenantForPreset.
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

describe("no-direct-tenants" + "-mutation rule", () => {
  const ruleName = "no-direct-tenants" + "-mutation";
  const tenantsMutationRule = RULES.find((r) => r.name === ruleName);

  const SQL_INSERT_TENANTS = "INSERT" + " " + "INTO " + "tenants";
  const SQL_INSERT_ACCOUNTS = "INSERT" + " " + "INTO " + "accounts";
  const SQL_INSERT_MEMBERSHIPS =
    "INSERT" + " " + "INTO " + "tenant_memberships";
  const SQL_INSERT_WIKI_PAGES =
    "INSERT" + " " + "INTO " + "tenant_wiki_pages";

  it("is registered in RULES", () => {
    expect(tenantsMutationRule?.name).toBe(ruleName);
  });

  it("flags direct INSERT INTO tenants in arbitrary src files", () => {
    const content =
      'await client.query("' +
      SQL_INSERT_TENANTS +
      ' (city, slug) VALUES ($1, $2)");\n';
    const violations = checkContent(content, "src/some-module.ts", RULES);
    expect(violations.some((v) => v.rule === ruleName)).toBe(true);
  });

  it("flags direct INSERT INTO accounts in arbitrary src files", () => {
    const content =
      'await client.query("' + SQL_INSERT_ACCOUNTS + ' (email) VALUES ($1)");\n';
    const violations = checkContent(content, "src/other-module.ts", RULES);
    expect(violations.some((v) => v.rule === ruleName)).toBe(true);
  });

  it("flags direct INSERT INTO tenant_memberships in arbitrary src files", () => {
    const content =
      'await client.query("' +
      SQL_INSERT_MEMBERSHIPS +
      ' (account_id) VALUES ($1)");\n';
    const violations = checkContent(content, "src/third-module.ts", RULES);
    expect(violations.some((v) => v.rule === ruleName)).toBe(true);
  });

  it("flags direct INSERT INTO tenant_wiki_pages in arbitrary src files", () => {
    const content =
      'await client.query("' +
      SQL_INSERT_WIKI_PAGES +
      ' (tenant_id, slug) VALUES ($1, $2)");\n';
    const violations = checkContent(content, "src/wiki-writer.ts", RULES);
    expect(violations.some((v) => v.rule === ruleName)).toBe(true);
  });

  it("flags direct INSERT INTO tenants in scripts/", () => {
    const content =
      'await client.query("' + SQL_INSERT_TENANTS + ' VALUES (...)");\n';
    const violations = checkContent(
      content,
      "scripts/some-operator-helper.ts",
      RULES,
    );
    expect(violations.some((v) => v.rule === ruleName)).toBe(true);
  });

  it("does NOT flag the canonical writer provision.ts (exempt)", () => {
    const content =
      'await client.query("' + SQL_INSERT_TENANTS + ' VALUES ($1, $2)");\n';
    const violations = checkContent(
      content,
      "packages/tenant/src/provision.ts",
      RULES,
    );
    expect(violations.some((v) => v.rule === ruleName)).toBe(false);
  });

  it("does NOT flag the per-table writer tenants.ts (exempt)", () => {
    const content =
      'await client.query("' + SQL_INSERT_TENANTS + ' VALUES ($1)");\n';
    const violations = checkContent(
      content,
      "packages/tenant/src/tenants.ts",
      RULES,
    );
    expect(violations.some((v) => v.rule === ruleName)).toBe(false);
  });

  it("does NOT flag the per-table writer accounts.ts (exempt)", () => {
    const content =
      'await client.query("' + SQL_INSERT_ACCOUNTS + ' VALUES ($1, $2)");\n';
    const violations = checkContent(
      content,
      "packages/tenant/src/accounts.ts",
      RULES,
    );
    expect(violations.some((v) => v.rule === ruleName)).toBe(false);
  });

  it("does NOT flag the per-table writer tenant-memberships.ts (exempt)", () => {
    const content =
      'await client.query("' + SQL_INSERT_MEMBERSHIPS + ' VALUES ($1)");\n';
    const violations = checkContent(
      content,
      "packages/tenant/src/tenant-memberships.ts",
      RULES,
    );
    expect(violations.some((v) => v.rule === ruleName)).toBe(false);
  });

  it("does NOT flag the library test-fixture helper testing.ts (exempt)", () => {
    const content =
      'await client.query("' + SQL_INSERT_TENANTS + ' VALUES ($1)");\n';
    const violations = checkContent(
      content,
      "packages/db/src/testing.ts",
      RULES,
    );
    expect(violations.some((v) => v.rule === ruleName)).toBe(false);
  });

  it("does NOT flag migrate-core.ts (exempt during Phase 7 transition)", () => {
    const content =
      'await client.query("' + SQL_INSERT_TENANTS + ' VALUES ($1)");\n';
    const violations = checkContent(
      content,
      "mcp-proxy/src/migrate-core.ts",
      RULES,
    );
    expect(violations.some((v) => v.rule === ruleName)).toBe(false);
  });

  it("does NOT flag the canonical wiki-page writer's split modules (exempt)", () => {
    const content =
      'await client.query("' + SQL_INSERT_WIKI_PAGES + ' VALUES ($1, $2)");\n';
    for (const path of [
      "packages/db/src/wiki-page-writes/upsert.ts",
      "src/wiki-page-writes/grants.ts",
    ]) {
      const violations = checkContent(content, path, RULES);
      expect(violations.some((v) => v.rule === ruleName)).toBe(false);
    }
  });

  it("DOES flag a wiki-page-writes.ts outside packages/db", () => {
    // Paired with the exemption above: scoped by directory and
    // package, so it means "the canonical writer" and not "any file
    // that happens to carry this name".
    const content =
      'await client.query("' + SQL_INSERT_WIKI_PAGES + ' VALUES ($1, $2)");\n';
    for (const path of [
      "wiki-mcp/src/wiki-page-writes.ts",
      "packages/tenant/src/wiki-page-writes.ts",
    ]) {
      const violations = checkContent(content, path, RULES);
      expect(violations.some((v) => v.rule === ruleName)).toBe(true);
    }
  });

  it("does NOT flag files under guard/ (rule self-authority)", () => {
    const content =
      'pattern: new RegExp("' + SQL_INSERT_TENANTS + '"),\n';
    const violations = checkContent(
      content,
      "mcp-shared/src/guard/rules/canonical-writers-tenancy.ts",
      RULES,
    );
    expect(violations.some((v) => v.rule === ruleName)).toBe(false);
  });

  it("does NOT flag .sql migration files (pathScope excludes migrations/)", () => {
    const content =
      SQL_INSERT_TENANTS + ' (city, slug) VALUES ($1, $2);\n';
    const violations = checkContent(
      content,
      "packages/db/migrations/265_some_mig.sql",
      RULES,
    );
    expect(violations.some((v) => v.rule === ruleName)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// no-direct-tenants-lifecycle
// ---------------------------------------------------------------------------

describe("no-direct-tenants" + "-lifecycle rule", () => {
  const ruleName = "no-direct-tenants" + "-lifecycle";
  const lifecycleRule = RULES.find((r) => r.name === ruleName);

  const SQL_UPDATE_TENANTS = "UPDATE" + " " + "tenants";
  const SQL_DELETE_TENANTS = "DELETE" + " " + "FROM tenants";

  it("is registered in RULES", () => {
    expect(lifecycleRule?.name).toBe(ruleName);
  });

  it("flags direct UPDATE tenants in arbitrary src files", () => {
    const content =
      'await client.query("' +
      SQL_UPDATE_TENANTS +
      ' SET disabled_at = NOW() WHERE slug = $1");\n';
    const violations = checkContent(content, "src/some-module.ts", RULES);
    expect(violations.some((v) => v.rule === ruleName)).toBe(true);
  });

  it("flags direct DELETE FROM tenants in scripts/", () => {
    const content =
      'await client.query("' + SQL_DELETE_TENANTS + ' WHERE slug = $1");\n';
    const violations = checkContent(
      content,
      "scripts/some-operator-helper.ts",
      RULES,
    );
    expect(violations.some((v) => v.rule === ruleName)).toBe(true);
  });

  it("does NOT flag sibling tables whose names extend tenants (word boundary)", () => {
    const content =
      'await client.query("' +
      SQL_UPDATE_TENANTS +
      '_archive SET x = 1");\n';
    const violations = checkContent(content, "src/some-module.ts", RULES);
    expect(violations.some((v) => v.rule === ruleName)).toBe(false);
  });

  it("does NOT flag the canonical lifecycle writer (exempt, package-qualified)", () => {
    const content =
      'await query("' + SQL_UPDATE_TENANTS + ' SET disabled_at = NOW()");\n';
    for (const path of [
      "packages/tenant/src/lifecycle.ts",
      "src/lifecycle.ts",
    ]) {
      const violations = checkContent(content, path, RULES);
      expect(violations.some((v) => v.rule === ruleName)).toBe(false);
    }
  });

  it("DOES flag a lifecycle.ts outside packages/tenant/src", () => {
    // Paired with the exemption above: the basename exists four
    // times in this workspace, and only the canonical writer earns
    // the exemption.
    const content =
      'await query("' + SQL_DELETE_TENANTS + ' WHERE id = $1");\n';
    const violations = checkContent(
      content,
      "mcp-proxy/src/index/lifecycle.ts",
      RULES,
    );
    expect(violations.some((v) => v.rule === ruleName)).toBe(true);
  });

  it("does NOT flag the sanctioned teardown + fixture + pool-flag writers", () => {
    const deleteContent =
      'await client.query("' + SQL_DELETE_TENANTS + ' WHERE id = $1");\n';
    const updateContent =
      'await client.query("' +
      SQL_UPDATE_TENANTS +
      ' SET is_public_pool = $1");\n';
    for (const [path, content] of [
      ["mcp-shared/src/testing.ts", deleteContent],
      ["packages/db/src/testing/tenant-seeders.ts", deleteContent],
      ["packages/db/src/visibility.ts", updateContent],
      ["mcp-shared/src/source-registry/wiki-onboarding/alignment.ts", updateContent],
    ] as const) {
      const violations = checkContent(content, path, RULES);
      expect(violations.some((v) => v.rule === ruleName)).toBe(false);
    }
  });

  it("does NOT flag files under guard/ (rule self-authority)", () => {
    const content =
      'pattern: new RegExp("' + SQL_UPDATE_TENANTS + '"),\n';
    const violations = checkContent(
      content,
      "mcp-shared/src/guard/rules/canonical-writers-tenancy.ts",
      RULES,
    );
    expect(violations.some((v) => v.rule === ruleName)).toBe(false);
  });

  it("does NOT flag .sql migration files (pathScope excludes migrations/)", () => {
    const content = SQL_UPDATE_TENANTS + " SET disabled_at = NULL;\n";
    const violations = checkContent(
      content,
      "packages/db/migrations/502_tenant_lifecycle.sql",
      RULES,
    );
    expect(violations.some((v) => v.rule === ruleName)).toBe(false);
  });

  it("does NOT flag test files under tests/ (pathScope excludes tests/)", () => {
    const content =
      'await pool.query("' + SQL_UPDATE_TENANTS + ' SET enabled_wikis = $2");\n';
    const violations = checkContent(
      content,
      "packages/tenant/tests/test_wikis.test.ts",
      RULES,
    );
    expect(violations.some((v) => v.rule === ruleName)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// no-direct-tenant-invites-mutation
// ---------------------------------------------------------------------------

describe("no-direct-tenant-invites" + "-mutation rule", () => {
  const ruleName = "no-direct-tenant-invites" + "-mutation";
  const invitesMutationRule = RULES.find((r) => r.name === ruleName);

  const SQL_INSERT_INVITES =
    "INSERT" + " " + "INTO " + "tenant_invites";
  const SQL_UPDATE_INVITES = "UPDATE" + " " + "tenant_invites";

  it("is registered in RULES", () => {
    expect(invitesMutationRule?.name).toBe(ruleName);
  });

  it("flags direct INSERT INTO tenant_invites in arbitrary src files", () => {
    const content =
      'await client.query("' +
      SQL_INSERT_INVITES +
      ' (token, preset_slug) VALUES ($1, $2)");\n';
    const violations = checkContent(content, "src/some-module.ts", RULES);
    expect(violations.some((v) => v.rule === ruleName)).toBe(true);
  });

  it("flags direct UPDATE tenant_invites in arbitrary src files", () => {
    const content =
      'await client.query("' +
      SQL_UPDATE_INVITES +
      " SET used_at = NOW() WHERE token = $1\");\n";
    const violations = checkContent(content, "src/other-module.ts", RULES);
    expect(violations.some((v) => v.rule === ruleName)).toBe(true);
  });

  it("flags direct INSERT INTO tenant_invites in scripts/", () => {
    const content =
      'await client.query("' + SQL_INSERT_INVITES + ' VALUES (...)");\n';
    const violations = checkContent(
      content,
      "scripts/some-operator-helper.ts",
      RULES,
    );
    expect(violations.some((v) => v.rule === ruleName)).toBe(true);
  });

  it("does NOT flag the canonical writer invites.ts (exempt)", () => {
    const insertContent =
      'await client.query("' + SQL_INSERT_INVITES + ' VALUES ($1)");\n';
    const updateContent =
      'await client.query("' + SQL_UPDATE_INVITES + ' SET used_at = NOW()");\n';
    expect(
      checkContent(insertContent, "packages/tenant/src/invites.ts", RULES).some(
        (v) => v.rule === ruleName,
      ),
    ).toBe(false);
    expect(
      checkContent(updateContent, "packages/tenant/src/invites.ts", RULES).some(
        (v) => v.rule === ruleName,
      ),
    ).toBe(false);
  });

  it("does NOT flag files under guard/ (rule self-authority)", () => {
    const content =
      'pattern: new RegExp("' + SQL_INSERT_INVITES + '"),\n';
    const violations = checkContent(
      content,
      "mcp-shared/src/guard/rules/canonical-writers-tenancy.ts",
      RULES,
    );
    expect(violations.some((v) => v.rule === ruleName)).toBe(false);
  });

  it("does NOT flag .sql migration files (pathScope excludes migrations/)", () => {
    const content =
      SQL_INSERT_INVITES + " (token, preset_slug) VALUES ($1, $2);\n";
    const violations = checkContent(
      content,
      "packages/db/migrations/310_tenant_invites.sql",
      RULES,
    );
    expect(violations.some((v) => v.rule === ruleName)).toBe(false);
  });

  it("does NOT flag test files under tests/ (pathScope excludes tests/)", () => {
    const content =
      'await client.query("' +
      SQL_INSERT_INVITES +
      ' (token, preset_slug) VALUES ($1, $2)");\n';
    const violations = checkContent(
      content,
      "packages/tenant/tests/test_invites.test.ts",
      RULES,
    );
    expect(violations.some((v) => v.rule === ruleName)).toBe(false);
  });

  it("does NOT flag the canonical provisioner's own modules", () => {
    // provision.ts IS the writer this rule points callers at. The
    // basename exemption stopped reaching its INSERTs when the module
    // became a directory, and the rule started firing on the thing it
    // exists to protect.
    const content = "await q(`INSERT INTO tenants (id) VALUES ($1)`);";
    for (const path of [
      "packages/tenant/src/provision/resources.ts",
      "src/provision/resources.ts",
    ]) {
      const violations = checkContent(content, path, RULES);
      expect(
        violations.some((v) => v.rule === "no-direct-tenants-mutation"),
      ).toBe(false);
    }
  });

  it("DOES flag a src/provision/ directory outside packages/tenant", () => {
    // The paired half: the exemption names the package, so a directory
    // of that name anywhere else stays covered.
    const content = "await q(`INSERT INTO tenants (id) VALUES ($1)`);";
    const violations = checkContent(
      content,
      "mcp-proxy/src/provision/resources.ts",
      RULES,
    );
    expect(
      violations.some((v) => v.rule === "no-direct-tenants-mutation"),
    ).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// no-direct-wiki-jobs-mutation
// ---------------------------------------------------------------------------
