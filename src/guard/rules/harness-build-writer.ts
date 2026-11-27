/**
 * Canonical-writer ban for the promoted Claude Code build mirror (mig
 * 528, board task 8cb7a08e).
 *
 * Its own module rather than an entry in the ``canonical-writers-*``
 * modules, which were one file past the workspace's file-size
 * ceiling when this rule landed; the rule is the same family and the
 * aggregator lists it directly after their rules.
 */

import { GUARD_MODULE_PATH_EXEMPT } from "../allowlists.js";
import type { GuardRule } from "../types.js";

export const HARNESS_BUILD_WRITER_RULES: readonly GuardRule[] = [
  {
    // Bans direct INSERT / UPDATE / DELETE against ``harness_promoted_build``
    // outside the canonical writer ``packages/db/src/harness-build/``.
    //
    // The table is a MIRROR of ``fleet-mcp/state/promoted-build.json``,
    // the file the harness upgrade gate writes after a build has been
    // contract-tested, smoked and installed on the hub. One writer, the
    // pcsession mirror pass through recordPromotedBuild, copies the file;
    // a second writer would be a second opinion about which build the
    // fleet is on, and the readers that flag a stale session
    // (task_sessions_list, the dashboard) would disagree with the fleet
    // audit that reads the file itself.
    //
    // ``.sql`` files are out of scope automatically (pathScope is
    // ``src|scripts``-only), so the migration stays writable. Tests are
    // out of scope for the reason the ledger rule gives: seeding a row
    // through raw SQL exercises the READER and the GRANT, not a writer
    // fork.
    //
    // String concatenation in the rule name + pattern keeps this rule's
    // own definition from self-matching when scanned.
    name: "no-direct-harness-promoted-build" + "-mutation",
    pattern: new RegExp(
      "(?:" +
        "INSERT" +
        " " +
        "INTO harness_promoted_build" +
        "|UPDATE" +
        " harness_promoted_build" +
        "|DELETE" +
        " " +
        "FROM harness_promoted_build" +
        ")\\b",
    ),
    message:
      "Do not write INSERT INTO / UPDATE / DELETE FROM harness_promoted_build directly in src/ or scripts/. Route through the canonical writer packages/db/src/harness-build/ — recordPromotedBuild is the only path the mirror row enters or moves by, and readPromotedBuild is the reader every consumer shares. The row mirrors fleet-mcp/state/promoted-build.json, which the harness upgrade gate alone writes; a second writer would be a second opinion about which build the fleet is on.",
    pathScope: /(?:^|[/\\])(?:src|scripts)[/\\]/,
    pathExempt: new RegExp(
      "(?:" +
        "(?:^|[/\\\\])packages[/\\\\]db[/\\\\]src[/\\\\]harness-build[/\\\\]" +
        "|^src[/\\\\]harness-build[/\\\\]" +
        `|${GUARD_MODULE_PATH_EXEMPT.source}` +
        ")",
    ),
  },
];
