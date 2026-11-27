/**
 * Canonical-writer ban for the SMS gateway's pending proposals (mig 671,
 * board task 5583b571).
 *
 * Its own module rather than an entry in ``canonical-writers-state-machines.ts``,
 * which a new rule would take past the workspace's file-size ceiling; the
 * rule is the same family and the aggregator lists it directly after the
 * harness-build writer's.
 */

import { GUARD_MODULE_PATH_EXEMPT } from "../allowlists.js";
import type { GuardRule } from "../types.js";

export const GATEWAY_PROPOSAL_WRITER_RULES: readonly GuardRule[] = [
  {
    // Bans direct INSERT / UPDATE / DELETE against ``gateway_proposals``
    // outside the canonical writer ``packages/db/src/gateway-proposals/``.
    //
    // The operator, 2026-10-06, by SMS: "howcome when we talk about
    // multiple tasks you like forget each one whenever I mention another
    // issue?" Each proposal a texted session makes is a row, numbered per
    // texter number and kept until it is answered. The writer is where a
    // number is never reused (so "YES 3" read from an old reply can never
    // run another proposal), where an eleventh open proposal is refused
    // rather than dropped, and where one lock per number keeps two writes
    // from numbering two proposals alike; a second writer forks all three.
    //
    // ``.sql`` files and tests are out of scope (pathScope is
    // ``src|scripts``), so the migration stays writable and a test may age
    // a row to reach the expiry its window would take minutes to reach.
    //
    // String concatenation in the rule name + pattern keeps this rule's
    // own definition from self-matching when scanned.
    name: "no-direct-gateway-proposals" + "-mutation",
    pattern: new RegExp(
      "(?:" + "INSERT" + " " + "INTO gateway_proposals" + "|UPDATE" + " gateway_proposals" + "|DELETE" + " " + "FROM gateway_proposals" + ")\\b",
    ),
    message:
      "Do not write INSERT INTO / UPDATE / DELETE FROM gateway_proposals outside packages/db/src/gateway-proposals/ (mig 671, board task 5583b571). The SMS gateway keeps a proposal with openGatewayProposal (task_proposal_open), expires lapsed ones with sweepGatewayProposals (task_proposal_sweep) and answers them with closeGatewayProposals (task_proposal_close). A number is never reused, an eleventh open proposal is refused rather than dropped, and one lock per texter number serialises the writes there; raw SQL forks them.",
    pathScope: /(?:^|[/\\])(?:src|scripts)[/\\]/,
    pathExempt: new RegExp(
      "(?:" +
        "(?:^|[/\\\\])packages[/\\\\]db[/\\\\]src[/\\\\]gateway-proposals[/\\\\]" +
        "|^src[/\\\\]gateway-proposals[/\\\\]" +
        `|${GUARD_MODULE_PATH_EXEMPT.source}` +
        ")",
    ),
  },
];
