/**
 * watcher_configs (PM-89: the source-registry is the source of
 * truth) and skills.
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

describe("no-direct-watcher-configs" + "-mutation rule", () => {
  const ruleName = "no-direct-watcher-configs" + "-mutation";
  const watcherMutationRule = RULES.find((r) => r.name === ruleName);

  // SQL literal assembled via concatenation so this test file
  // itself does not trip the rule it is testing.
  const SQL_INSERT_WATCHER = "INSERT" + " " + "INTO " + "watcher_configs";
  const SQL_INSERT_BODY = "INSERT" + " " + "INTO " + "mtg_bodies";

  it("is registered in RULES", () => {
    expect(watcherMutationRule?.name).toBe(ruleName);
  });

  it("flags direct INSERT INTO watcher_configs in arbitrary src files", () => {
    const content =
      'await client.query("' + SQL_INSERT_WATCHER + ' (tenant_id, name, ...) VALUES (...)");\n';
    const violations = checkContent(content, "src/some-module.ts", RULES);
    expect(violations.some((v) => v.rule === ruleName)).toBe(true);
  });

  it("sends the author to the codegen's own package to emit the migration", () => {
    // The generate script left packages/civic-sources for
    // packages/document-categories-codegen (board task 19bc6d34), so the
    // message names where it now runs.
    const content =
      'await client.query("' + SQL_INSERT_WATCHER + ' (tenant_id, name, ...) VALUES (...)");\n';
    const flagged = checkContent(content, "src/some-module.ts", RULES).filter((v) => v.rule === ruleName);
    expect(flagged.map((v) => v.text)).toEqual([
      expect.stringContaining(
        "in packages/document-categories-codegen, npm run generate-document-categories -- --emit-onboarding",
      ),
    ]);
  });

  it("flags direct INSERT INTO mtg_bodies in arbitrary src files", () => {
    const content =
      'await client.query("' + SQL_INSERT_BODY + ' (tenant_id, jurisdiction, ...) VALUES (...)");\n';
    const violations = checkContent(content, "src/some-module.ts", RULES);
    expect(violations.some((v) => v.rule === ruleName)).toBe(true);
  });

  it("flags direct INSERT INTO watcher_configs in scripts/", () => {
    const content =
      'await client.query("' + SQL_INSERT_WATCHER + ' VALUES (...)");\n';
    const violations = checkContent(
      content,
      "scripts/operator-helper.ts",
      RULES,
    );
    expect(violations.some((v) => v.rule === ruleName)).toBe(true);
  });

  it("does NOT flag files under the canonical writer meeting-writes/ dir (exempt)", () => {
    const content =
      'await client.query("' + SQL_INSERT_BODY + ' (tenant_id) VALUES ($1)");\n';
    const violations = checkContent(
      content,
      "packages/db/src/meeting-writes/insert-meeting.ts",
      RULES,
    );
    expect(violations.some((v) => v.rule === ruleName)).toBe(false);
  });

  it("does NOT flag the canonical writer watcher-writes.ts (exempt)", () => {
    const content =
      'await client.query("' + SQL_INSERT_WATCHER + ' VALUES ($1, $2)");\n';
    const violations = checkContent(
      content,
      "packages/db/src/watcher-writes.ts",
      RULES,
    );
    expect(violations.some((v) => v.rule === ruleName)).toBe(false);
  });

  it("does NOT flag the watcher's split hooks/ writer (the watcher_create path)", () => {
    const content =
      'await client.query(`' + SQL_INSERT_WATCHER + ' (${cols}) VALUES (${vals})`);\n';
    for (const path of [
      "watcher/src/hooks/client.ts",
      "src/hooks/client.ts",
    ]) {
      const violations = checkContent(content, path, RULES);
      expect(violations.some((v) => v.rule === ruleName)).toBe(false);
    }
  });

  it("DOES flag another package's hooks.ts", () => {
    // The load-bearing half. This exemption used to be the bare
    // basename ``hooks.ts``, which matched all 28 files of that name
    // across the workspace — every one of them silently licensed to
    // author watcher_configs ghosts. None did, so nothing ever
    // failed and nothing ever surfaced it. Same defect that retired
    // NO_FAKE_DB_EXEMPT_BASENAMES.
    const content =
      'await client.query(`' + SQL_INSERT_WATCHER + ' (${cols}) VALUES (${vals})`);\n';
    for (const path of [
      "slack/src/hooks.ts",
      "google-drive/src/hooks.ts",
      "mcp-proxy/src/hooks.ts",
    ]) {
      const violations = checkContent(content, path, RULES);
      expect(violations.some((v) => v.rule === ruleName)).toBe(true);
    }
  });

  it("does NOT flag the codegen's split modules (the codegen emits the SQL)", () => {
    const content =
      'const sql = `' + SQL_INSERT_WATCHER + ' (tenant_id, ...) VALUES (...)`;\n';
    for (const path of [
      "packages/document-categories-codegen/src/sql-fragments.ts",
      "packages/document-categories-codegen/src/onboarding-migration.ts",
    ]) {
      const violations = checkContent(content, path, RULES);
      expect(violations.some((v) => v.rule === ruleName)).toBe(false);
    }
  });

  it("DOES flag a document-categories-codegen directory outside the codegen's package", () => {
    // Paired with the exemption above: it means "the generator",
    // not "any directory that took its name", and no longer either
    // directory the generator left (board task 19bc6d34), nor a
    // package-relative src/ that every package has.
    const content =
      'const sql = `' + SQL_INSERT_WATCHER + ' (tenant_id, ...) VALUES (...)`;\n';
    for (const path of [
      "watcher/src/document-categories-codegen/emit.ts",
      "mcp-shared/src/document-categories-codegen/sql-fragments.ts",
      "packages/civic-sources/src/document-categories-codegen/sql-fragments.ts",
      "src/document-categories-codegen/onboarding-migration.ts",
      "packages/document-categories-codegen-twin/src/sql-fragments.ts",
    ]) {
      const violations = checkContent(content, path, RULES);
      expect(violations.some((v) => v.rule === ruleName), path).toBe(true);
    }
  });

  it("does NOT flag files under guard/ (rule self-authority)", () => {
    const content =
      'pattern: new RegExp("' + SQL_INSERT_WATCHER + '"),\n';
    const violations = checkContent(
      content,
      "mcp-shared/src/guard/rules/canonical-writers-registry.ts",
      RULES,
    );
    expect(violations.some((v) => v.rule === ruleName)).toBe(false);
  });

  it("does NOT flag test files under tests/guard/ (rule's own test surface)", () => {
    const content =
      'const SQL = "' + SQL_INSERT_WATCHER + ' VALUES (...)";\n';
    const violations = checkContent(
      content,
      "mcp-shared/tests/guard/rules/canonical-writers/registry-and-skills.test.ts",
      RULES,
    );
    expect(violations.some((v) => v.rule === ruleName)).toBe(false);
  });

  it("does NOT flag .sql migration files (pathScope excludes migrations/)", () => {
    const content =
      SQL_INSERT_WATCHER + ' (tenant_id, name, ...) VALUES ($1, $2);\n';
    const violations = checkContent(
      content,
      "packages/db/migrations/200_some_mig.sql",
      RULES,
    );
    expect(violations.some((v) => v.rule === ruleName)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// no-direct-skills-mutation
// ---------------------------------------------------------------------------

describe("no-direct-skills" + "-mutation rule", () => {
  const ruleName = "no-direct-skills" + "-mutation";
  const skillsMutationRule = RULES.find((r) => r.name === ruleName);

  const SQL_INSERT_SKILLS = "INSERT" + " " + "INTO " + "skills";
  const SQL_DELETE_SKILLS = "DELETE" + " " + "FROM " + "skills";

  it("is registered in RULES", () => {
    expect(skillsMutationRule?.name).toBe(ruleName);
  });

  it("flags direct INSERT INTO skills in arbitrary src files", () => {
    const content =
      'await client.query("' +
      SQL_INSERT_SKILLS +
      ' (name, template) VALUES ($1, $2)");\n';
    const violations = checkContent(content, "src/some-publisher.ts", RULES);
    expect(violations.some((v) => v.rule === ruleName)).toBe(true);
  });

  it("flags direct DELETE FROM skills in arbitrary src files", () => {
    // Retirement is as much a canonical-writer concern as
    // publication: a stray DELETE withdraws a skill from every
    // remote session with no registry change to explain it.
    const content =
      'await client.query("' + SQL_DELETE_SKILLS + ' WHERE name = $1");\n';
    const violations = checkContent(content, "src/some-cleaner.ts", RULES);
    expect(violations.some((v) => v.rule === ruleName)).toBe(true);
  });

  it("flags a direct INSERT in scripts/", () => {
    // The motivating defect lived in scripts/: an operational
    // publisher outside every enforcement layer.
    const content =
      'await client.query("' + SQL_INSERT_SKILLS + ' VALUES (...)");\n';
    const violations = checkContent(
      content,
      "scripts/publish-something.ts",
      RULES,
    );
    expect(violations.some((v) => v.rule === ruleName)).toBe(true);
  });

  it("does NOT flag the canonical writer skill-sync.ts (exempt)", () => {
    const content =
      'await tx("' + SQL_INSERT_SKILLS + ' (tenant_id) VALUES ($1)");\n';
    const violations = checkContent(
      content,
      "packages/tenant/src/skill-sync.ts",
      RULES,
    );
    expect(violations.some((v) => v.rule === ruleName)).toBe(false);
  });

  it("does NOT flag skill-hooks.ts, the authored-row path (exempt)", () => {
    const content =
      'await tenantQuery(id, "' + SQL_INSERT_SKILLS + " ... 'authored' ...\");\n";
    const violations = checkContent(
      content,
      "mcp-proxy/src/skill-hooks.ts",
      RULES,
    );
    expect(violations.some((v) => v.rule === ruleName)).toBe(false);
  });

  it("does NOT flag migration SQL, which is out of pathScope", () => {
    const content = SQL_INSERT_SKILLS + " (tenant_id) VALUES ($1);\n";
    const violations = checkContent(
      content,
      "packages/db/migrations/440_skills_source_provenance.sql",
      RULES,
    );
    expect(violations.some((v) => v.rule === ruleName)).toBe(false);
  });

  it("does NOT flag a SELECT against skills", () => {
    // Reading is unrestricted; only the write paths are chokepointed.
    const content = 'await query("SELECT name FROM skills WHERE id = $1");\n';
    const violations = checkContent(content, "src/some-reader.ts", RULES);
    expect(violations.some((v) => v.rule === ruleName)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// no-direct-tenants-mutation
// ---------------------------------------------------------------------------
