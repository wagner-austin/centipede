/**
 * Tests for guard/rules/index.ts — the RULES + BACKEND_RULES
 * aggregators. Pins the exact rule ordering and BACKEND_RULES
 * behaviour that consumers rely on.
 */

import { describe, it, expect } from "vitest";

import { BACKEND_RULES, RULES } from "../../../src/guard/rules/index.js";
import { checkContent } from "../../../src/guard/runner.js";

// ---------------------------------------------------------------------------
// RULES pin — domain-grouped canonical order
// ---------------------------------------------------------------------------

describe("RULES", () => {
  it("exposes the exact set of named rules in domain-grouped order", () => {
    expect(RULES.map((r) => r.name)).toEqual([
      // TypeScript-level bans
      "no-ts-ignore",
      "no-ts-expect-error",
      "no-ts-nocheck",
      "no-type-assertion-angle",
      "no-eslint-" + "disable",
      "no-v8-" + "ignore",
      "no-type-alias",
      // Error handling. `no-try-catch-in-core` was retired here when
      // the block-aware silent-catch analyzer replaced it; it is not a
      // per-line rule and so does not appear in this list.
      "no-bare-error-message-capture",
      // Test hygiene
      "no-test-mocks",
      "no-manual-test-rollback-helper",
      "no-weak-assertions",
      "no-fake-http-fetch",
      "no-monkey-patching-globals",
      "no-session-sweep-in-setup-file",
      // HTTP + process
      "no-raw-http-request",
      "no-direct-google-refresh",
      "no-raw-" + "fetch-call-workspace",
      "no-parallel-log-stage",
      "no-subprocess-" + "psql",
      "no-process-env-outside-boot",
      "entry-point-must-use-shared-helper",
      // Server lifecycle
      "lifecycle-handlers-required",
      "introspection-handler-required",
      "json-error-middleware-required",
      // Every tool on the server that requires its effect
      "corvis-tool-server-only",
      // Every paging tool's size arguments from the shared factories
      "tool-paging-shared",
      // Database + tenancy
      "no-owner-pool-outside-library",
      "no-fake-db",
      "no-corvis-admin-reference",
      "handrolled-" + "mtg-sql",
      "no-tenant-guc" + "-predicate-in-sql",
      // Canonical writers: the registry-of-record tables
      "no-direct-skills" + "-mutation",
      "no-direct-watcher-configs" + "-mutation",
      "no-direct-is" + "-primary-assignment",
      // Canonical writers: the tenancy tables
      "no-direct-tenants" + "-mutation",
      "no-direct-tenants" + "-lifecycle",
      "no-direct-tenant-invites" + "-mutation",
      "no-direct-tenant-api-keys" + "-mutation",
      "no-direct-account-phone-numbers" + "-mutation",
      "no-direct-sms-texts" + "-mutation",
      // Canonical writers: the state-machine tables
      "no-direct-wiki-jobs" + "-mutation",
      "no-direct-wiki-job" + "-worker",
      "no-direct-agent-tasks" + "-mutation",
      "no-direct-fleet-dispatch" + "-mutation",
      "no-direct-agent-session-ledger" + "-mutation",
      "no-direct-operator-asks" + "-mutation",
      "no-direct-worker-setups" + "-mutation",
      "no-direct-task-deliveries" + "-mutation",
      "operator-ask-" + "prose",
      "operator-asks-no" + "-hatch",
      "waiting-state-no" + "-hatch",
      "audit-verdict-no" + "-hatch",
      // Canonical writers, continued in its own module (mig 528)
      "no-direct-harness-promoted-build" + "-mutation",
      // Canonical writers, continued in its own module (mig 671)
      "no-direct-gateway-proposals" + "-mutation",
      // Meetings + parsers
      "no-direct-source-config-decoder",
      "no-inline-meeting-url-canonicalization",
      "no-flat-" + "parser-for-meeting-platform",
      "no-pseudo-url-in-source" + "-column",
      "parser-must-use-typed-client",
      "no-scrape-client-in-parsers",
      "no-bare-header-field-in-media-resolution",
      // Browser + files
      "no-retired-" + "files-mount-aliases",
      "no-hardcoded-playwright-" + "firefox-version",
      "no-direct-browser-launch",
      "no-raw-browser-new-context",
    ]);
  });

  it("every rule's pattern is a RegExp and message is non-empty", () => {
    for (const rule of RULES) {
      expect(rule.pattern).toBeInstanceOf(RegExp);
      expect(rule.message.length).toBeGreaterThan(0);
    }
  });

  it("RULES do not include backend-only rules", () => {
    expect(
      RULES.some((r) => r.name === "no-direct-" + "load-credential"),
    ).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// BACKEND_RULES pin + per-rule behaviour
// ---------------------------------------------------------------------------

describe("BACKEND_RULES", () => {
  it("exposes the exact set of backend-only rules", () => {
    expect(BACKEND_RULES.map((r) => r.name)).toEqual([
      "no-direct-" + "load-credential",
      "no-raw-" + "fetch-call",
    ]);
  });

  it("every backend rule's pattern is a RegExp and message is non-empty", () => {
    for (const rule of BACKEND_RULES) {
      expect(rule.pattern).toBeInstanceOf(RegExp);
      expect(rule.message.length).toBeGreaterThan(0);
    }
  });

  it("catches single-line load" + "Credential import", () => {
    const content = "import { load" + "Credential } from \"mcp-shared\";";
    const violations = checkContent(content, "bad.ts", BACKEND_RULES);
    expect(
      violations.some((v) => v.rule === "no-direct-" + "load-credential"),
    ).toBe(true);
  });

  it("catches multiline load" + "Credential import", () => {
    const content = "  load" + "Credential,";
    const violations = checkContent(content, "bad.ts", BACKEND_RULES);
    expect(
      violations.some((v) => v.rule === "no-direct-" + "load-credential"),
    ).toBe(true);
  });

  it("catches load" + "Credential usage in code", () => {
    const content = "const raw = await load" + "Credential(\"canva\");";
    const violations = checkContent(content, "bad.ts", BACKEND_RULES);
    expect(
      violations.some((v) => v.rule === "no-direct-" + "load-credential"),
    ).toBe(true);
  });

  it("does not flag create" + "CredentialLoader", () => {
    const content = "import { create" + "CredentialLoader } from \"mcp-shared\";";
    const violations = checkContent(content, "ok.ts", BACKEND_RULES);
    expect(
      violations.some((v) => v.rule === "no-direct-" + "load-credential"),
    ).toBe(false);
  });

  it("does not flag store" + "Credential", () => {
    const content = "await store" + "Credential(\"canva\", json);";
    const violations = checkContent(content, "ok.ts", BACKEND_RULES);
    expect(
      violations.some((v) => v.rule === "no-direct-" + "load-credential"),
    ).toBe(false);
  });

  it("does not flag load" + "Credential as object property key", () => {
    const content = "  load" + "Credential: async () => undefined,";
    const violations = checkContent(content, "ok.ts", BACKEND_RULES);
    expect(
      violations.some((v) => v.rule === "no-direct-" + "load-credential"),
    ).toBe(false);
  });

  it("catches hooks" + "IO.fetch( calls", () => {
    const content = "  const res = await hooks" + "IO.fetch(url, init);";
    const violations = checkContent(content, "bad.ts", BACKEND_RULES);
    expect(
      violations.some((v) => v.rule === "no-raw-" + "fetch-call"),
    ).toBe(true);
  });

  it("does not flag create" + "ApiClient usage", () => {
    const content = "const client = create" + "ApiClient({ name: \"test\" });";
    const violations = checkContent(content, "ok.ts", BACKEND_RULES);
    expect(
      violations.some((v) => v.rule === "no-raw-" + "fetch-call"),
    ).toBe(false);
  });
});
