/**
 * The one writer of ``agent_task_deliveries`` (mig 677, board task
 * 64fa184d): a raw write anywhere else in src or scripts fails make lint.
 */

import { describe, expect, it } from "vitest";
import { RULES } from "../../../../src/guard/rules/index.js";
import { checkContent } from "../../../../src/guard/runner.js";

const RULE = "no-direct-task-deliveries" + "-mutation";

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
      const sql = `const q = "${verb} agent_task_deliveries SET stage = 'verified'";\n`;
      expect(failing(sql, "taskboard-mcp/src/tools/delivery-record.ts")).toEqual([1]);
      expect(failing(sql, "sms-gateway/src/status-words.ts")).toEqual([1]);
      expect(failing(sql, "scripts/ops/backfill.ts")).toEqual([1]);
    }
  });

  it("admits the writer, test fixtures and reads", () => {
    const write = 'const q = "INSERT' + ' INTO agent_task_deliveries (task_id) VALUES ($1)";\n';
    expect(failing(write, "packages/db/src/task-deliveries/record.ts")).toEqual([]);
    expect(failing(write, "packages/db/tests/task-deliveries/record.test.ts")).toEqual([]);
    expect(failing('const q = "SELECT * FROM agent_task_deliveries";\n', "taskboard-mcp/src/tools/delivery.ts")).toEqual(
      [],
    );
  });

  it("names the writer in its message", () => {
    const message = RULES.find((rule) => rule.name === RULE)?.message ?? "";
    for (const word of ["recordTaskDeliveries", "task_delivery_record", "mig 677"]) {
      expect(message).toContain(word);
    }
  });
});
