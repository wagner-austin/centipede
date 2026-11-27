/**
 * The corvis-admin reference ban, hand-rolled mtg SQL, and the
 * tenant-GUC predicate every tenant-scoped query must carry.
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

describe("no-corvis-admin-reference rule", () => {
  const CORVIS_ADMIN = "corvis" + "_admin";

  it("flags corvis_admin in a src file", () => {
    const content = `const role = "${CORVIS_ADMIN}";\n`;
    const violations = checkContent(content, "src/security.ts", RULES);
    expect(violations.some((v) => v.rule === "no-corvis-admin-reference")).toBe(true);
  });

  it("does NOT flag tests/ (scope is src/)", () => {
    const content = `const role = "${CORVIS_ADMIN}";\n`;
    const violations = checkContent(content, "tests/security.test.ts", RULES);
    expect(violations.some((v) => v.rule === "no-corvis-admin-reference")).toBe(false);
  });

  // no-corvis-admin-reference intentionally has no self-exemption for
  // the guard subsystem: the rule's own source files never reference
  // the banned ``corvis_admin`` literal (the rule NAME differs from the
  // banned pattern), so no docstring / pattern-source drift can force
  // a false positive. If a future edit introduces the literal into a
  // guard-module docstring, add ``pathExempt: GUARD_MODULE_PATH_EXEMPT``
  // to the rule alongside the docstring change.
});

// ---------------------------------------------------------------------------
// handrolled-mtg-sql
// ---------------------------------------------------------------------------

describe("handrolled-" + "mtg-sql rule", () => {
  const ruleName = "handrolled-" + "mtg-sql";
  const handrolledRule = RULES.find((r) => r.name === ruleName);

  it("is registered in RULES", () => {
    expect(handrolledRule?.name).toBe(ruleName);
  });

  it("flags INSERT INTO mtg_meetings in arbitrary src file", () => {
    const content =
      'const sql = "INSERT INTO mtg_meetings (body_id, date) VALUES ($1, $2)";\n';
    const violations = checkContent(content, "src/some-other-writer.ts", RULES);
    expect(violations.some((v) => v.rule === ruleName)).toBe(true);
  });

  it("flags INSERT INTO mtg_agenda_items", () => {
    const content =
      'await client.query("INSERT INTO mtg_agenda_items (meeting_id) VALUES ($1)", [m]);\n';
    const violations = checkContent(content, "src/parallel-writer.ts", RULES);
    expect(violations.some((v) => v.rule === ruleName)).toBe(true);
  });

  it("flags INSERT INTO mtg_attachments", () => {
    const content =
      '"INSERT INTO mtg_attachments (agenda_item_id, url) VALUES ($1, $2)"\n';
    const violations = checkContent(content, "src/attachment-writer.ts", RULES);
    expect(violations.some((v) => v.rule === ruleName)).toBe(true);
  });

  it("flags UPDATE mtg_meetings", () => {
    const content =
      'await client.query("UPDATE mtg_meetings SET date = $1 WHERE id = $2");\n';
    const violations = checkContent(content, "src/rogue-updater.ts", RULES);
    expect(violations.some((v) => v.rule === ruleName)).toBe(true);
  });

  it("flags lowercase insert into mtg_votes (case-insensitive match)", () => {
    const content =
      '"insert into mtg_votes (agenda_item_id) values ($1)"\n';
    const violations = checkContent(content, "src/vote-writer.ts", RULES);
    expect(violations.some((v) => v.rule === ruleName)).toBe(true);
  });

  it("does NOT flag the canonical writer under packages/db/src/meeting-writes/", () => {
    const content =
      '"INSERT INTO mtg_meetings (body_id, date) VALUES ($1, $2)"\n';
    const violations = checkContent(
      content,
      "packages/db/src/meeting-writes/insert-meeting.ts",
      RULES,
    );
    expect(violations.some((v) => v.rule === ruleName)).toBe(false);
  });

  it("does NOT flag the db test-fixture library under packages/db/src/testing/", () => {
    // The seedTestMtg* helpers wrap the canonical writer and then set
    // the lifecycle columns the writer leaves to the watcher. This was
    // covered by a basename match on ``testing.ts`` until that file
    // became a directory in the 2026-08 split.
    const content =
      '"INSERT INTO mtg_meetings (body_id, date) VALUES ($1, $2)"\n';
    const violations = checkContent(
      content,
      "packages/db/src/testing/mtg-seeders.ts",
      RULES,
    );
    expect(violations.some((v) => v.rule === ruleName)).toBe(false);
  });

  it("does NOT flag the db test-fixture library when the guard runs from packages/db cwd", () => {
    // mcp-guard passes package-relative paths when invoked inside a
    // package, so the exemption has to recognise both shapes.
    const content =
      '"INSERT INTO mtg_meetings (body_id, date) VALUES ($1, $2)"\n';
    const violations = checkContent(
      content,
      "src/testing/mtg-seeders.ts",
      RULES,
    );
    expect(violations.some((v) => v.rule === ruleName)).toBe(false);
  });

  it("DOES flag another package's src/testing/ — the db exemption is a scope, not a hole", () => {
    // The negative that makes the exemption defensible. A bare
    // ``src/testing/`` match would hand BYPASSRLS-adjacent permission
    // to any package that later grows a directory by that name; none
    // exists today, which is exactly how one appears later unnoticed.
    const content =
      '"INSERT INTO mtg_meetings (body_id, date) VALUES ($1, $2)"\n';
    const violations = checkContent(
      content,
      "watcher/src/testing/helpers.ts",
      RULES,
    );
    expect(violations.some((v) => v.rule === ruleName)).toBe(true);
  });

  it("flags raw INSERT INTO mtg_attachments in the canonical caller (ingest-meeting.ts is NOT auto-exempted)", () => {
    const content =
      '"INSERT INTO mtg_attachments (agenda_item_id, url) VALUES ($1, $2)"\n';
    const violations = checkContent(
      content,
      "watcher/src/actions/ingest-meeting.ts",
      RULES,
    );
    expect(violations.some((v) => v.rule === ruleName)).toBe(true);
  });

  it("does NOT flag migration-runner tests (mig fixture setup is legitimate)", () => {
    const content =
      '"INSERT INTO mtg_meetings (body_id, date) VALUES ($1, $2)"\n';
    for (const path of [
      "packages/db/tests/test_migrate_052_mtg_bodies_platform.test.ts",
      // The same test after it grew past one file. It stops matching
      // the filename pattern, so the exemption knows the directory
      // shape too.
      "packages/db/tests/migrate-272-reconcile-duplicates/_harness.ts",
      "tests/migrate-272-reconcile-duplicates/repoint-and-idempotency.test.ts",
    ]) {
      const violations = checkContent(content, path, RULES);
      expect(violations.some((v) => v.rule === ruleName)).toBe(false);
    }
  });

  it("DOES flag a migrate-NNN directory outside packages/db/tests", () => {
    // Paired with the exemption above. "Any directory called
    // migrate-NNN" would grant itself to files nobody reviewed, so the
    // workspace-relative form is package-qualified.
    const content =
      '"INSERT INTO mtg_meetings (body_id, date) VALUES ($1, $2)"\n';
    for (const path of [
      "watcher/tests/migrate-272-something/seed.ts",
      "packages/tenant/tests/migrate-100-x/fixture.ts",
    ]) {
      const violations = checkContent(content, path, RULES);
      expect(violations.some((v) => v.rule === ruleName)).toBe(true);
    }
  });

  it("does NOT flag the canonical test-seed surface at packages/db/src/testing.ts", () => {
    const content =
      'await client.query(`UPDATE mtg_meetings SET agenda_status = $2 WHERE id = $1`, [id, "parsed"]);\n';
    const violations = checkContent(
      content,
      "packages/db/src/testing.ts",
      RULES,
    );
    expect(violations.some((v) => v.rule === ruleName)).toBe(false);
  });

  it("flags raw INSERT in the canonical writer's test file", () => {
    const content =
      '"INSERT INTO mtg_meetings (body_id, date) VALUES ($1, $2)"\n';
    const violations = checkContent(
      content,
      "packages/db/tests/meeting-writes.test.ts",
      RULES,
    );
    expect(violations.some((v) => v.rule === ruleName)).toBe(true);
  });

  it("does NOT flag the rule's own defining file under guard/ (self-exempt)", () => {
    const content =
      '"INSERT INTO mtg_meetings (body_id) VALUES ($1)"\n';
    const violations = checkContent(content, "src/guard/rules/database.ts", RULES);
    expect(violations.some((v) => v.rule === ruleName)).toBe(false);
  });

  it("does NOT flag SELECT FROM mtg_meetings (reads are allowed)", () => {
    const content =
      'await client.query("SELECT * FROM mtg_meetings WHERE id = $1");\n';
    const violations = checkContent(content, "src/reader.ts", RULES);
    expect(violations.some((v) => v.rule === ruleName)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// no-tenant-guc-predicate-in-sql
// ---------------------------------------------------------------------------

describe("no-tenant-guc-predicate-in-sql rule", () => {
  const ruleName = "no-tenant-guc" + "-predicate-in-sql";

  it("flags the NULLIF-wrapped GUC predicate that caused the PM-93 regression", () => {
    const content =
      "  const result = await client.query(\n" +
      "    `SELECT * FROM document_pages dp\n" +
      "     JOIN documents d ON d.id = dp.document_id\n" +
      "     WHERE dp.content_tsv @@ to_tsquery('english', $1)\n" +
      "       AND d.ten" + "ant_id = NULLIF(current_setting('app.ten" + "ant_id', true), '')::uuid`,\n" +
      "  );\n";
    const violations = checkContent(content, "src/document-reads.ts", RULES);
    expect(violations.some((v) => v.rule === ruleName)).toBe(true);
  });

  it("flags the bare (non-NULLIF) GUC predicate form", () => {
    const content =
      '  await c.query("SELECT 1 FROM documents WHERE ten' + "ant_id = current_setting('app.ten" + 'ant_id\', true)::uuid");\n';
    const violations = checkContent(content, "src/reader.ts", RULES);
    expect(violations.some((v) => v.rule === ruleName)).toBe(true);
  });

  it("flags the predicate in scripts/ too", () => {
    const content =
      "  const rows = await pool.query(\n" +
      "    `SELECT id FROM documents WHERE ten" + "ant_id = NULLIF(current_setting('app.ten" + "ant_id', true), '')::uuid`,\n" +
      "  );\n";
    const violations = checkContent(content, "scripts/backfill.ts", RULES);
    expect(violations.some((v) => v.rule === ruleName)).toBe(true);
  });

  it("does NOT flag docstring lines that quote the policy SQL (leading *)", () => {
    const content =
      " * The write policy's WITH CHECK clause is\n" +
      " * ``ten" + "ant_id = NULLIF(current_setting('app.ten" + "ant_id', true), '')::uuid``,\n" +
      " * which the canonical writer satisfies by construction.\n";
    const violations = checkContent(content, "src/audit.ts", RULES);
    expect(violations.some((v) => v.rule === ruleName)).toBe(false);
  });

  it("does NOT flag line comments that quote the policy SQL (leading //)", () => {
    const content =
      "  // RLS compares ten" + "ant_id = NULLIF(current_setting('app.ten" + "ant_id', true), '')::uuid\n";
    const violations = checkContent(content, "src/tenant-memberships.ts", RULES);
    expect(violations.some((v) => v.rule === ruleName)).toBe(false);
  });

  it("does NOT flag owner_/consumer_-prefixed visibility columns", () => {
    const content =
      "  const owned = await client.query(\n" +
      "    `SELECT * FROM tenant_visibility\n" +
      "      WHERE owner_ten" + "ant_id = current_setting('app.ten" + "ant_id', true)::uuid`,\n" +
      "  );\n" +
      "  const consumed = await client.query(\n" +
      "    `SELECT * FROM tenant_visibility\n" +
      "      WHERE consumer_ten" + "ant_id = current_setting('app.ten" + "ant_id', true)::uuid`,\n" +
      "  );\n";
    const violations = checkContent(content, "src/visibility.ts", RULES);
    expect(violations.some((v) => v.rule === ruleName)).toBe(false);
  });

  it("does NOT fire outside src/ and scripts/ (test fixtures may quote the shape)", () => {
    const content =
      "  const fixture = `WHERE ten" + "ant_id = NULLIF(current_setting('app.ten" + "ant_id', true), '')::uuid`;\n";
    const violations = checkContent(content, "tests/some.test.ts", RULES);
    expect(violations.some((v) => v.rule === ruleName)).toBe(false);
  });
});
