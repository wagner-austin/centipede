/**
 * The one writer of ``agent_worker_setups`` (mig 667, board task ab3c0898):
 * a raw write anywhere else in src or scripts fails make lint.
 */

import { describe, expect, it } from "vitest";
import { RULES } from "../../../../src/guard/rules/index.js";
import { checkContent } from "../../../../src/guard/runner.js";

const RULE = "no-direct-worker-setups" + "-mutation";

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
      const sql = `const q = "${verb} agent_worker_setups SET x = 1";\n`;
      expect(failing(sql, "taskboard-mcp/src/tools/setup-record.ts")).toEqual([1]);
      expect(failing(sql, "scripts/ops/backfill.ts")).toEqual([1]);
    }
  });

  it("admits the writer, test fixtures and reads", () => {
    const write = 'const q = "INSERT' + ' INTO agent_worker_setups (label) VALUES ($1)";\n';
    expect(failing(write, "packages/db/src/setup-ratings/record.ts")).toEqual([]);
    expect(failing(write, "packages/db/tests/setup-ratings/record.test.ts")).toEqual([]);
    expect(failing('const q = "SELECT * FROM agent_worker_setups";\n', "mcp-proxy/src/rooms.ts")).toEqual([]);
  });

  it("names the writer in its message", () => {
    const message = RULES.find((rule) => rule.name === RULE)?.message ?? "";
    for (const word of ["recordWorkerSetup", "task_setup_record", "mig 667"]) {
      expect(message).toContain(word);
    }
  });
});
