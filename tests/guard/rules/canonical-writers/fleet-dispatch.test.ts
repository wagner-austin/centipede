/**
 * ``no-direct-fleet-dispatch-mutation`` — the fleet dispatch queue's
 * canonical-writer ban.
 *
 * Structured as the agent-tasks twin beside it: registration, one case per
 * banned statement shape, the exemption, the load-bearing negative (a
 * same-named directory OUTSIDE ``packages/db`` is still flagged), and the
 * out-of-scope path.
 */

import { describe, expect, it } from "vitest";
import { RULES } from "../../../../src/guard/rules/index.js";
import { checkContent } from "../../../../src/guard/runner.js";

describe("no-direct-fleet-dispatch" + "-mutation rule", () => {
  const ruleName = "no-direct-fleet-dispatch" + "-mutation";
  const dispatchMutationRule = RULES.find((r) => r.name === ruleName);

  const SQL_INSERT_JOBS = "INSERT" + " " + "INTO " + "fleet_dispatch_jobs";
  const SQL_UPDATE_JOBS = "UPDATE" + " " + "fleet_dispatch_jobs";
  const SQL_DELETE_JOBS = "DELETE" + " " + "FROM " + "fleet_dispatch_jobs";
  const SQL_INSERT_EVENTS = "INSERT" + " " + "INTO " + "fleet_dispatch_events";
  const SQL_DELETE_EVENTS = "DELETE" + " " + "FROM " + "fleet_dispatch_events";
  const SQL_INSERT_TICKS = "INSERT" + " " + "INTO " + "fleet_runner_ticks";
  const SQL_UPDATE_TICKS = "UPDATE" + " " + "fleet_runner_ticks";
  const SQL_INSERT_PUBLISHER_TICKS = "INSERT" + " " + "INTO " + "hub_publisher_ticks";
  const SQL_UPDATE_PUBLISHER_TICKS = "UPDATE" + " " + "hub_publisher_ticks";
  const SQL_DELETE_PUBLISHER_TICKS = "DELETE" + " " + "FROM " + "hub_publisher_ticks";
  const SQL_INSERT_HUB_RUNS = "INSERT" + " " + "INTO " + "hub_runner_runs";
  const SQL_UPDATE_HUB_RUNS = "UPDATE" + " " + "hub_runner_runs";
  const SQL_DELETE_HUB_RUNS = "DELETE" + " " + "FROM " + "hub_runner_runs";

  it("is registered in RULES", () => {
    expect(dispatchMutationRule?.name).toBe(ruleName);
  });

  it("names the canonical writer and every verb in its message", () => {
    // A ban that does not say where to go instead gets routed around.
    const message = dispatchMutationRule?.message ?? "";
    expect(message).toContain("packages/db/src/fleet-dispatch/");
    for (const verb of [
      "submitDispatchJob",
      "claimNextDispatchJob",
      "startDispatchJob",
      "heartbeatDispatchJob",
      "closeDispatchJob",
      "cancelDispatchJob",
      "recordRunnerTick",
      "recordPublisherTick",
      "recordPublishTurn",
      "recordHubRuns",
      "holdDutyLease",
    ]) {
      expect(message).toContain(verb);
    }
  });

  it("flags a direct write to hub_runner_runs, and spares its writer (mig 791)", () => {
    for (const statement of [SQL_INSERT_HUB_RUNS, SQL_UPDATE_HUB_RUNS, SQL_DELETE_HUB_RUNS]) {
      const content = 'await client.query("' + statement + ' SET abandoned_at = $4");\n';
      expect(
        checkContent(content, "packages/session-audit/scripts/ship.ts", RULES).some(
          (v) => v.rule === ruleName,
        ),
      ).toBe(true);
      expect(
        checkContent(content, "packages/db/src/fleet-dispatch/hub-runs.ts", RULES).some(
          (v) => v.rule === ruleName,
        ),
      ).toBe(false);
    }
  });

  it("flags a direct write to either duty lease table, and spares its writer (mig 843)", () => {
    for (const table of ["hub_duty_leases", "hub_duty_lease_changes"]) {
      for (const statement of [
        "INSERT" + " " + "INTO " + table,
        "UPDATE" + " " + table,
        "DELETE" + " " + "FROM " + table,
      ]) {
        const content = 'await client.query("' + statement + ' SET host = $3");\n';
        expect(
          checkContent(content, "packages/session-audit/scripts/lease.ts", RULES).some(
            (v) => v.rule === ruleName,
          ),
        ).toBe(true);
        expect(
          checkContent(content, "packages/db/src/fleet-dispatch/duty-leases.ts", RULES).some(
            (v) => v.rule === ruleName,
          ),
        ).toBe(false);
      }
    }
  });

  it("flags a direct write to hub_publisher_ticks, and spares its writer (mig 782)", () => {
    for (const statement of [
      SQL_INSERT_PUBLISHER_TICKS,
      SQL_UPDATE_PUBLISHER_TICKS,
      SQL_DELETE_PUBLISHER_TICKS,
    ]) {
      const content = 'await client.query("' + statement + ' SET ticks = ticks + 1");\n';
      expect(
        checkContent(content, "scripts/pump.ts", RULES).some((v) => v.rule === ruleName),
      ).toBe(true);
      expect(
        checkContent(content, "packages/db/src/fleet-dispatch/publisher-ticks.ts", RULES).some(
          (v) => v.rule === ruleName,
        ),
      ).toBe(false);
    }
  });

  it("flags a direct write to fleet_publish_turns, and spares its writer (mig 908)", () => {
    for (const statement of [
      "INSERT" + " " + "INTO " + "fleet_publish_turns",
      "UPDATE" + " " + "fleet_publish_turns",
      "DELETE" + " " + "FROM " + "fleet_publish_turns",
    ]) {
      const content = 'await client.query("' + statement + ' SET tip = $1");\n';
      expect(
        checkContent(content, "scripts/turn.ts", RULES).some((v) => v.rule === ruleName),
      ).toBe(true);
      expect(
        checkContent(content, "packages/db/src/fleet-dispatch/publish-turns.ts", RULES).some(
          (v) => v.rule === ruleName,
        ),
      ).toBe(false);
    }
  });

  it("flags a direct write to fleet_publish_turn_history, and spares its writer (mig 923)", () => {
    for (const statement of [
      "INSERT" + " " + "INTO " + "fleet_publish_turn_history",
      "UPDATE" + " " + "fleet_publish_turn_history",
      "DELETE" + " " + "FROM " + "fleet_publish_turn_history",
    ]) {
      const content = 'await client.query("' + statement + ' SET ended_at = now()");\n';
      expect(
        checkContent(content, "scripts/turn-history.ts", RULES).some((v) => v.rule === ruleName),
      ).toBe(true);
      expect(
        checkContent(content, "packages/db/src/fleet-dispatch/publish-turns.ts", RULES).some(
          (v) => v.rule === ruleName,
        ),
      ).toBe(false);
    }
  });

  it("flags a direct write to fleet_dispatch_width_offers, and spares its writer (mig 920)", () => {
    for (const statement of [
      "INSERT" + " " + "INTO " + "fleet_dispatch_width_offers",
      "UPDATE" + " " + "fleet_dispatch_width_offers",
      "DELETE" + " " + "FROM " + "fleet_dispatch_width_offers",
    ]) {
      const content = 'await client.query("' + statement + ' SET workers = $1");\n';
      expect(
        checkContent(content, "scripts/offers.ts", RULES).some((v) => v.rule === ruleName),
      ).toBe(true);
      expect(
        checkContent(content, "packages/db/src/fleet-dispatch/claim-fit.ts", RULES).some(
          (v) => v.rule === ruleName,
        ),
      ).toBe(false);
    }
  });

  it("flags a direct write to fleet_runner_ticks, and spares its writer (mig 640)", () => {
    for (const statement of [SQL_INSERT_TICKS, SQL_UPDATE_TICKS]) {
      const content = 'await client.query("' + statement + ' SET verdict = $1");\n';
      expect(
        checkContent(content, "src/status.ts", RULES).some((v) => v.rule === ruleName),
      ).toBe(true);
      expect(
        checkContent(content, "packages/db/src/fleet-dispatch/runner-ticks.ts", RULES).some(
          (v) => v.rule === ruleName,
        ),
      ).toBe(false);
    }
  });

  it("flags a direct write to fleet_runner_tick_gpus, and spares its writer (mig 895)", () => {
    for (const statement of [
      "INSERT" + " " + "INTO " + "fleet_runner_tick_gpus",
      "UPDATE" + " " + "fleet_runner_tick_gpus",
      "DELETE" + " " + "FROM " + "fleet_runner_tick_gpus",
    ]) {
      const content = 'await client.query("' + statement + ' SET free_bytes = $1");\n';
      expect(
        checkContent(content, "fleet-mcp/src/tools/dispatch-tick.ts", RULES).some((v) => v.rule === ruleName),
      ).toBe(true);
      expect(
        checkContent(content, "packages/db/src/fleet-dispatch/runner-tick-gpus.ts", RULES).some(
          (v) => v.rule === ruleName,
        ),
      ).toBe(false);
    }
  });

  it("flags a direct write to fleet_runner_tick_history, and spares its writer (mig 903)", () => {
    for (const statement of [
      "INSERT" + " " + "INTO " + "fleet_runner_tick_history",
      "UPDATE" + " " + "fleet_runner_tick_history",
      "DELETE" + " " + "FROM " + "fleet_runner_tick_history",
    ]) {
      const content = 'await client.query("' + statement + ' SET verdict = $1");\n';
      expect(
        checkContent(content, "fleet-mcp/src/tools/dispatch-tick.ts", RULES).some((v) => v.rule === ruleName),
      ).toBe(true);
      expect(
        checkContent(content, "packages/db/src/fleet-dispatch/runner-tick-history.ts", RULES).some(
          (v) => v.rule === ruleName,
        ),
      ).toBe(false);
    }
  });

  it("flags direct INSERT INTO fleet_dispatch_jobs in arbitrary src files", () => {
    const content =
      'await client.query("' +
      SQL_INSERT_JOBS +
      ' (tenant_id, project, command) VALUES ($1, $2, $3)");\n';
    const violations = checkContent(content, "src/some-module.ts", RULES);
    expect(violations.some((v) => v.rule === ruleName)).toBe(true);
  });

  it("flags direct UPDATE fleet_dispatch_jobs in arbitrary src files", () => {
    const content =
      'await client.query("' +
      SQL_UPDATE_JOBS +
      " SET status = 'passed' WHERE id = $1\");\n";
    const violations = checkContent(content, "src/runner.ts", RULES);
    expect(violations.some((v) => v.rule === ruleName)).toBe(true);
  });

  it("flags direct DELETE FROM fleet_dispatch_jobs in arbitrary src files", () => {
    const content =
      'await client.query("' + SQL_DELETE_JOBS + ' WHERE id = $1");\n';
    const violations = checkContent(content, "src/reaper.ts", RULES);
    expect(violations.some((v) => v.rule === ruleName)).toBe(true);
  });

  it("flags direct INSERT INTO fleet_dispatch_events in arbitrary src files", () => {
    const content =
      'await client.query("' +
      SQL_INSERT_EVENTS +
      ' (tenant_id, job_id, actor) VALUES ($1, $2, $3)");\n';
    const violations = checkContent(content, "src/relay.ts", RULES);
    expect(violations.some((v) => v.rule === ruleName)).toBe(true);
  });

  it("flags direct DELETE FROM fleet_dispatch_events in scripts/", () => {
    // The append-only trail is a job's evidence. A script that can delete
    // from it is the exact shape of the thing mig 486 withholds the grant
    // for, and the guard says so at authoring time rather than at runtime.
    const content =
      'await client.query("' + SQL_DELETE_EVENTS + ' WHERE job_id = $1");\n';
    const violations = checkContent(
      content,
      "scripts/trail-scrubber.ts",
      RULES,
    );
    expect(violations.some((v) => v.rule === ruleName)).toBe(true);
  });

  it("does NOT flag the canonical writer's own modules (exempt)", () => {
    const content =
      'await client.query("' + SQL_INSERT_JOBS + ' VALUES ($1, $2, $3)");\n';
    for (const path of [
      "packages/db/src/fleet-dispatch/submit.ts",
      "packages/db/src/fleet-dispatch/claim.ts",
      "src/fleet-dispatch/report.ts",
    ]) {
      const violations = checkContent(content, path, RULES);
      expect(violations.some((v) => v.rule === ruleName)).toBe(false);
    }
  });

  it("DOES flag a fleet-dispatch directory outside packages/db", () => {
    // The load-bearing half, and the reason the exemption is
    // directory- AND package-scoped rather than a bare name: a
    // ``fleet-dispatch/`` under any other package must not inherit
    // the licence to fork the claim, ownership and grammar
    // invariants. This queue feeds a process that executes on the
    // operator's personal machines.
    const content =
      'await client.query("' + SQL_INSERT_JOBS + ' VALUES ($1, $2, $3)");\n';
    for (const path of [
      "fleet-mcp/src/fleet-dispatch/submit.ts",
      "packages/tenant/src/fleet-dispatch/submit.ts",
    ]) {
      const violations = checkContent(content, path, RULES);
      expect(violations.some((v) => v.rule === ruleName)).toBe(true);
    }
  });

  it("does NOT flag test files (out of pathScope)", () => {
    // Seeding fixtures through raw SQL exercises READERS; it cannot
    // fork a state machine no production path reaches.
    const content =
      'await client.query("' +
      SQL_UPDATE_JOBS +
      " SET lease_expires_at = now()\");\n";
    const violations = checkContent(
      content,
      "packages/db/tests/fleet-dispatch/queue.test.ts",
      RULES,
    );
    expect(violations.some((v) => v.rule === ruleName)).toBe(false);
  });

  it("does NOT flag the migration that creates the tables", () => {
    // ``.sql`` is out of pathScope automatically, but the assertion is
    // worth holding: a rule that fired on its own migration would be
    // fixed by exempting migrations, and the next author would inherit
    // an exemption list instead of a scope.
    const content = SQL_INSERT_JOBS + " (tenant_id) VALUES ($1);\n";
    const violations = checkContent(
      content,
      "packages/db/migrations/486_fleet_dispatch_jobs.sql",
      RULES,
    );
    expect(violations.some((v) => v.rule === ruleName)).toBe(false);
  });
});
