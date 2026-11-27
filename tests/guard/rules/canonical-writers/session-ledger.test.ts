/**
 * ``no-direct-agent-session-ledger-mutation`` — the session ledger's
 * canonical-writer ban, over all six of its tables: the ledger (mig
 * 504), the event trail (mig 514), the token accounting (mig 527), the
 * observer pass watermark (mig 529), the session message queue (mig
 * 530) and the observer refusal watermark (mig 1054).
 *
 * Structured as the fleet-dispatch twin beside it: registration, one
 * case per banned statement shape per table, the exemption, the
 * load-bearing negative (a same-named directory OUTSIDE ``packages/db``
 * is still flagged), and the out-of-scope paths.
 */

import { describe, expect, it } from "vitest";
import { RULES } from "../../../../src/guard/rules/index.js";
import { checkContent } from "../../../../src/guard/runner.js";

describe("no-direct-agent-session-ledger" + "-mutation rule", () => {
  const ruleName = "no-direct-agent-session-ledger" + "-mutation";
  const rule = RULES.find((r) => r.name === ruleName);

  const SQL_INSERT_LEDGER = "INSERT" + " " + "INTO " + "agent_session_ledger";
  const SQL_UPDATE_LEDGER = "UPDATE" + " " + "agent_session_ledger";
  const SQL_DELETE_LEDGER = "DELETE" + " " + "FROM " + "agent_session_ledger";
  const SQL_INSERT_EVENTS = "INSERT" + " " + "INTO " + "agent_session_events";
  const SQL_INSERT_TOKENS = "INSERT" + " " + "INTO " + "agent_session_tokens";
  const SQL_UPDATE_TOKENS = "UPDATE" + " " + "agent_session_tokens";
  const SQL_DELETE_TOKENS = "DELETE" + " " + "FROM " + "agent_session_tokens";
  const SQL_INSERT_PASSES = "INSERT" + " " + "INTO " + "agent_session_observer_passes";
  const SQL_UPDATE_PASSES = "UPDATE" + " " + "agent_session_observer_passes";
  const SQL_DELETE_PASSES = "DELETE" + " " + "FROM " + "agent_session_observer_passes";
  const SQL_INSERT_REFUSALS = "INSERT" + " " + "INTO " + "agent_session_observer_refusals";
  const SQL_UPDATE_REFUSALS = "UPDATE" + " " + "agent_session_observer_refusals";
  const SQL_DELETE_REFUSALS = "DELETE" + " " + "FROM " + "agent_session_observer_refusals";
  const SQL_INSERT_MESSAGES = "INSERT" + " " + "INTO " + "agent_session_messages";
  const SQL_UPDATE_MESSAGES = "UPDATE" + " " + "agent_session_messages";
  const SQL_DELETE_MESSAGES = "DELETE" + " " + "FROM " + "agent_session_messages";

  it("is registered in RULES", () => {
    expect(rule?.name).toBe(ruleName);
  });

  it("names the canonical writer, every table and every writer in its message", () => {
    const message = rule?.message ?? "";
    expect(message).toContain("packages/db/src/session-ledger/");
    for (const table of [
      "agent_session_ledger",
      "agent_session_events",
      "agent_session_tokens",
      "agent_session_observer_passes",
      "agent_session_observer_refusals",
      "agent_session_messages",
    ]) {
      expect(message).toContain(table);
    }
    for (const writer of [
      "recordSessionObservations",
      "registerSelfSession",
      "recordSessionEvent",
      "recordReportedSessionEvent",
      "deriveSessionStates",
      "deriveSelfRegisteredStates",
      "recordSessionTokens",
      "readSessionTokens",
      "readSessionHarness",
      "recordObserverPass",
      "listObserverPasses",
      "recordObserverRefusal",
      "listObserverRefusals",
      "sendSessionMessage",
      "drainSessionInbox",
      "countQueuedMessages",
    ]) {
      expect(message).toContain(writer);
    }
  });

  it("flags direct INSERT / UPDATE / DELETE against the message queue (mig 530)", () => {
    for (const statement of [SQL_INSERT_MESSAGES, SQL_UPDATE_MESSAGES, SQL_DELETE_MESSAGES]) {
      for (const path of ["taskboard-mcp/src/tools/message-send.ts", "scripts/relay.ts"]) {
        const violations = checkContent(
          `await client.query("${statement} ...");\n`,
          path,
          RULES,
        );
        expect(violations.some((v) => v.rule === ruleName)).toBe(true);
      }
    }
    const exempt = checkContent(
      `await client.query("${SQL_UPDATE_MESSAGES} SET delivered_at = $1");\n`,
      "packages/db/src/session-ledger/messages.ts",
      RULES,
    );
    expect(exempt.some((v) => v.rule === ruleName)).toBe(false);
  });

  it("flags direct INSERT / UPDATE / DELETE against the ledger in arbitrary src files", () => {
    for (const statement of [SQL_INSERT_LEDGER, SQL_UPDATE_LEDGER, SQL_DELETE_LEDGER]) {
      const violations = checkContent(
        `await client.query("${statement} ...");\n`,
        "src/some-module.ts",
        RULES,
      );
      expect(violations.some((v) => v.rule === ruleName)).toBe(true);
    }
  });

  it("flags direct INSERT INTO agent_session_events in scripts/", () => {
    const violations = checkContent(
      `await client.query("${SQL_INSERT_EVENTS} (tenant_id) VALUES ($1)");\n`,
      "scripts/replay.ts",
      RULES,
    );
    expect(violations.some((v) => v.rule === ruleName)).toBe(true);
  });

  it("flags direct INSERT / UPDATE / DELETE against the token accounting (mig 527)", () => {
    for (const statement of [SQL_INSERT_TOKENS, SQL_UPDATE_TOKENS, SQL_DELETE_TOKENS]) {
      const violations = checkContent(
        `await client.query("${statement} ...");\n`,
        "pcsession-mcp/src/ledger/observer.ts",
        RULES,
      );
      expect(violations.some((v) => v.rule === ruleName)).toBe(true);
    }
  });

  it("flags direct INSERT / UPDATE / DELETE against the observer pass watermark (mig 529)", () => {
    for (const statement of [SQL_INSERT_PASSES, SQL_UPDATE_PASSES, SQL_DELETE_PASSES]) {
      for (const path of ["taskboard-mcp/src/tools/session-observe.ts", "fleet-mcp/src/cli.ts"]) {
        const violations = checkContent(
          `await client.query("${statement} ...");\n`,
          path,
          RULES,
        );
        expect(violations.some((v) => v.rule === ruleName)).toBe(true);
      }
    }
  });

  it("flags direct INSERT / UPDATE / DELETE against the observer refusal watermark (mig 1054)", () => {
    for (const statement of [SQL_INSERT_REFUSALS, SQL_UPDATE_REFUSALS, SQL_DELETE_REFUSALS]) {
      for (const path of ["taskboard-mcp/src/tools/session-observe.ts", "fleet-mcp/src/cli.ts"]) {
        const violations = checkContent(
          `await client.query("${statement} ...");\n`,
          path,
          RULES,
        );
        expect(violations.some((v) => v.rule === ruleName)).toBe(true);
      }
    }
    const exempt = checkContent(
      `await client.query("${SQL_INSERT_REFUSALS} (tenant_id) VALUES ($1)");\n`,
      "packages/db/src/session-ledger/refusals.ts",
      RULES,
    );
    expect(exempt.some((v) => v.rule === ruleName)).toBe(false);
  });

  it("does NOT flag a write to a table outside the six, nor one whose name only begins like theirs", () => {
    // Each statement keyword is anchored to the table names: without its
    // table half, INSERT, UPDATE or DELETE against any table would match.
    for (const statement of [
      "INSERT" + " " + "INTO " + "agent_tasks",
      "UPDATE" + " " + "agent_tasks",
      "DELETE" + " " + "FROM " + "agent_tasks",
      "INSERT" + " " + "INTO " + "agent_session_observer_refusals_archive",
      "UPDATE" + " " + "agent_session_observer_refusals_archive",
      "DELETE" + " " + "FROM " + "agent_session_observer_refusals_archive",
    ]) {
      const violations = checkContent(
        `await client.query("${statement} ...");\n`,
        "taskboard-mcp/src/tools/session-observe.ts",
        RULES,
      );
      expect(violations.some((v) => v.rule === ruleName)).toBe(false);
    }
  });

  it("does NOT flag the canonical writer's own modules (exempt)", () => {
    for (const path of [
      "packages/db/src/session-ledger/index.ts",
      "packages/db/src/session-ledger/tokens.ts",
      "packages/db/src/session-ledger/passes.ts",
      "src/session-ledger/derive.ts",
    ]) {
      const violations = checkContent(
        `await client.query("${SQL_UPDATE_TOKENS} SET read_to = $1");\n`,
        path,
        RULES,
      );
      expect(violations.some((v) => v.rule === ruleName)).toBe(false);
    }
  });

  it("DOES flag a session-ledger directory outside packages/db", () => {
    for (const path of [
      "pcsession-mcp/src/session-ledger/tokens.ts",
      "taskboard-mcp/src/session-ledger/index.ts",
    ]) {
      const violations = checkContent(
        `await client.query("${SQL_INSERT_TOKENS} VALUES ($1)");\n`,
        path,
        RULES,
      );
      expect(violations.some((v) => v.rule === ruleName)).toBe(true);
    }
  });

  it("does NOT flag test files or migrations (out of pathScope)", () => {
    for (const path of [
      "packages/db/tests/session-ledger/tokens.test.ts",
      "packages/db/migrations/527_agent_session_tokens.sql",
    ]) {
      const violations = checkContent(
        `${SQL_INSERT_TOKENS} (tenant_id, session_id) VALUES ($1, $2);\n`,
        path,
        RULES,
      );
      expect(violations.some((v) => v.rule === ruleName)).toBe(false);
    }
  });
});
