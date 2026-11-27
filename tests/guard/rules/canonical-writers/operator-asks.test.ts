/**
 * The three rules of the operator's asks (board task 1acbf53e, A1 and A3):
 * the four tables have one writer, no code addresses a write to room
 * operator, and neither the writer nor the notifier carries a hatch.
 */

import { describe, expect, it } from "vitest";
import { RULES } from "../../../../src/guard/rules/index.js";
import { checkContent } from "../../../../src/guard/runner.js";

/**
 * The violations of one rule in a file.
 *
 * Args:
 *   rule: The rule's name.
 *   content: The file's text.
 *   path: Its path.
 *
 * Returns:
 *   The lines it fails.
 */
function failing(rule: string, content: string, path: string): readonly number[] {
  return checkContent(content, path, RULES)
    .filter((violation) => violation.rule === rule)
    .map((violation) => violation.line);
}

describe("no-direct-operator-asks" + "-mutation", () => {
  const rule = "no-direct-operator-asks" + "-mutation";

  it("fails a raw write of each table outside the writer", () => {
    for (const table of ["asks", "texts", "text_asks", "ask_misses", "ask_routes"]) {
      for (const verb of ["INSERT" + " INTO", "UPDATE", "DELETE" + " FROM"]) {
        const sql = `const q = "${verb} operator_${table} SET x = 1";\n`;
        expect(failing(rule, sql, "taskboard-mcp/src/tools/asks.ts")).toEqual([1]);
      }
    }
  });

  it("admits the writer itself and test fixtures, and reads anywhere", () => {
    const write = 'const q = "UPDATE' + ' operator_asks SET seq = 1";\n';
    expect(failing(rule, write, "packages/db/src/operator-asks/sync.ts")).toEqual([]);
    const route = 'const q = "INSERT' + ' INTO operator_ask_routes (ask_id) VALUES ($1)";\n';
    expect(failing(rule, route, "packages/db/src/operator-asks/routes.ts")).toEqual([]);
    expect(failing(rule, write, "packages/db/tests/operator-asks/sync.test.ts")).toEqual([]);
    expect(failing(rule, 'const q = "SELECT * FROM operator_asks";\n', "sms-gateway/src/notifier.ts")).toEqual([]);
  });

  it("names the writer's functions in its message", () => {
    const message = RULES.find((r) => r.name === rule)?.message ?? "";
    for (const word of ["syncOperatorAsks", "openOperatorAsk", "recordOperatorText", "runOperatorAskAudit", "routeOperatorAsks", "migs 665 and 678"]) {
      expect(message).toContain(word);
    }
  });
});

describe("operator-ask-" + "prose", () => {
  const rule = "operator-ask-" + "prose";

  it("fails a write addressed to room operator, by constant or by name", () => {
    expect(failing(rule, "post({ room: OPERATOR_ROOM, body });\n", "mcp-proxy/src/notes.ts")).toEqual([1]);
    expect(failing(rule, 'post({ room: "operator", body });\n', "scripts/notify.ts")).toEqual([1]);
    expect(failing(rule, "post({ room: 'operator', body });\n", "src/notify.ts")).toEqual([1]);
  });

  it("admits the operator's own answer, a read filtered to the room, and tests", () => {
    const write = "post({ room: OPERATOR_ROOM, body });\n";
    expect(failing(rule, write, "packages/db/src/agent-tasks/operator-answer.ts")).toEqual([]);
    expect(failing(rule, "const rows = await list({ rooms: [OPERATOR_ROOM] });\n", "src/now.ts")).toEqual([]);
    expect(failing(rule, write, "packages/db/tests/operator-asks/note.test.ts")).toEqual([]);
  });
});

describe("operator-asks-no" + "-hatch", () => {
  const rule = "operator-asks-no" + "-hatch";
  const scoped = [
    "packages/db/src/operator-asks/sync.ts",
    "src/operator-asks/audit.ts",
    "sms-gateway/src/notifier.ts",
    "sms-gateway/src/notifier-policy.ts",
  ];

  it("fails a planted hatch in the writer and the notifier", () => {
    for (const path of scoped) {
      for (const hatch of ["const cap = process" + ".env.CAP;", "const skip" + "Merge = true;", "if (force" + "Send) {}"]) {
        expect(failing(rule, `const a = 1;\n${hatch}\n`, path)).toEqual([2]);
      }
    }
  });

  it("leaves the rest of the gateway and the prose alone", () => {
    const hatch = "const skip" + "Merge = true;\n";
    expect(failing(rule, hatch, "sms-gateway/src/config.ts")).toEqual([]);
    expect(failing(rule, "/** No over" + "ride exists. */\n", scoped[0] ?? "")).toEqual([]);
  });
});
