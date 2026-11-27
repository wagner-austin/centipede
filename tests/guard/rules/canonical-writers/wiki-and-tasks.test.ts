/**
 * wiki jobs, the wiki-job worker, is_primary assignment, and the
 * agent task board.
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

describe("no-direct-wiki-jobs" + "-mutation rule", () => {
  const ruleName = "no-direct-wiki-jobs" + "-mutation";
  const wikiJobsMutationRule = RULES.find((r) => r.name === ruleName);

  const SQL_INSERT_WIKI_JOBS = "INSERT" + " " + "INTO " + "wiki_jobs";
  const SQL_UPDATE_WIKI_JOBS = "UPDATE" + " " + "wiki_jobs";
  const SQL_DELETE_WIKI_JOBS = "DELETE" + " " + "FROM " + "wiki_jobs";

  it("is registered in RULES", () => {
    expect(wikiJobsMutationRule?.name).toBe(ruleName);
  });

  it("flags direct INSERT INTO wiki_jobs in arbitrary src files", () => {
    const content =
      'await client.query("' +
      SQL_INSERT_WIKI_JOBS +
      ' (tenant_id, wiki_slug, job_type) VALUES ($1, $2, $3)");\n';
    const violations = checkContent(content, "src/some-module.ts", RULES);
    expect(violations.some((v) => v.rule === ruleName)).toBe(true);
  });

  it("flags direct UPDATE wiki_jobs in arbitrary src files", () => {
    const content =
      'await client.query("' +
      SQL_UPDATE_WIKI_JOBS +
      " SET status = 'completed' WHERE id = $1\");\n";
    const violations = checkContent(content, "src/worker.ts", RULES);
    expect(violations.some((v) => v.rule === ruleName)).toBe(true);
  });

  it("flags direct DELETE FROM wiki_jobs in arbitrary src files", () => {
    const content =
      'await client.query("' +
      SQL_DELETE_WIKI_JOBS +
      ' WHERE id = $1");\n';
    const violations = checkContent(content, "src/cleanup.ts", RULES);
    expect(violations.some((v) => v.rule === ruleName)).toBe(true);
  });

  it("flags direct INSERT INTO wiki_jobs in scripts/", () => {
    const content =
      'await client.query("' + SQL_INSERT_WIKI_JOBS + ' VALUES (...)");\n';
    const violations = checkContent(
      content,
      "scripts/some-operator-helper.ts",
      RULES,
    );
    expect(violations.some((v) => v.rule === ruleName)).toBe(true);
  });

  it("does NOT flag the canonical writer wiki-jobs.ts (exempt)", () => {
    const content =
      'await client.query("' + SQL_INSERT_WIKI_JOBS + ' VALUES ($1, $2, $3)");\n';
    const violations = checkContent(
      content,
      "packages/db/src/wiki-jobs.ts",
      RULES,
    );
    expect(violations.some((v) => v.rule === ruleName)).toBe(false);
  });

  it("does NOT flag the arch test (exempt)", () => {
    const content =
      'const SQL = "' + SQL_INSERT_WIKI_JOBS + ' VALUES (...)";\n';
    const violations = checkContent(
      content,
      "packages/db/tests/test_wiki_jobs_writer_exclusive.test.ts",
      RULES,
    );
    expect(violations.some((v) => v.rule === ruleName)).toBe(false);
  });

  it("does NOT flag files under guard/ (rule self-authority)", () => {
    const content = 'pattern: new RegExp("' + SQL_INSERT_WIKI_JOBS + '"),\n';
    const violations = checkContent(
      content,
      "mcp-shared/src/guard/rules/canonical-writers-state-machines.ts",
      RULES,
    );
    expect(violations.some((v) => v.rule === ruleName)).toBe(false);
  });

  it("does NOT flag .sql migration files (pathScope excludes migrations/)", () => {
    const content = SQL_INSERT_WIKI_JOBS + " (tenant_id, wiki_slug) VALUES ($1, $2);\n";
    const violations = checkContent(
      content,
      "packages/db/migrations/348_wiki_jobs.sql",
      RULES,
    );
    expect(violations.some((v) => v.rule === ruleName)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// no-direct-is-primary-assignment
// ---------------------------------------------------------------------------

describe("no-direct-is-primary-assignment rule", () => {
  const ruleName = "no-direct-is" + "-primary-assignment";

  it("flags a SQL ``SET is_primary = true`` UPDATE in a TS query string", () => {
    const content =
      'await client.query("UPDATE mtg_meetings SET is' + '_primary = true WHERE id = $1");\n';
    const violations = checkContent(content, "src/some-writer.ts", RULES);
    expect(violations.some((v) => v.rule === ruleName)).toBe(true);
  });

  it("flags a SQL ``SET is_primary = false`` UPDATE", () => {
    const content =
      'await client.query("UPDATE mtg_meetings SET is' + '_primary = false");\n';
    const violations = checkContent(content, "src/some-writer.ts", RULES);
    expect(violations.some((v) => v.rule === ruleName)).toBe(true);
  });

  it("flags ``SET is_primary = (expr)`` even when the RHS is an expression, not a literal", () => {
    const content =
      'await client.query("UPDATE mtg_meetings SET is' + '_primary = (r.rn = 1) FROM ranked r");\n';
    const violations = checkContent(content, "src/some-writer.ts", RULES);
    expect(violations.some((v) => v.rule === ruleName)).toBe(true);
  });

  it("flags assignments in tests/ that bypass the canonical writer (raw SQL UPDATE)", () => {
    const content =
      'await c.query("UPDATE mtg_meetings SET is' + '_primary = true WHERE id = $1");\n';
    const violations = checkContent(
      content,
      "tests/some-rogue-test.test.ts",
      RULES,
    );
    expect(violations.some((v) => v.rule === ruleName)).toBe(true);
  });

  it("does NOT flag a WHERE / AND equality comparison (read-side, not assignment)", () => {
    const content =
      'const r = await c.query("SELECT * FROM mtg_meetings WHERE body_id = $1 AND is' + '_primary = true");\n';
    const violations = checkContent(content, "src/reader.ts", RULES);
    expect(violations.some((v) => v.rule === ruleName)).toBe(false);
  });

  it("does NOT flag object-literal fixtures (``{ is_primary: true }`` uses colon, not equals)", () => {
    const content =
      "const fixture = { is" + "_primary: true, body_id: 1 };\n";
    const violations = checkContent(content, "tests/some.test.ts", RULES);
    expect(violations.some((v) => v.rule === ruleName)).toBe(false);
  });

  it("does NOT flag comments or test names that mention is_primary=true", () => {
    const content =
      "// Mentions is" + "_primary=true in a comment\n" +
      'it("decodes is' + '_primary=true rows", () => { });\n';
    const violations = checkContent(content, "tests/some.test.ts", RULES);
    expect(violations.some((v) => v.rule === ruleName)).toBe(false);
  });

  it("does NOT flag files under the canonical writer meeting-writes/ dir (the column's owner)", () => {
    const content =
      "await client.query(\n" +
      '  "UPDATE mtg_meetings SET is' + '_primary = false WHERE body_id = $1");\n';
    const violations = checkContent(
      content,
      "src/meeting-writes/insert-meeting.ts",
      RULES,
    );
    expect(violations.some((v) => v.rule === ruleName)).toBe(false);
  });

  it("does NOT flag the canonical test-seed surface src/testing.ts", () => {
    const content =
      'await client.query("UPDATE mtg_meetings SET is' + '_primary = false WHERE body_id = $1 AND date = $2");\n';
    const violations = checkContent(
      content,
      "src/testing.ts",
      RULES,
    );
    expect(violations.some((v) => v.rule === ruleName)).toBe(false);
  });

  it("does NOT flag the mig 209 + mig 211 test files", () => {
    const offendingShape =
      'await c.query("UPDATE mtg_meetings SET is' + '_primary = true");\n';
    expect(
      checkContent(
        offendingShape,
        "tests/test_migrate_209_mtg_meetings_is_primary.test.ts",
        RULES,
      ).some((v) => v.rule === ruleName),
    ).toBe(false);
    expect(
      checkContent(
        offendingShape,
        "tests/test_migrate_211_backfill_meeting_primary_and_reconcile_vault_links.test.ts",
        RULES,
      ).some((v) => v.rule === ruleName),
    ).toBe(false);
  });

  it("does NOT flag the mig 211 .sql file itself", () => {
    const content =
      "UPDATE mtg_meetings SET is" + "_primary = true FROM ranked r;\n";
    const violations = checkContent(
      content,
      "migrations/211_backfill_meeting_primary_and_reconcile_vault_links.sql",
      RULES,
    );
    expect(violations.some((v) => v.rule === ruleName)).toBe(false);
  });

  it("does NOT flag files under guard/ (rule self-authority)", () => {
    const content =
      "// example: UPDATE mtg_meetings SET is" + "_primary = true\n";
    const violations = checkContent(
      content,
      "src/guard/rules/canonical-writers-registry.ts",
      RULES,
    );
    expect(violations.some((v) => v.rule === ruleName)).toBe(false);
  });

  it("does NOT flag files outside src/ or tests/ (e.g., scripts)", () => {
    const content =
      'await q("UPDATE mtg_meetings SET is' + '_primary = true");\n';
    const violations = checkContent(content, "scripts/some-script.ts", RULES);
    expect(violations.some((v) => v.rule === ruleName)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// no-direct-wiki-job-worker
// ---------------------------------------------------------------------------

describe("no-direct-wiki-job" + "-worker rule", () => {
  const ruleName = "no-direct-wiki-job" + "-worker";
  const wikiJobWorkerRule = RULES.find((r) => r.name === ruleName);

  // Identifier literals assembled via concatenation so this test
  // file itself does not trip the rule it is testing.
  const CALL_START = "start" + "WikiJob";
  const CALL_COMPLETE = "complete" + "WikiJob";
  const CALL_FAIL = "fail" + "WikiJob";

  it("is registered in RULES", () => {
    expect(wikiJobWorkerRule?.name).toBe(ruleName);
  });

  it("flags a direct startWikiJob(...) call in arbitrary src files", () => {
    const content = "await " + CALL_START + "(client, jobId);\n";
    const violations = checkContent(
      content,
      "wiki-check-mcp/src/audit-worker.ts",
      RULES,
    );
    expect(violations.some((v) => v.rule === ruleName)).toBe(true);
  });

  it("flags a direct completeWikiJob(...) call in arbitrary src files", () => {
    const content = "await " + CALL_COMPLETE + "(client, jobId, outcome);\n";
    const violations = checkContent(
      content,
      "wiki-search/src/reindex-worker.ts",
      RULES,
    );
    expect(violations.some((v) => v.rule === ruleName)).toBe(true);
  });

  it("flags a direct failWikiJob(...) call in arbitrary src files", () => {
    const content = "await " + CALL_FAIL + '(client, jobId, "boom");\n';
    const violations = checkContent(
      content,
      "some-future-mcp/src/worker.ts",
      RULES,
    );
    expect(violations.some((v) => v.rule === ruleName)).toBe(true);
  });

  it("flags a direct startWikiJob(...) call in scripts/", () => {
    const content = "await " + CALL_START + "(client, jobId);\n";
    const violations = checkContent(
      content,
      "scripts/some-operator-helper.ts",
      RULES,
    );
    expect(violations.some((v) => v.rule === ruleName)).toBe(true);
  });

  it("does NOT flag the canonical harness harness.ts (exempt)", () => {
    const content =
      "await " +
      CALL_START +
      "(client, job.id);\n" +
      "await " +
      CALL_COMPLETE +
      "(client, job.id, outcome);\n" +
      "await " +
      CALL_FAIL +
      "(client, job.id, msg);\n";
    const violations = checkContent(
      content,
      "packages/wiki-jobs/src/harness.ts",
      RULES,
    );
    expect(violations.some((v) => v.rule === ruleName)).toBe(false);
  });

  it("does NOT flag the canonical writer wiki-jobs.ts (exempt — the definition site)", () => {
    const content =
      "export async function " +
      CALL_START +
      "(client: DbClient, jobId: string): Promise<void> {}\n";
    const violations = checkContent(
      content,
      "packages/db/src/wiki-jobs.ts",
      RULES,
    );
    expect(violations.some((v) => v.rule === ruleName)).toBe(false);
  });

  it("does NOT flag files under guard/ (rule self-authority)", () => {
    const content =
      'pattern: new RegExp("' + CALL_START + '\\\\s*\\\\("),\n';
    const violations = checkContent(
      content,
      "mcp-shared/src/guard/rules/canonical-writers-state-machines.ts",
      RULES,
    );
    expect(violations.some((v) => v.rule === ruleName)).toBe(false);
  });

  it("does NOT flag tests/ (readers legitimately seed terminal-state rows)", () => {
    const content = "await " + CALL_START + "(client, jobId);\n";
    const violations = checkContent(
      content,
      "wiki-check-mcp/tests/tools/audit-status.test.ts",
      RULES,
    );
    expect(violations.some((v) => v.rule === ruleName)).toBe(false);
  });

  it("does NOT flag docstring backtick :func: references (no ( after identifier)", () => {
    const content = " * :func:`" + CALL_START + "` transitions queued→running.\n";
    const violations = checkContent(
      content,
      "some-package/src/some-module.ts",
      RULES,
    );
    expect(violations.some((v) => v.rule === ruleName)).toBe(false);
  });

  it("does NOT flag throw-message template strings (identifier followed by `:`, not `(`)", () => {
    const content =
      'throw new Error(`' + CALL_START + ": expected 1 row updated`);\n";
    const violations = checkContent(
      content,
      "some-package/src/some-module.ts",
      RULES,
    );
    expect(violations.some((v) => v.rule === ruleName)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// no-direct-agent-tasks-mutation
// ---------------------------------------------------------------------------

describe("no-direct-agent-tasks" + "-mutation rule", () => {
  const ruleName = "no-direct-agent-tasks" + "-mutation";
  const agentTasksMutationRule = RULES.find((r) => r.name === ruleName);

  const SQL_INSERT_TASKS = "INSERT" + " " + "INTO " + "agent_tasks";
  const SQL_UPDATE_TASKS = "UPDATE" + " " + "agent_tasks";
  const SQL_DELETE_UPDATES = "DELETE" + " " + "FROM " + "agent_task_updates";
  const SQL_INSERT_UPDATES = "INSERT" + " " + "INTO " + "agent_task_updates";

  it("is registered in RULES", () => {
    expect(agentTasksMutationRule?.name).toBe(ruleName);
  });

  it("flags direct INSERT INTO agent_tasks in arbitrary src files", () => {
    const content =
      'await client.query("' +
      SQL_INSERT_TASKS +
      ' (tenant_id, title, created_by) VALUES ($1, $2, $3)");\n';
    const violations = checkContent(content, "src/some-module.ts", RULES);
    expect(violations.some((v) => v.rule === ruleName)).toBe(true);
  });

  it("flags direct UPDATE agent_tasks in arbitrary src files", () => {
    const content =
      'await client.query("' +
      SQL_UPDATE_TASKS +
      " SET status = 'done' WHERE id = $1\");\n";
    const violations = checkContent(content, "src/worker.ts", RULES);
    expect(violations.some((v) => v.rule === ruleName)).toBe(true);
  });

  it("flags direct INSERT INTO agent_task_updates in arbitrary src files", () => {
    const content =
      'await client.query("' +
      SQL_INSERT_UPDATES +
      ' (tenant_id, author, body) VALUES ($1, $2, $3)");\n';
    const violations = checkContent(content, "src/relay.ts", RULES);
    expect(violations.some((v) => v.rule === ruleName)).toBe(true);
  });

  it("flags direct DELETE FROM agent_task_updates in scripts/", () => {
    const content =
      'await client.query("' + SQL_DELETE_UPDATES + ' WHERE id = $1");\n';
    const violations = checkContent(
      content,
      "scripts/trail-scrubber.ts",
      RULES,
    );
    expect(violations.some((v) => v.rule === ruleName)).toBe(true);
  });

  it("does NOT flag the canonical writer's split modules (exempt)", () => {
    const content =
      'await client.query("' + SQL_INSERT_TASKS + ' VALUES ($1, $2, $3)");\n';
    for (const path of [
      "packages/db/src/agent-tasks/submit.ts",
      "packages/db/src/agent-tasks/claim.ts",
      "src/agent-tasks/status.ts",
    ]) {
      const violations = checkContent(content, path, RULES);
      expect(violations.some((v) => v.rule === ruleName)).toBe(false);
    }
  });

  it("DOES flag an agent-tasks.ts outside packages/db", () => {
    // The load-bearing half. This exemption used to be the bare
    // basename ``agent-tasks.ts``, which licenses any file of that
    // name anywhere in the workspace to fork the claim/state-machine
    // invariants. Directory- and package-scoping is what makes the
    // exemption mean "the canonical writer" rather than "that name".
    const content =
      'await client.query("' + SQL_INSERT_TASKS + ' VALUES ($1, $2, $3)");\n';
    for (const path of [
      "taskboard-mcp/src/agent-tasks.ts",
      "packages/tenant/src/agent-tasks.ts",
    ]) {
      const violations = checkContent(content, path, RULES);
      expect(violations.some((v) => v.rule === ruleName)).toBe(true);
    }
  });

  it("flags every direct write to agent_goals outside its writer, and admits goals.ts", () => {
    // A room's goals (mig 547, board task 20cec4a7) carry their own
    // invariants: three active per room under an advisory lock, and a
    // close that needs a result and no open linked work.
    for (const sql of [
      "INSERT" + " " + "INTO " + "agent_goals (tenant_id, room, title) VALUES ($1, $2, $3)",
      "UPDATE" + " " + "agent_goals SET status = 'done' WHERE id = $1",
      "DELETE" + " " + "FROM " + "agent_goals WHERE id = $1",
    ]) {
      const content = `await client.query("${sql}");\n`;
      expect(checkContent(content, "src/goal-sweeper.ts", RULES).some((v) => v.rule === ruleName)).toBe(true);
      expect(
        checkContent(content, "packages/db/src/agent-tasks/goals.ts", RULES).some((v) => v.rule === ruleName),
      ).toBe(false);
    }
  });

  it("flags every direct write to agent_task_handbacks outside its writer, and admits handbacks.ts", () => {
    // A hand-back (mig 635, board task 7eee8628) is recorded once per
    // (session, task) from the ledger's verdict and the session's rows.
    for (const sql of [
      "INSERT" + " " + "INTO " + "agent_task_handbacks (tenant_id, session_id) VALUES ($1, $2)",
      "UPDATE" + " " + "agent_task_handbacks SET last_note = $2 WHERE id = $1",
      "DELETE" + " " + "FROM " + "agent_task_handbacks WHERE id = $1",
    ]) {
      const content = `await client.query("${sql}");\n`;
      expect(checkContent(content, "src/handback-sweeper.ts", RULES).some((v) => v.rule === ruleName)).toBe(true);
      expect(
        checkContent(content, "packages/db/src/agent-tasks/handbacks.ts", RULES).some((v) => v.rule === ruleName),
      ).toBe(false);
    }
  });

  it("admits the db test-fixture library, and no other package's testing directory", () => {
    // seedTestLeftoverTask writes the row a room that lost its supervisor
    // still holds, which no writer files any more (board task 2f5fb98b);
    // the tenancy and registry bans exempt this library alike.
    const content =
      'await client.query("' + SQL_INSERT_TASKS + ' VALUES ($1, $2, $3)");\n';
    for (const path of ["packages/db/src/testing/task-seeders.ts", "src/testing/task-seeders.ts"]) {
      expect(checkContent(content, path, RULES).some((v) => v.rule === ruleName)).toBe(false);
    }
    for (const path of ["taskboard-mcp/src/testing/task-seeders.ts", "packages/tenant/src/testing/seed.ts"]) {
      expect(checkContent(content, path, RULES).some((v) => v.rule === ruleName)).toBe(true);
    }
  });

  it("does NOT flag test files (out of pathScope)", () => {
    const content =
      'await client.query("' + SQL_UPDATE_TASKS + " SET lease_expires_at = now()\");\n";
    const violations = checkContent(
      content,
      "packages/db/tests/test_agent_tasks.test.ts",
      RULES,
    );
    expect(violations.some((v) => v.rule === ruleName)).toBe(false);
  });
});
