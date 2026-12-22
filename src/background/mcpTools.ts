// The MCP tools agents can call. Each schema both validates the arguments and is
// published to clients as JSON Schema.

import * as z from "zod";
import { APP_NAME, MIN_PALETTE_VARIANTS } from "@/config";
import { domainMatches, extractHostname, isValidDomainPattern } from "@/lib/domain";
import { generateId } from "@/lib/id";
import type { McpToolDefinition, McpToolResult } from "@/mcp/protocol";
import * as palettes from "@/services/paletteService";
import * as rules from "@/services/storageService";
import type { Palette } from "@/types/palette";
import type { CSSRule } from "@/types/rule";

// Extension pages forbid eval, which Zod would otherwise probe for.
z.config({ jitless: true });

export const MCP_INSTRUCTIONS = `${APP_NAME} is a Chrome extension that injects custom CSS into websites. A rule applies one stylesheet to a domain. A palette holds several CSS variants for a domain, with one active at a time. Call get_active_tab to see which site the user is looking at, and list_rules or list_palettes before changing anything. Changes apply to open tabs immediately, without a reload. Keep selectors targeted, and archive rather than delete unless the user asks for a permanent deletion.`;

const Id = z.string().describe("The item's id, from a list or create result.");
const Name = z.string().trim().min(1, "Must not be empty.");
const Domain = z
  .string()
  .trim()
  .refine(isValidDomainPattern, 'Use a hostname, "*", or "regex:<pattern>".')
  .describe(
    'Domain the CSS applies to: a hostname such as "github.com" (also matches subdomains), "*" for every site, or "regex:<pattern>" tested against the hostname case-insensitively.'
  );
const Enabled = z.boolean().describe("Whether the CSS is applied.");
const VariantName = Name.describe("Variant name, shown in the popup.");
const VariantCss = z.string().describe("CSS applied while this variant is active.");

const NoInput = z.strictObject({});
const IdInput = z.strictObject({ id: Id });
const ListInput = z.strictObject({
  domain: z
    .string()
    .optional()
    .describe("Only return items that apply to this hostname or URL."),
  includeArchived: z.boolean().default(false).describe("Also return archived items."),
});

function filterByDomain<T extends { domain: string }>(items: T[], domain?: string): T[] {
  if (!domain?.trim()) return items;
  const hostname = extractHostname(domain);
  return items.filter((item) => domainMatches(hostname, item.domain));
}

async function requireRule(id: string): Promise<CSSRule> {
  const rule = await rules.getRuleById(id);
  if (!rule) throw new Error(`No rule has id "${id}". Use list_rules to find current ids.`);
  return rule;
}

async function requirePalette(id: string): Promise<Palette> {
  const palette = await palettes.getPaletteById(id);
  if (!palette) {
    throw new Error(`No palette has id "${id}". Use list_palettes to find current ids.`);
  }
  return palette;
}

interface Tool {
  definition: McpToolDefinition;
  call: (args: unknown) => Promise<Record<string, unknown>>;
}

function defineTool<Input extends z.ZodType>(
  definition: Omit<McpToolDefinition, "inputSchema">,
  input: Input,
  run: (args: z.output<Input>) => Promise<Record<string, unknown>>
): Tool {
  const inputSchema: Record<string, unknown> = { ...z.toJSONSchema(input, { io: "input" }) };
  delete inputSchema.$schema;
  return {
    definition: { ...definition, inputSchema },
    async call(args) {
      const parsed = input.safeParse(args ?? {});
      if (!parsed.success) {
        const issues = parsed.error.issues.map(({ path, message }) =>
          path.length ? `${path.join(".")}: ${message}` : message
        );
        throw new Error(`Invalid arguments. ${issues.join(" ")}`);
      }
      return run(parsed.data);
    },
  };
}

const READ = { readOnlyHint: true, openWorldHint: false };
const CREATE = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: false,
  openWorldHint: false,
};
const MOVE = { ...CREATE, idempotentHint: true };
const OVERWRITE = { ...MOVE, destructiveHint: true };

const TOOLS: Tool[] = [
  defineTool(
    {
      name: "get_active_tab",
      title: "Get active tab",
      description:
        "Get the URL, hostname, and title of the tab the user is looking at in Chrome.",
      annotations: READ,
    },
    NoInput,
    async () => {
      const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
      if (!tab?.url) return { tab: null };
      const { hostname } = new URL(tab.url);
      return { tab: { title: tab.title ?? "", url: tab.url, hostname } };
    }
  ),
  defineTool(
    {
      name: "list_rules",
      title: "List CSS rules",
      description: "List CSS rules, optionally only those that apply to a hostname.",
      annotations: READ,
    },
    ListInput,
    async ({ domain, includeArchived }) => {
      const archived = includeArchived ? await rules.getArchivedRules() : [];
      return { rules: filterByDomain([...(await rules.getRules()), ...archived], domain) };
    }
  ),
  defineTool(
    {
      name: "get_rule",
      title: "Get CSS rule",
      description: "Get one CSS rule, including its full CSS.",
      annotations: READ,
    },
    IdInput,
    async ({ id }) => ({ rule: await requireRule(id) })
  ),
  defineTool(
    {
      name: "create_rule",
      title: "Create CSS rule",
      description:
        "Create a CSS rule. Matching open tabs restyle right away, without a reload.",
      annotations: CREATE,
    },
    z.strictObject({
      name: Name.describe("Descriptive rule name."),
      domain: Domain,
      css: z.string().describe("The CSS to inject."),
      enabled: Enabled.default(true),
    }),
    async (input) => ({ rule: await rules.saveRule(input) })
  ),
  defineTool(
    {
      name: "update_rule",
      title: "Update CSS rule",
      description:
        "Change a CSS rule's name, domain, CSS, or enabled state. Omitted fields stay as they are.",
      annotations: OVERWRITE,
    },
    z.strictObject({
      id: Id,
      name: Name.optional(),
      domain: Domain.optional(),
      css: z.string().optional().describe("Replaces the rule's whole CSS."),
      enabled: Enabled.optional(),
    }),
    async ({ id, ...updates }) => {
      await requireRule(id);
      return { rule: await rules.updateRule(id, updates) };
    }
  ),
  defineTool(
    {
      name: "archive_rule",
      title: "Archive CSS rule",
      description:
        "Move a CSS rule to the archive, which stops it applying. It can be restored.",
      annotations: MOVE,
    },
    IdInput,
    async ({ id }) => {
      await requireRule(id);
      await rules.archiveRule(id);
      return { rule: await rules.getRuleById(id) };
    }
  ),
  defineTool(
    {
      name: "restore_rule",
      title: "Restore CSS rule",
      description: "Restore an archived CSS rule. It comes back disabled.",
      annotations: MOVE,
    },
    IdInput,
    async ({ id }) => {
      // Restoring disables the rule, so leave rules that aren't archived alone.
      const rule = await requireRule(id);
      if (!rule.isArchived) throw new Error("This rule is not archived.");
      await rules.restoreRule(id);
      return { rule: await rules.getRuleById(id) };
    }
  ),
  defineTool(
    {
      name: "delete_rule",
      title: "Delete CSS rule",
      description: "Permanently delete an archived CSS rule. Archive it first.",
      annotations: OVERWRITE,
    },
    IdInput,
    async ({ id }) => {
      const rule = await requireRule(id);
      if (!rule.isArchived) throw new Error("Archive the rule before deleting it.");
      await rules.deleteRule(id);
      return { deleted: id };
    }
  ),
  defineTool(
    {
      name: "list_palettes",
      title: "List palettes",
      description:
        "List palettes: named sets of CSS variants for a domain, where one variant is active at a time.",
      annotations: READ,
    },
    ListInput,
    async ({ domain, includeArchived }) => {
      const archived = includeArchived ? await palettes.getArchivedPalettes() : [];
      return {
        palettes: filterByDomain([...(await palettes.getPalettes()), ...archived], domain),
      };
    }
  ),
  defineTool(
    {
      name: "get_palette",
      title: "Get palette",
      description: "Get one palette with all its variants.",
      annotations: READ,
    },
    IdInput,
    async ({ id }) => ({ palette: await requirePalette(id) })
  ),
  defineTool(
    {
      name: "create_palette",
      title: "Create palette",
      description: `Create a palette with at least ${MIN_PALETTE_VARIANTS} CSS variants.`,
      annotations: CREATE,
    },
    z.strictObject({
      name: Name.describe("Descriptive palette name."),
      domain: Domain,
      variants: z
        .array(z.strictObject({ name: VariantName, css: VariantCss }))
        .min(MIN_PALETTE_VARIANTS),
      activeVariantName: z
        .string()
        .trim()
        .optional()
        .describe("Name of the variant to activate. Defaults to the first."),
      enabled: Enabled.default(true),
    }),
    async ({ activeVariantName, variants: input, ...palette }) => {
      const variants = input.map((variant) => ({ ...variant, id: generateId() }));
      const active = activeVariantName
        ? variants.find((variant) => variant.name === activeVariantName)
        : variants[0];
      if (!active) throw new Error(`No variant is named "${activeVariantName}".`);
      return {
        palette: await palettes.savePalette({
          ...palette,
          variants,
          activeVariantId: active.id,
        }),
      };
    }
  ),
  defineTool(
    {
      name: "update_palette",
      title: "Update palette",
      description:
        "Change a palette's name, domain, enabled state, variants, or active variant. Omitted fields stay as they are. Passing variants replaces the whole list; include each kept variant's id.",
      annotations: OVERWRITE,
    },
    z.strictObject({
      id: Id,
      name: Name.optional(),
      domain: Domain.optional(),
      enabled: Enabled.optional(),
      variants: z
        .array(
          z.strictObject({
            id: z
              .string()
              .optional()
              .describe("Keep an existing variant's id when editing it."),
            name: VariantName,
            css: VariantCss,
          })
        )
        .min(MIN_PALETTE_VARIANTS)
        .optional(),
      activeVariantId: z.string().optional().describe("Id of the variant to activate."),
    }),
    async ({ id, variants: input, activeVariantId, ...updates }) => {
      const existing = await requirePalette(id);
      const variants = input?.map((variant) => ({
        ...variant,
        id: variant.id || generateId(),
      }));
      const final = variants ?? existing.variants;
      if (new Set(final.map((variant) => variant.id)).size !== final.length) {
        throw new Error("Variant ids must be unique.");
      }
      const has = (variantId: string | null) =>
        final.some((variant) => variant.id === variantId);
      if (activeVariantId !== undefined && !has(activeVariantId)) {
        throw new Error(`No variant has id "${activeVariantId}" in this palette.`);
      }
      // Replacing the list can drop the active variant; fall back to the first.
      const active =
        activeVariantId ??
        (variants && !has(existing.activeVariantId) ? final[0].id : undefined);
      return {
        palette: await palettes.updatePalette(id, {
          ...updates,
          ...(variants && { variants }),
          ...(active !== undefined && { activeVariantId: active }),
        }),
      };
    }
  ),
  defineTool(
    {
      name: "archive_palette",
      title: "Archive palette",
      description: "Move a palette to the archive and disable it. It can be restored.",
      annotations: MOVE,
    },
    IdInput,
    async ({ id }) => {
      await requirePalette(id);
      await palettes.archivePalette(id);
      return { palette: await palettes.getPaletteById(id) };
    }
  ),
  defineTool(
    {
      name: "restore_palette",
      title: "Restore palette",
      description: "Restore an archived palette. It comes back disabled.",
      annotations: MOVE,
    },
    IdInput,
    async ({ id }) => {
      const palette = await requirePalette(id);
      if (!palette.isArchived) throw new Error("This palette is not archived.");
      await palettes.restorePalette(id);
      return { palette: await palettes.getPaletteById(id) };
    }
  ),
  defineTool(
    {
      name: "delete_palette",
      title: "Delete palette",
      description: "Permanently delete an archived palette. Archive it first.",
      annotations: OVERWRITE,
    },
    IdInput,
    async ({ id }) => {
      const palette = await requirePalette(id);
      if (!palette.isArchived) throw new Error("Archive the palette before deleting it.");
      await palettes.deletePalette(id);
      return { deleted: id };
    }
  ),
];

export const MCP_TOOLS = TOOLS.map((tool) => tool.definition);

// Storage services rewrite whole arrays, so parallel calls would overwrite each
// other's changes. Run calls one at a time.
let queue: Promise<unknown> = Promise.resolve();

export async function callMcpTool(name: string, args: unknown): Promise<McpToolResult> {
  try {
    const tool = TOOLS.find(({ definition }) => definition.name === name);
    if (!tool) throw new Error(`Unknown tool: ${name}.`);
    const run = queue.then(() => tool.call(args));
    queue = run.catch(() => undefined);
    const result = await run;
    return {
      content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
      structuredContent: result,
    };
  } catch (error) {
    const text = error instanceof Error ? error.message : String(error);
    return { content: [{ type: "text", text }], isError: true };
  }
}
