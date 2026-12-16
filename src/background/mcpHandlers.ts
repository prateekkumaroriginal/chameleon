// Runs bridge requests from the local MCP server against extension storage.

import type { BridgeMethod } from "@/mcp/protocol";
import type { CSSRule } from "@/types/rule";
import type { Palette, PaletteVariant } from "@/types/palette";
import { domainMatches, extractHostname, isValidDomainPattern } from "@/lib/domain";
import { generateId } from "@/lib/id";
import { MIN_PALETTE_VARIANTS } from "@/config";
import * as rules from "@/services/storageService";
import * as palettes from "@/services/paletteService";

type Params = Record<string, unknown>;

function requireString(params: Params, key: string): string {
  const value = params[key];
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(`"${key}" must be a non-empty string`);
  }
  return value;
}

function optionalString(params: Params, key: string): string | undefined {
  const value = params[key];
  if (value === undefined) return undefined;
  if (typeof value !== "string") throw new Error(`"${key}" must be a string`);
  return value;
}

function optionalBoolean(params: Params, key: string): boolean | undefined {
  const value = params[key];
  if (value === undefined) return undefined;
  if (typeof value !== "boolean") throw new Error(`"${key}" must be a boolean`);
  return value;
}

function requireDomain(domain: string): string {
  const trimmed = domain.trim();
  if (!isValidDomainPattern(trimmed)) {
    throw new Error(
      `Invalid domain pattern "${domain}". Use a hostname, "*", or "regex:<pattern>".`
    );
  }
  return trimmed;
}

function requireName(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) throw new Error("Name must not be empty");
  return trimmed;
}

function parseVariants(value: unknown): PaletteVariant[] {
  if (!Array.isArray(value)) throw new Error('"variants" must be an array');
  if (value.length < MIN_PALETTE_VARIANTS) {
    throw new Error(`A palette needs at least ${MIN_PALETTE_VARIANTS} variants`);
  }
  const variants = value.map((raw, index): PaletteVariant => {
    if (typeof raw !== "object" || raw === null) {
      throw new Error(`Variant ${index} must be an object`);
    }
    const variant = raw as Params;
    const id = optionalString(variant, "id");
    return {
      id: id || generateId(),
      name: requireName(requireString(variant, "name")),
      css: optionalString(variant, "css") ?? "",
    };
  });
  if (new Set(variants.map((v) => v.id)).size !== variants.length) {
    throw new Error("Variant ids must be unique");
  }
  return variants;
}

function filterByDomain<T extends { domain: string }>(items: T[], params: Params): T[] {
  const domain = optionalString(params, "domain");
  if (!domain?.trim()) return items;
  const hostname = extractHostname(domain);
  return items.filter((item) => domainMatches(hostname, item.domain));
}

async function requireRule(id: string): Promise<CSSRule> {
  const rule = await rules.getRuleById(id);
  if (!rule) throw new Error(`No rule with id "${id}"`);
  return rule;
}

async function requirePalette(id: string): Promise<Palette> {
  const palette = await palettes.getPaletteById(id);
  if (!palette) throw new Error(`No palette with id "${id}"`);
  return palette;
}

async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  if (!tab?.url) return null;
  let hostname = "";
  try {
    hostname = new URL(tab.url).hostname;
  } catch {
    // Non-URL tabs (e.g. chrome://newtab) keep an empty hostname.
  }
  return { title: tab.title ?? "", url: tab.url, hostname };
}

const handlers: Record<BridgeMethod, (params: Params) => Promise<unknown>> = {
  getActiveTab: () => getActiveTab(),

  async listRules(params) {
    const all = optionalBoolean(params, "includeArchived")
      ? [...(await rules.getRules()), ...(await rules.getArchivedRules())]
      : await rules.getRules();
    return filterByDomain(all, params);
  },

  getRule: (params) => requireRule(requireString(params, "id")),

  createRule(params) {
    return rules.saveRule({
      name: requireName(requireString(params, "name")),
      domain: requireDomain(requireString(params, "domain")),
      css: optionalString(params, "css") ?? "",
      enabled: optionalBoolean(params, "enabled") ?? true,
    });
  },

  async updateRule(params) {
    const id = requireString(params, "id");
    await requireRule(id);
    const name = optionalString(params, "name");
    const domain = optionalString(params, "domain");
    const css = optionalString(params, "css");
    const enabled = optionalBoolean(params, "enabled");
    return rules.updateRule(id, {
      ...(name !== undefined && { name: requireName(name) }),
      ...(domain !== undefined && { domain: requireDomain(domain) }),
      ...(css !== undefined && { css }),
      ...(enabled !== undefined && { enabled }),
    });
  },

  async archiveRule(params) {
    const id = requireString(params, "id");
    await requireRule(id);
    await rules.archiveRule(id);
    return rules.getRuleById(id);
  },

  async restoreRule(params) {
    const id = requireString(params, "id");
    await requireRule(id);
    await rules.restoreRule(id);
    return rules.getRuleById(id);
  },

  async deleteRule(params) {
    const id = requireString(params, "id");
    const rule = await requireRule(id);
    if (!rule.isArchived) throw new Error("Archive the rule before deleting it");
    await rules.deleteRule(id);
    return { deleted: id };
  },

  async listPalettes(params) {
    const all = optionalBoolean(params, "includeArchived")
      ? [...(await palettes.getPalettes()), ...(await palettes.getArchivedPalettes())]
      : await palettes.getPalettes();
    return filterByDomain(all, params);
  },

  getPalette: (params) => requirePalette(requireString(params, "id")),

  createPalette(params) {
    const variants = parseVariants(params.variants);
    const activeName = optionalString(params, "activeVariantName");
    const active = activeName
      ? variants.find((v) => v.name === activeName.trim())
      : variants[0];
    if (!active) throw new Error(`No variant named "${activeName}"`);
    return palettes.savePalette({
      name: requireName(requireString(params, "name")),
      domain: requireDomain(requireString(params, "domain")),
      enabled: optionalBoolean(params, "enabled") ?? true,
      variants,
      activeVariantId: active.id,
    });
  },

  async updatePalette(params) {
    const id = requireString(params, "id");
    const existing = await requirePalette(id);
    const name = optionalString(params, "name");
    const domain = optionalString(params, "domain");
    const enabled = optionalBoolean(params, "enabled");
    const variants =
      params.variants === undefined ? undefined : parseVariants(params.variants);
    const finalVariants = variants ?? existing.variants;

    let activeVariantId = optionalString(params, "activeVariantId");
    if (activeVariantId !== undefined) {
      if (!finalVariants.some((v) => v.id === activeVariantId)) {
        throw new Error(`No variant with id "${activeVariantId}" in this palette`);
      }
    } else if (
      variants &&
      !variants.some((v) => v.id === existing.activeVariantId)
    ) {
      activeVariantId = variants[0].id;
    }

    return palettes.updatePalette(id, {
      ...(name !== undefined && { name: requireName(name) }),
      ...(domain !== undefined && { domain: requireDomain(domain) }),
      ...(enabled !== undefined && { enabled }),
      ...(variants !== undefined && { variants }),
      ...(activeVariantId !== undefined && { activeVariantId }),
    });
  },

  async archivePalette(params) {
    const id = requireString(params, "id");
    await requirePalette(id);
    await palettes.archivePalette(id);
    return palettes.getPaletteById(id);
  },

  async restorePalette(params) {
    const id = requireString(params, "id");
    await requirePalette(id);
    await palettes.restorePalette(id);
    return palettes.getPaletteById(id);
  },

  async deletePalette(params) {
    const id = requireString(params, "id");
    const palette = await requirePalette(id);
    if (!palette.isArchived) throw new Error("Archive the palette before deleting it");
    await palettes.deletePalette(id);
    return { deleted: id };
  },
};

// Storage services rewrite whole arrays, so parallel requests would overwrite
// each other's changes. Run requests one at a time.
let queue: Promise<unknown> = Promise.resolve();

export function handleBridgeRequest(
  method: BridgeMethod,
  params: Params
): Promise<unknown> {
  const run = queue.then(() => handlers[method](params));
  queue = run.catch(() => undefined);
  return run;
}
