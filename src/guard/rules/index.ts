/**
 * Aggregator for every guard rule set consumed by the runner.
 *
 * Composes the per-domain modules into the three top-level surfaces
 * :file:`runner.ts` and :file:`cli.ts` consume:
 *
 *   * :const:`RULES` — the workspace default set every project
 *     receives, ordered by domain group (typescript-bans →
 *     error-handling → test-hygiene → http-and-process → lifecycle
 *     → database → canonical-writers-registry →
 *     canonical-writers-tenancy → canonical-writers-state-machines
 *     (+ harness-build-writer, the same family in its own module) →
 *     meetings-and-parsers → browser-and-files).
 *   * :const:`BACKEND_RULES` — extra bans applied when the project
 *     depends on mcp-shared (backend projects, not mcp-shared
 *     itself).
 *   * :const:`CORVIS_DB_RULES` — extra requirement applied when the
 *     project depends on corvis-db (asserts every ``src/entry.ts``
 *     runs the boot-time schema check).
 *
 * The aggregator is the single ordering authority: adding a rule
 * requires editing one per-domain module + this file's spread
 * position if the new rule belongs to a new group.
 */

import type { GuardRule } from "../types.js";
import { BROWSER_AND_FILES_RULES } from "./browser-and-files.js";
import { REGISTRY_WRITER_RULES } from "./canonical-writers-registry.js";
import { STATE_MACHINE_WRITER_RULES } from "./canonical-writers-state-machines.js";
import { TENANCY_WRITER_RULES } from "./canonical-writers-tenancy.js";
import { CORVIS_TOOL_SERVER_RULES } from "./corvis-tool-server.js";
import { TOOL_RESPONSE_CONTRACT_RULES } from "./tool-response-contract.js";
import { DATABASE_RULES } from "./database.js";
import { ERROR_HANDLING_RULES } from "./error-handling.js";
import { GATEWAY_PROPOSAL_WRITER_RULES } from "./gateway-proposals-writer.js";
import { HARNESS_BUILD_WRITER_RULES } from "./harness-build-writer.js";
import { HTTP_AND_PROCESS_RULES } from "./http-and-process.js";
import { LIFECYCLE_RULES } from "./lifecycle.js";
import { MEETINGS_AND_PARSERS_RULES } from "./meetings-and-parsers.js";
import { TEST_HYGIENE_RULES } from "./test-hygiene.js";
import { TYPESCRIPT_BAN_RULES } from "./typescript-bans.js";

// ---------------------------------------------------------------------------
// Workspace default rules
// ---------------------------------------------------------------------------

/**
 * The full workspace guard rule set, ordered by domain group.
 *
 * The order matches the top-level ``describe("RULES")`` pin test in
 * :file:`tests/guard/rules/index.test.ts` — that test is the drift
 * alarm: any addition, removal, or reordering that isn't reflected
 * in the pin test's expected list fails ``make check``.
 */
export const RULES: readonly GuardRule[] = [
  ...TYPESCRIPT_BAN_RULES,
  ...ERROR_HANDLING_RULES,
  ...TEST_HYGIENE_RULES,
  ...HTTP_AND_PROCESS_RULES,
  ...LIFECYCLE_RULES,
  ...CORVIS_TOOL_SERVER_RULES,
  ...TOOL_RESPONSE_CONTRACT_RULES,
  ...DATABASE_RULES,
  ...REGISTRY_WRITER_RULES,
  ...TENANCY_WRITER_RULES,
  ...STATE_MACHINE_WRITER_RULES,
  ...HARNESS_BUILD_WRITER_RULES,
  ...GATEWAY_PROPOSAL_WRITER_RULES,
  ...MEETINGS_AND_PARSERS_RULES,
  ...BROWSER_AND_FILES_RULES,
];

// ---------------------------------------------------------------------------
// Backend extension rules
// ---------------------------------------------------------------------------

/**
 * Extra guard rules for backend projects that consume mcp-shared.
 *
 * These rules ban patterns that are valid inside mcp-shared itself
 * but should never appear in a backend. The CLI applies these
 * automatically when it detects mcp-shared as a dependency.
 */
export const BACKEND_RULES: readonly GuardRule[] = [
  {
    name: "no-direct-" + "load-credential",
    pattern: new RegExp("\\bload" + "Credential\\b(?!:)"),
    message: "Use create" + "CredentialLoader from mcp-shared instead of load" + "Credential directly",
  },
  {
    name: "no-raw-" + "fetch-call",
    pattern: new RegExp("hooks" + "IO\\.fetch\\("),
    message: "Use create" + "ApiClient from mcp-shared instead of calling fetch directly",
  },
];

// ---------------------------------------------------------------------------
// corvis-db extension rules
// ---------------------------------------------------------------------------

/**
 * Extra guard rules for projects that consume corvis-db.
 *
 * Asserts that every TS service which talks to Postgres calls
 * :func:`assertSchemaFeatures` from its ``src/entry.ts`` so a stale
 * container running against a migrated schema fails loudly at
 * boot rather than silently failing requests. Twin of the Python
 * ``schema-version-check-required`` guard rule in
 * ``mcp_shared_py.guard``.
 *
 * The CLI applies these automatically when the project's
 * package.json declares ``corvis-db`` as a dependency. Library
 * packages (corvis-db itself, mcp-shared, etc.) don't have a
 * ``src/entry.ts``, so they fall out of scope automatically and
 * don't need an opt-out.
 */
export const CORVIS_DB_RULES: readonly GuardRule[] = [
  {
    // Asserts every src/entry.ts in a corvis-db consumer wires up
    // a boot-time schema check. Without this, a service can be
    // deployed against a schema migrated past its code: the worker
    // appears healthy, accepts jobs, then silently fails every one
    // because the columns/tables it references don't exist.
    //
    // Two ways an entry.ts satisfies this rule:
    //   1. ``assertSchemaFeatures(`` — the bare call form, used
    //      by services with bespoke initDb wiring (mcp-proxy
    //      threads its own pool, watcher does extra registry
    //      setup, so each calls assertSchemaFeatures directly).
    //   2. ``makeServiceInit(`` — the canonical helper from
    //      ``corvis-db``, which calls ``assertSchemaFeatures``
    //      transitively. Used by the four TS services whose
    //      boot work is exactly "wire pool factory + IO hooks
    //      + run schema check."
    //
    // No exemption mechanism. ``src/entry.ts`` is the convention
    // for a server's process entry point — files that play
    // another role (library helpers, CLI runners) live elsewhere
    // and fall outside this rule's pathScope.
    name: "schema-version-check-required",
    pattern: new RegExp(
      "\\b(?:" + "assertSchemaFeatures|" + "makeServiceInit)\\s*\\(",
    ),
    message:
      "Every src/entry.ts in a corvis-db consumer must run the boot-time schema check. " +
      "Either call assertSchemaFeatures() directly OR pass makeServiceInit(SCHEMA_FEATURES) " +
      "to boot()'s init slot. Without one of these, a stale container running against a " +
      "migrated schema (mig 028 users-table drop incident) silently fails every request.",
    pathScope: /(?:^|[/\\])src[/\\]entry\.ts$/,
    requireMatch: true,
  },
];
