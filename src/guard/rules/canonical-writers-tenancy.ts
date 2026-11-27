/**
 * Canonical-writer bans for the tenancy tables.
 *
 * Rules in this module keep every mutation of the provisioning
 * surface on its single canonical writer:
 *
 *   * ``no-direct-tenants-mutation`` — every human tenant provisioned
 *     via :func:`provisionTenantForPreset`.
 *   * ``no-direct-tenants-lifecycle`` — every disable / enable /
 *     delete routed through the canonical lifecycle writer
 *     (``packages/tenant/src/lifecycle.ts``, mig 502).
 *   * ``no-direct-tenant-invites-mutation`` — single-use guarantee
 *     depends on the atomic UPDATE gate in
 *     :file:`packages/tenant/src/invites.ts`.
 *
 * The registry-of-record rules are ``canonical-writers-registry.ts``
 * and the state-machine rules ``canonical-writers-state-machines.ts``.
 */

import {
  DB_TESTING_LIBRARY_PATH_EXEMPT,
  GUARD_MODULE_PATH_EXEMPT,
  TENANT_LIFECYCLE_PATH_EXEMPT,
  TENANT_PROVISION_PATH_EXEMPT,
} from "../allowlists.js";
import type { GuardRule } from "../types.js";

/** Tenancy canonical-writer bans, ordered for the aggregator. */
export const TENANCY_WRITER_RULES: readonly GuardRule[] = [
  {
    // Bans direct INSERT INTO tenants / tenant_memberships /
    // accounts / tenant_wiki_pages in ``src/`` and ``scripts/`` so
    // every human tenant is provisioned through the canonical
    // writer ``provisionTenantForPreset``
    // (``packages/tenant/src/provision.ts``). The tenant-presets
    // registry (``mcp-shared/src/tenant-presets/``) is the strict
    // source of truth; the architecture test in
    // ``packages/db/tests/test_tenant_presets_matches_registry.test.ts``
    // asserts every provisioned tenant matches its declared preset.
    // Adding a direct-INSERT code path would fork the provisioning
    // discipline; the arch test would flag it as drift, but this
    // guard catches it at compile time before the drift reaches the
    // DB.
    //
    // Allowlist (basename) covers the small set of files that
    // legitimately need to emit / execute these INSERTs:
    //
    //   * ``provision.ts`` (packages/tenant/src/) — the canonical
    //     writer; every provisioning call site funnels through it.
    //   * ``tenants.ts`` / ``accounts.ts`` / ``tenant-memberships.ts``
    //     (packages/tenant/src/) — per-table canonical writers the
    //     provisioner and its tests import.
    //   * ``testing.ts`` (packages/db/src/) — library test-fixture
    //     helpers (:func:`insertTestTenant`, :func:`seedTestAccount`,
    //     :func:`seedTestMembership`) that ALL packages consume for
    //     per-test seed. The ``no-owner-pool-outside-library`` rule
    //     already blocks direct owner-pool access outside this file;
    //     the INSERTs here are the sanctioned entry point.
    //   * ``migrate-core.ts`` (mcp-proxy/src/) — the boot-time seed
    //     path. Phase 7 of the lift replaces the current
    //     ``TENANT_1_CONFIG`` INSERT with a
    //     ``provisionTenantForPreset("operator-office", ...)`` call;
    //     until that phase lands, migrate-core still emits INSERTs
    //     directly. Drop this exemption once migrate-core is
    //     provisioner-only.
    //   * ``wiki-page-writes.ts`` (packages/db/src/) — the canonical
    //     runtime writer for ``tenant_wiki_pages`` (mig 263/270).
    //     The provisioner's ``_insertStarterWikiPage`` carries the
    //     sanctioned mirror of the same INSERT body inside its
    //     single owner-tier transaction; every OTHER runtime write
    //     (the wiki-mcp service's ``wiki_write`` / ``wiki_delete``
    //     tools) routes through this chokepoint.
    //   * guard subsystem source (matched by
    //     :const:`GUARD_MODULE_PATH_EXEMPT`) — rule's own
    //     definition + test fixtures.
    //
    // ``.sql`` files are out of scope automatically because the
    // ``pathScope`` is ``src|scripts``-only; every INSERT INTO in
    // migration files lives under ``packages/db/migrations/``.
    //
    // String concatenation in the regex source + literal name
    // keeps this rule's own definition from triggering when
    // scanning itself.
    name: "no-direct-tenants" + "-mutation",
    pattern: new RegExp(
      "INSERT" +
        " " +
        "INTO " +
        "(?:tenants|tenant_memberships|accounts|tenant_wiki_pages)\\b",
    ),
    message:
      "Do not write INSERT INTO tenants / tenant_memberships / accounts / tenant_wiki_pages directly in src/ or scripts/. Route through provisionTenantForPreset (packages/tenant/src/provision.ts), the canonical writer that runs the full accounts → tenants → memberships → sandbox-categories → starter-wiki-pages transaction under one audited boundary. Every tenant traces to a TenantPreset in mcp-shared/src/tenant-presets/. The architecture test in packages/db/tests/test_tenant_presets_matches_registry.test.ts asserts the DB matches the registry.",
    pathScope: /(?:^|[/\\])(?:src|scripts)[/\\]/,
    pathExempt: new RegExp(
      "(?:" +
        "(?:^|[/\\\\])(?:provision\\.ts" +
        "|tenants\\.ts|accounts\\.ts|tenant-memberships\\.ts" +
        "|testing\\.ts" +
        "|migrate-core\\.ts" +
        ")$" +
        // wiki-page-writes was lifted from a flat file to a directory;
        // scoped by directory and package for the same reason as
        // meeting-writes/ and agent-tasks/ above.
        "|(?:^|[/\\\\])packages[/\\\\]db[/\\\\]src[/\\\\]wiki-page-writes[/\\\\]" +
        "|^src[/\\\\]wiki-page-writes[/\\\\]" +
        // The db test-fixture library, which the ``testing.ts``
        // basename above used to cover on its own before that file
        // became a directory. The barrel still matches by basename;
        // this covers the modules behind it.
        `|${DB_TESTING_LIBRARY_PATH_EXEMPT.source}` +
        // The canonical provisioner itself, for exactly the same
        // reason: ``provision.ts`` IS the writer this rule points
        // callers at, and the basename stopped reaching its own
        // INSERTs when the module became a directory.
        `|${TENANT_PROVISION_PATH_EXEMPT.source}` +
        `|${GUARD_MODULE_PATH_EXEMPT.source}` +
        ")",
    ),
  },
  {
    // Bans direct UPDATE tenants / DELETE FROM tenants in ``src/``
    // and ``scripts/`` so every lifecycle transition routes through
    // the canonical writer ``packages/tenant/src/lifecycle.ts``
    // (disableTenant / enableTenant / deleteTenant, mig 502). The
    // INSERT-only sibling above cannot see this mutation class:
    // provisioning got its single writer in Phase 7, but nothing
    // owned the reverse direction until the lifecycle lift, and a
    // forked disable/delete path would bypass the refusal
    // predicates (operator singleton, public pool), the
    // disabled-first delete ceremony, and the orphan-account sweep
    // that keeps the provisioner's account-implies-membership
    // invariant true.
    //
    // Exemptions:
    //   * ``lifecycle.ts`` (packages/tenant/src/, matched by
    //     :const:`TENANT_LIFECYCLE_PATH_EXEMPT`) — the canonical
    //     writer. Package-qualified: three other files in this
    //     workspace carry the same basename.
    //   * ``testing.ts`` (mcp-shared/src/, package-qualified) — the
    //     sanctioned test-tenant teardown cascade; same exemption
    //     the INSERT sibling grants it by basename.
    //   * ``packages/db/src/testing/`` (matched by
    //     :const:`DB_TESTING_LIBRARY_PATH_EXEMPT`) — the library
    //     per-test cleanup DELETE (``deleteTenantById`` in
    //     ``tenant-seeders.ts``) every package consumes.
    //   * ``visibility.ts`` (packages/db/src/, package-qualified) —
    //     the pre-existing ``is_public_pool`` flag writer; that
    //     column is pool plumbing outside the lifecycle pair.
    //   * ``source-registry/wiki-onboarding/`` (mcp-shared/src/) —
    //     EMITS an UPDATE tenants statement as static migration SQL
    //     text; it executes nothing. Same shape as the
    //     document-categories-codegen exemption above.
    //   * guard subsystem source — this rule's own definition and
    //     its test fixtures.
    //
    // ``.sql`` files are out of scope automatically because the
    // ``pathScope`` is ``src|scripts``-only.
    //
    // String concatenation in the regex source + literal name
    // keeps this rule's own definition from triggering when
    // scanning itself.
    name: "no-direct-tenants" + "-lifecycle",
    pattern: new RegExp(
      "(?:UPDATE" + " " + "tenants|DELETE" + " " + "FROM tenants)\\b",
    ),
    message:
      "Do not write UPDATE tenants / DELETE FROM tenants directly in src/ or scripts/. Route through the canonical lifecycle writer packages/tenant/src/lifecycle.ts — disableTenant / enableTenant for the reversible disabled pair (mig 502), deleteTenant for destruction (owner-tier transaction, refuses the operator singleton and public pools, requires disabled-first, sweeps orphaned accounts, and lets the NO ACTION foreign keys interlock a tenant holding ingested data). A direct write path would bypass every one of those.",
    pathScope: /(?:^|[/\\])(?:src|scripts)[/\\]/,
    pathExempt: new RegExp(
      "(?:" +
        `${TENANT_LIFECYCLE_PATH_EXEMPT.source}` +
        "|(?:^|[/\\\\])mcp-shared[/\\\\]src[/\\\\]testing\\.ts$" +
        "|^src[/\\\\]testing\\.ts$" +
        `|${DB_TESTING_LIBRARY_PATH_EXEMPT.source}` +
        "|(?:^|[/\\\\])packages[/\\\\]db[/\\\\]src[/\\\\]visibility\\.ts$" +
        "|^src[/\\\\]visibility\\.ts$" +
        "|(?:^|[/\\\\])source-registry[/\\\\]wiki-onboarding[/\\\\]" +
        `|${GUARD_MODULE_PATH_EXEMPT.source}` +
        ")",
    ),
  },
  {
    // Bans direct INSERT INTO tenant_invites / UPDATE tenant_invites
    // in ``src/`` and ``scripts/`` so every invite creation +
    // redemption routes through the canonical writer
    // ``packages/tenant/src/invites.ts``. Invite lifecycle is
    // three writes on one row: INSERT (creation via
    // ``createTenantInvite`` / the ``tenant_invite_create`` MCP
    // tool), UPDATE stamping ``used_at`` + ``used_by_*`` atomically
    // at redemption (``redeemTenantInviteInTx`` inside the
    // provisioner's owner-tier transaction). A direct-INSERT or
    // direct-UPDATE path would fork the single-use guarantee — the
    // atomic UPDATE gate on ``used_at IS NULL AND expires_at > NOW()``
    // AND ``(invited_email IS NULL OR invited_email = $email)`` is
    // what makes double-redemption structurally impossible; a
    // direct write path would bypass it.
    //
    // Twin of the ``no-direct-tenants-mutation`` rule above — same
    // shape, same enforcement triangle (guard rule + architecture
    // test at ``packages/db/tests/test_tenant_invites_grants`` +
    // MCP tool rejection + this canonical writer as the sole SQL
    // emitter).
    //
    // Exemptions:
    //   * ``invites.ts`` (packages/tenant/src/) — the canonical
    //     writer.
    //   * guard subsystem source (matched by
    //     :const:`GUARD_MODULE_PATH_EXEMPT`) — rule's own
    //     definition + test fixtures.
    //
    // ``.sql`` files are out of scope automatically because the
    // ``pathScope`` is ``src|scripts``-only.
    //
    // String concatenation in the regex source + literal name
    // keeps this rule's own definition from triggering when
    // scanning itself.
    name: "no-direct-tenant-invites" + "-mutation",
    pattern: new RegExp(
      "(?:" +
        "INSERT" +
        " " +
        "INTO tenant_invites" +
        "|UPDATE" +
        " tenant_invites" +
        ")\\b",
    ),
    message:
      "Do not write INSERT INTO tenant_invites / UPDATE tenant_invites directly in src/ or scripts/. Route through the canonical writer packages/tenant/src/invites.ts — createTenantInvite for issuance and redeemTenantInviteInTx for atomic redemption inside the provisioning transaction. The atomic UPDATE gate (used_at IS NULL AND expires_at > NOW() AND (invited_email IS NULL OR invited_email = $email)) is what makes single-use structurally enforced; a direct write path would bypass it.",
    pathScope: /(?:^|[/\\])(?:src|scripts)[/\\]/,
    pathExempt: new RegExp(
      "(?:" +
        "(?:^|[/\\\\])invites\\.ts$" +
        `|${GUARD_MODULE_PATH_EXEMPT.source}` +
        ")",
    ),
  },
  {
    // Bans direct INSERT INTO tenant_api_keys / UPDATE tenant_api_keys
    // in ``src/`` and ``scripts/`` so every key mint, revocation and
    // boot seed routes through the canonical writer
    // ``packages/tenant/src/api-keys.ts`` (mig 543, board task
    // ac147cde). The writer is what keeps the secret out of the
    // database: it stores sha256 and an eight-character prefix and
    // returns the secret once. A direct INSERT could store a secret
    // or an unhashed value the gate's lookup would never match; a
    // direct UPDATE could un-revoke a key, which nothing in the
    // design does (ensureConfiguredApiKey refuses a revoked env key
    // by name rather than resurrecting it).
    //
    // Twin of ``no-direct-tenant-invites-mutation`` above: guard
    // rule + migration test ``test_migrate_543_tenant_api_keys``
    // (packages/db) + the operator-gated ``tenant_api_key_*`` tools
    // + this canonical writer as the sole SQL emitter.
    //
    // DELETE is refused too: a key row is history (the auth events
    // name it), and revocation is the UPDATE that stamps revoked_at.
    //
    // Exemptions: the writer at its full path
    // ``packages/tenant/src/api-keys.ts`` (a basename would exempt any
    // src/ file that happened to share the name; audit 6ed38af3) and
    // the guard subsystem's own source.
    name: "no-direct-tenant-api-keys" + "-mutation",
    pattern: new RegExp(
      "(?:" +
        "INSERT" +
        " " +
        "INTO tenant_api_keys" +
        "|UPDATE" +
        " tenant_api_keys" +
        "|DELETE" +
        " FROM tenant_api_keys" +
        ")\\b",
    ),
    message:
      "Do not write INSERT INTO tenant_api_keys / UPDATE tenant_api_keys / DELETE FROM tenant_api_keys directly in src/ or scripts/. Route through the canonical writer packages/tenant/src/api-keys.ts: createTenantApiKey mints and stores only the secret's sha256 and prefix, revokeTenantApiKey stamps revoked_at once, ensureConfiguredApiKey registers the env key at boot; a revoked row stays as history. A direct write path could store a secret, un-revoke a key or erase one.",
    pathScope: /(?:^|[/\\])(?:src|scripts)[/\\]/,
    pathExempt: new RegExp(
      "(?:" +
        "(?:^|[/\\\\])packages[/\\\\]tenant[/\\\\]src[/\\\\]api-keys\\.ts$" +
        `|${GUARD_MODULE_PATH_EXEMPT.source}` +
        ")",
    ),
  },
  {
    // Bans direct INSERT INTO / UPDATE / DELETE FROM
    // account_phone_numbers in ``src/`` and ``scripts/`` so every
    // attachment and removal of a phone number routes through the
    // canonical writer ``packages/tenant/src/phone-numbers.ts`` (migs 624
    // and 628, board tasks 1a5f0bbe and 52243ac2). A row is an identity:
    // the SMS gateway runs a text as whichever account the number's live
    // row names. The writer attaches a number only inside the transaction
    // that redeems the link a REGISTER text from it was answered with, so
    // the number is proved by the one phone that could open the link; a
    // direct INSERT would hand a stranger's texts an account.
    //
    // DELETE is refused too: removal is the UPDATE that stamps
    // removed_at, and the row stays as history.
    //
    // Exemptions: the writer at its full path and the guard subsystem's
    // own source.
    name: "no-direct-account-phone-numbers" + "-mutation",
    pattern: new RegExp(
      "(?:" +
        "INSERT" +
        " " +
        "INTO account_phone_numbers" +
        "|UPDATE" +
        " account_phone_numbers" +
        "|DELETE" +
        " FROM account_phone_numbers" +
        ")\\b",
    ),
    message:
      "Do not write INSERT INTO account_phone_numbers / UPDATE account_phone_numbers / DELETE FROM account_phone_numbers directly in src/ or scripts/. Route through the canonical writer packages/tenant/src/phone-numbers.ts: attachVerifiedPhoneInTx attaches a number inside the transaction that redeems the link a REGISTER text from it was answered with (packages/tenant/src/phone-signup.ts), removeAccountPhone stamps removed_at. A row is an identity the SMS gateway acts as; a direct write could attach a number nobody proved they hold.",
    pathScope: /(?:^|[/\\])(?:src|scripts)[/\\]/,
    pathExempt: new RegExp(
      "(?:" +
        "(?:^|[/\\\\])packages[/\\\\]tenant[/\\\\]src[/\\\\]phone-numbers\\.ts$" +
        `|${GUARD_MODULE_PATH_EXEMPT.source}` +
        ")",
    ),
  },
  {
    // Bans direct INSERT INTO / UPDATE / DELETE FROM sms_texts in
    // ``src/`` and ``scripts/`` so every row of the record of texts routes
    // through the canonical writer ``packages/tenant/src/sms-texts.ts``
    // (mig 670, board task 0c09c042). The record is what a session reads
    // to say what corvis and a number texted each other, word for word; a
    // second writer could resolve a number to a different account, write
    // an out row that skips its pending state, or rewrite a body after the
    // fact.
    //
    // DELETE is refused too: nothing removes a text from the record.
    //
    // Exemptions: the writer at its full path and the guard subsystem's
    // own source.
    name: "no-direct-sms-texts" + "-mutation",
    pattern: new RegExp(
      "(?:" +
        "INSERT" +
        " " +
        "INTO sms_texts" +
        "|UPDATE" +
        " sms_texts" +
        "|DELETE" +
        " FROM sms_texts" +
        ")\\b",
    ),
    message:
      "Do not write INSERT INTO sms_texts / UPDATE sms_texts / DELETE FROM sms_texts directly in src/ or scripts/. Route through the canonical writer packages/tenant/src/sms-texts.ts: recordReceivedText writes a text the SMS gateway took, recordOutgoingText one it is about to send or composed in shadow, settleOutgoingText the bridge's answer to a pending one. The record is the word-for-word history of what corvis and a number texted each other; nothing rewrites or deletes it.",
    pathScope: /(?:^|[/\\])(?:src|scripts)[/\\]/,
    pathExempt: new RegExp(
      "(?:" +
        "(?:^|[/\\\\])packages[/\\\\]tenant[/\\\\]src[/\\\\]sms-texts\\.ts$" +
        `|${GUARD_MODULE_PATH_EXEMPT.source}` +
        ")",
    ),
  },
];
