/**
 * Tests for guard/rules/tool-response-contract.ts: tool-paging-shared
 * refuses a hand-written offset, limit, cursor or maxChars zod field in
 * source and scripts, and leaves the factories, tests and prose alone.
 */

import { describe, expect, it } from "vitest";

import { RULES } from "../../../src/guard/rules/index.js";
import { checkContent } from "../../../src/guard/runner.js";

const RULE = "tool-paging-shared";

function ruleHits(content: string, path: string): readonly number[] {
  return checkContent(content, path, RULES)
    .filter((v) => v.rule === RULE)
    .map((v) => v.line);
}

const HAND_WRITTEN = [
  "const schema = z.object({",
  "  q: z.string(),",
  "  offset: z.number().int().min(0).default(0),",
  "  limit: z.coerce.number().int().min(1).max(50).default(10),",
  "  cursor: z.string().optional(),",
  "  maxChars: z.number().int().min(1).default(4000),",
  "}).strict();",
  "",
].join("\n");

describe("tool-paging-shared", () => {
  it("refuses each hand-written paging field in a backend's tool file, by line", () => {
    expect(ruleHits(HAND_WRITTEN, "taskboard-mcp/src/tools/list.ts")).toEqual([3, 4, 5, 6]);
  });

  it("refuses the same fields in a script", () => {
    expect(ruleHits(HAND_WRITTEN, "mcp-proxy/scripts/probe.ts")).toEqual([3, 4, 5, 6]);
  });

  it("refuses the multi-line form, where the chain starts on the next line", () => {
    // How most of the 230 fields measured on 2026-10-08 were written:
    // `offset: z` ending the line, `.coerce.number()` under it. A
    // pattern that needed `z.` on the field's line read them as clean.
    const content = [
      "const schema = z.object({",
      "  offset: z",
      "    .coerce.number()",
      "    .int()",
      "    .min(0)",
      "    .default(0),",
      "  limit: z",
      "    .coerce.number()",
      "    .int()",
      "    .min(1)",
      "    .default(50),",
      "}).strict();",
      "",
    ].join("\n");
    expect(ruleHits(content, "wiki-mcp/src/tools/list-pages.ts")).toEqual([2, 7]);
  });

  it("allows the fields spread from the shared factories", () => {
    const content = [
      "const schema = z.object({",
      "  q: z.string(),",
      '  ...listPageFields({ defaultLimit: 10, rows: "tasks" }),',
      "}).strict();",
      "",
    ].join("\n");
    expect(ruleHits(content, "taskboard-mcp/src/tools/list.ts")).toEqual([]);
  });

  it("allows the one module that builds the fields", () => {
    expect(ruleHits(HAND_WRITTEN, "mcp-shared/src/tool-paging.ts")).toEqual([]);
  });

  it("does not exempt a same-named file in another package", () => {
    expect(ruleHits(HAND_WRITTEN, "camera-mcp/src/tool-paging.ts")).toEqual([3, 4, 5, 6]);
  });

  it("leaves tests alone, where the refusal itself is exercised", () => {
    expect(ruleHits(HAND_WRITTEN, "mcp-shared/tests/corvis-server.test.ts")).toEqual([]);
  });

  it("leaves a field of another name, and the words in a comment, alone", () => {
    const content = [
      "// a tool's limit: z.number() is refused elsewhere",
      "const schema = z.object({",
      "  limitless: z.number(),",
      "  max: z.number(),",
      "  limit: 5,",
      "}).strict();",
      "",
    ].join("\n");
    expect(ruleHits(content, "taskboard-mcp/src/tools/list.ts")).toEqual([]);
  });
});
