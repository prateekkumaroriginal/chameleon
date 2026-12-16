// Chameleon MCP server: lets MCP clients (Claude Code, Claude Desktop, etc.)
// read and manage Chameleon rules and palettes through the extension.

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { APP_NAME, MCP_SERVER_NAME, MIN_PALETTE_VARIANTS } from "../src/config";
import type { BridgeMethod } from "../src/mcp/protocol";
import { ExtensionBridge } from "./bridge";

const bridge = new ExtensionBridge();
const server = new McpServer({ name: MCP_SERVER_NAME, version: "1.0.0" });

const domainPattern = z
  .string()
  .describe(
    'Domain the CSS applies to: a hostname such as "github.com" (also matches subdomains), "*" for every site, or "regex:<pattern>" tested against the hostname case-insensitively.'
  );
const id = z.string().describe("The item's id, from a list or create result.");
const domainFilter = z
  .string()
  .optional()
  .describe("Only return items that apply to this hostname or URL.");
const includeArchived = z
  .boolean()
  .optional()
  .describe("Also return archived items. Defaults to false.");
const variant = z.object({
  id: z.string().optional().describe("Keep an existing variant's id when editing it."),
  name: z.string().describe("Variant name, shown in the popup."),
  css: z.string().describe("CSS applied while this variant is active."),
});

async function call(method: BridgeMethod, params: Record<string, unknown> = {}) {
  try {
    const result = await bridge.request(method, params);
    return {
      content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }],
    };
  } catch (error) {
    return {
      isError: true,
      content: [
        { type: "text" as const, text: error instanceof Error ? error.message : String(error) },
      ],
    };
  }
}

const readOnly = { readOnlyHint: true, openWorldHint: false };
const write = { readOnlyHint: false, destructiveHint: false, openWorldHint: false };

server.registerTool(
  "get_active_tab",
  {
    title: "Get active tab",
    description: "Get the URL, hostname and title of the tab the user is looking at in Chrome.",
    annotations: readOnly,
  },
  () => call("getActiveTab")
);

server.registerTool(
  "list_rules",
  {
    title: "List CSS rules",
    description: `List ${APP_NAME} CSS rules, optionally only those that apply to a hostname.`,
    inputSchema: { domain: domainFilter, includeArchived },
    annotations: readOnly,
  },
  (args) => call("listRules", args)
);

server.registerTool(
  "get_rule",
  {
    title: "Get CSS rule",
    description: "Get one CSS rule, including its full CSS.",
    inputSchema: { id },
    annotations: readOnly,
  },
  (args) => call("getRule", args)
);

server.registerTool(
  "create_rule",
  {
    title: "Create CSS rule",
    description:
      "Create a CSS rule. Matching open tabs restyle right away, without a reload.",
    inputSchema: {
      name: z.string().describe("Descriptive rule name."),
      domain: domainPattern,
      css: z.string().describe("The CSS to inject."),
      enabled: z.boolean().optional().describe("Defaults to true."),
    },
    annotations: write,
  },
  (args) => call("createRule", args)
);

server.registerTool(
  "update_rule",
  {
    title: "Update CSS rule",
    description: "Change a CSS rule's name, domain, CSS or enabled state. Omitted fields stay as they are.",
    inputSchema: {
      id,
      name: z.string().optional(),
      domain: domainPattern.optional(),
      css: z.string().optional().describe("Replaces the rule's whole CSS."),
      enabled: z.boolean().optional(),
    },
    annotations: { ...write, idempotentHint: true },
  },
  (args) => call("updateRule", args)
);

server.registerTool(
  "archive_rule",
  {
    title: "Archive CSS rule",
    description: "Move a CSS rule to the archive, which stops it applying. It can be restored.",
    inputSchema: { id },
    annotations: { ...write, idempotentHint: true },
  },
  (args) => call("archiveRule", args)
);

server.registerTool(
  "restore_rule",
  {
    title: "Restore CSS rule",
    description: "Restore an archived CSS rule. It comes back disabled.",
    inputSchema: { id },
    annotations: { ...write, idempotentHint: true },
  },
  (args) => call("restoreRule", args)
);

server.registerTool(
  "delete_rule",
  {
    title: "Delete CSS rule",
    description: "Permanently delete an archived CSS rule. Archive it first.",
    inputSchema: { id },
    annotations: { ...write, destructiveHint: true },
  },
  (args) => call("deleteRule", args)
);

server.registerTool(
  "list_palettes",
  {
    title: "List palettes",
    description:
      "List palettes: named sets of CSS variants for a domain, where one variant is active at a time.",
    inputSchema: { domain: domainFilter, includeArchived },
    annotations: readOnly,
  },
  (args) => call("listPalettes", args)
);

server.registerTool(
  "get_palette",
  {
    title: "Get palette",
    description: "Get one palette with all its variants.",
    inputSchema: { id },
    annotations: readOnly,
  },
  (args) => call("getPalette", args)
);

server.registerTool(
  "create_palette",
  {
    title: "Create palette",
    description: "Create a palette with at least two CSS variants.",
    inputSchema: {
      name: z.string().describe("Descriptive palette name."),
      domain: domainPattern,
      variants: z.array(variant.omit({ id: true })).min(MIN_PALETTE_VARIANTS),
      activeVariantName: z
        .string()
        .optional()
        .describe("Name of the variant to activate. Defaults to the first."),
      enabled: z.boolean().optional().describe("Defaults to true."),
    },
    annotations: write,
  },
  (args) => call("createPalette", args)
);

server.registerTool(
  "update_palette",
  {
    title: "Update palette",
    description:
      "Change a palette's name, domain, enabled state, variants or active variant. Omitted fields stay as they are. Passing variants replaces the whole list; include each kept variant's id.",
    inputSchema: {
      id,
      name: z.string().optional(),
      domain: domainPattern.optional(),
      enabled: z.boolean().optional(),
      variants: z.array(variant).min(MIN_PALETTE_VARIANTS).optional(),
      activeVariantId: z.string().optional().describe("Id of the variant to activate."),
    },
    annotations: { ...write, idempotentHint: true },
  },
  (args) => call("updatePalette", args)
);

server.registerTool(
  "archive_palette",
  {
    title: "Archive palette",
    description: "Move a palette to the archive and disable it. It can be restored.",
    inputSchema: { id },
    annotations: { ...write, idempotentHint: true },
  },
  (args) => call("archivePalette", args)
);

server.registerTool(
  "restore_palette",
  {
    title: "Restore palette",
    description: "Restore an archived palette. It comes back disabled.",
    inputSchema: { id },
    annotations: { ...write, idempotentHint: true },
  },
  (args) => call("restorePalette", args)
);

server.registerTool(
  "delete_palette",
  {
    title: "Delete palette",
    description: "Permanently delete an archived palette. Archive it first.",
    inputSchema: { id },
    annotations: { ...write, destructiveHint: true },
  },
  (args) => call("deletePalette", args)
);

bridge.start();
await server.connect(new StdioServerTransport());

// Free the port as soon as the client goes away, even if it never kills us.
process.stdin.on("end", () => process.exit(0));
process.stdin.on("close", () => process.exit(0));
