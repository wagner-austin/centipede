/**
 * The one writer of ``gateway_proposals`` (mig 671, board task 5583b571):
 * a raw write anywhere else in src or scripts fails make lint.
 */

import { describe, expect, it } from "vitest";
import { RULES } from "../../../../src/guard/rules/index.js";
import { checkContent } from "../../../../src/guard/runner.js";

const RULE = "no-direct-gateway-proposals" + "-mutation";

/**
 * The lines the rule fails in a file.
 *
 * Args:
 *   content: The file's text.
 *   path: Its path.
 *
 * Returns:
 *   The failing lines.
 */
function failing(content: string, path: string): readonly number[] {
  return checkContent(content, path, RULES)
    .filter((violation) => violation.rule === RULE)
    .map((violation) => violation.line);
}

describe(RULE, () => {
  it("fails each raw write outside the writer", () => {
    for (const verb of ["INSERT" + " INTO", "UPDATE", "DELETE" + " FROM"]) {
      const sql = `const q = "${verb} gateway_proposals SET status = 'approved'";\n`;
      expect(failing(sql, "sms-gateway/src/conversation.ts")).toEqual([1]);
      expect(failing(sql, "taskboard-mcp/src/tools/proposals.ts")).toEqual([1]);
      expect(failing(sql, "scripts/ops/expire-proposals.ts")).toEqual([1]);
    }
  });

  it("admits the writer, test fixtures and reads", () => {
    const write = 'const q = "UPDATE' + ' gateway_proposals AS p SET status = $2";\n';
    expect(failing(write, "packages/db/src/gateway-proposals/writer.ts")).toEqual([]);
    expect(failing(write, "packages/db/tests/gateway-proposals/writer.test.ts")).toEqual([]);
    expect(failing('const q = "SELECT * FROM gateway_proposals";\n', "mcp-proxy/src/rooms.ts")).toEqual([]);
  });

  it("names the writer and its doors in its message", () => {
    const message = RULES.find((rule) => rule.name === RULE)?.message ?? "";
    for (const word of ["openGatewayProposal", "task_proposal_open", "closeGatewayProposals", "mig 671"]) {
      expect(message).toContain(word);
    }
  });
});
