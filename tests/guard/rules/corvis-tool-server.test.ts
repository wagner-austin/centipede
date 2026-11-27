/**
 * Tests for guard/rules/corvis-tool-server.ts: corvis-tool-server-only
 * refuses an import of the SDK's server module everywhere but the file
 * that wraps it.
 */

import { describe, expect, it } from "vitest";

import { RULES } from "../../../src/guard/rules/index.js";
import { checkContent } from "../../../src/guard/runner.js";

const SDK_SERVER_MODULE = "@modelcontextprotocol/sdk/server/" + "mcp.js";
const RULE = "corvis-tool-server-only";

function ruleHits(content: string, path: string): readonly number[] {
  return checkContent(content, path, RULES)
    .filter((v) => v.rule === RULE)
    .map((v) => v.line);
}

describe("corvis-tool-server-only", () => {
  it("refuses a type import of the SDK server in a backend's tool file", () => {
    const content = `import { z } from "zod";\nimport type { McpServer } from "${SDK_SERVER_MODULE}";\n`;
    expect(ruleHits(content, "camera-mcp/src/tools/move.ts")).toEqual([2]);
  });

  it("refuses the closing line of a multi-line import, in tests and scripts too", () => {
    const content = `import {\n  McpServer,\n} from '${SDK_SERVER_MODULE}';\n`;
    expect(ruleHits(content, "google-drive/tests/tools/a.test.ts")).toEqual([3]);
    expect(ruleHits(content, "mcp-proxy/scripts/probe.ts")).toEqual([3]);
  });

  it("allows the one file that wraps the SDK server", () => {
    const content = `import { McpServer } from "${SDK_SERVER_MODULE}";\n`;
    expect(ruleHits(content, "mcp-shared/src/corvis-server.ts")).toEqual([]);
  });

  it("does not exempt a same-named file in another package", () => {
    const content = `import { McpServer } from "${SDK_SERVER_MODULE}";\n`;
    expect(ruleHits(content, "camera-mcp/src/corvis-server.ts")).toEqual([1]);
  });

  it("leaves the SDK's other modules alone", () => {
    const content = `import { Client } from "@modelcontextprotocol/sdk/client/index.js";\nimport type { ToolCallback } from "@modelcontextprotocol/sdk/server/zod-compat.js";\n`;
    expect(ruleHits(content, "mcp-proxy/src/index.ts")).toEqual([]);
  });
});
