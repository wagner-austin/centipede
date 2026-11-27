/**
 * The rule that keeps every tool on the server that requires its effect
 * (board task 706d731c).
 *
 * ``createCorvisMcpServer`` (``mcp-shared/src/corvis-server.ts``) is the
 * one server whose ``registerTool`` will not compile without a tool's
 * declared :class:`ToolEffect`. The SDK's ``McpServer`` registers a tool
 * with no declaration at all, so a register function typed against it
 * would compile a tool with no effect; this rule closes that door by
 * refusing any import of the SDK's server module except in the file
 * that wraps it. Tests are in scope too: a test that built the SDK's
 * server would test a registration production never makes.
 */

import type { GuardRule } from "../types.js";

/** The SDK module the rule refuses, assembled so this file does not match itself. */
const SDK_SERVER_MODULE = "@modelcontextprotocol/sdk/server/" + "mcp.js";

export const CORVIS_TOOL_SERVER_RULES: readonly GuardRule[] = [
  {
    name: "corvis-tool-server-only",
    pattern: new RegExp(`["']${SDK_SERVER_MODULE.replace(/[./]/g, "\\$&")}["']`),
    message:
      "Do not import the SDK's McpServer. Build the server with createCorvisMcpServer and type register functions against CorvisToolServer, both from mcp-shared: its registerTool requires the tool's ToolEffect (read, write or action), derives the MCP readOnlyHint and destructiveHint from it, and publishes it as _meta.effect, which the proxy's inventory and the SMS gateway's read set are built from. The SDK's server registers a tool that declares nothing.",
    pathScope: /(?:^|[/\\])(?:src|tests|scripts)[/\\]/,
    pathExempt: /^mcp-shared[/\\]src[/\\]corvis-server\.ts$/,
  },
];
