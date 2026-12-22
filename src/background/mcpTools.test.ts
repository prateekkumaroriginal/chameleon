import { beforeEach, describe, expect, it, vi } from "vitest";
import { PALETTES_STORAGE_KEY, STORAGE_KEY } from "@/config";
import type { Palette } from "@/types/palette";
import type { CSSRule } from "@/types/rule";

// Minimal async chrome.storage.local, so parallel writes can interleave.
const store: Record<string, unknown> = {};
vi.stubGlobal("chrome", {
  storage: {
    local: {
      get: async (key: string) => {
        await Promise.resolve();
        return { [key]: store[key] };
      },
      set: async (items: Record<string, unknown>) => {
        await Promise.resolve();
        Object.assign(store, items);
      },
    },
  },
});

const { callMcpTool, MCP_TOOLS } = await import("./mcpTools");

const savedRules = () => (store[STORAGE_KEY] ?? []) as CSSRule[];
const variants = [
  { name: "Compact", css: "a{}" },
  { name: "Roomy", css: "b{}" },
];

async function createPalette(args: Record<string, unknown> = {}) {
  const result = await callMcpTool("create_palette", {
    name: "P",
    domain: "*",
    variants,
    ...args,
  });
  return result.structuredContent?.palette as Palette;
}

describe("callMcpTool", () => {
  beforeEach(() => {
    delete store[STORAGE_KEY];
    delete store[PALETTES_STORAGE_KEY];
  });

  it("publishes the schemas that validate arguments", () => {
    const schema = MCP_TOOLS.find((tool) => tool.name === "create_rule")!.inputSchema;
    expect(schema).toMatchObject({
      type: "object",
      required: ["name", "domain", "css"],
      additionalProperties: false,
    });
  });

  it("keeps every rule when agents create rules in parallel", async () => {
    await Promise.all(
      ["a", "b", "c"].map((name) =>
        callMcpTool("create_rule", { name, domain: "example.com", css: "" })
      )
    );
    expect(savedRules().map((rule) => rule.name).sort()).toEqual(["a", "b", "c"]);
  });

  it("rejects invalid arguments without saving, then keeps working", async () => {
    const bad = await callMcpTool("create_rule", { name: " ", domain: "regex:(", css: "" });
    expect(bad.isError).toBe(true);
    expect(bad.content[0].text).toContain("name: Must not be empty.");
    expect(bad.content[0].text).toContain("domain: Use a hostname");
    expect(savedRules()).toEqual([]);

    await callMcpTool("create_rule", { name: "ok", domain: "*", css: "" });
    expect(savedRules()).toMatchObject([{ name: "ok", enabled: true }]);
    expect((await callMcpTool("nope", {})).isError).toBe(true);
  });

  it("only changes the fields an update passes", async () => {
    await callMcpTool("create_rule", { name: "r", domain: "a.com", css: "x{}" });
    const [{ id }] = savedRules();
    await callMcpTool("update_rule", { id, enabled: false });
    expect(savedRules()).toMatchObject([
      { name: "r", domain: "a.com", css: "x{}", enabled: false },
    ]);
  });

  it("deletes only archived rules and restores only archived rules", async () => {
    await callMcpTool("create_rule", { name: "r", domain: "*", css: "" });
    const [{ id }] = savedRules();
    expect((await callMcpTool("delete_rule", { id })).isError).toBe(true);
    expect((await callMcpTool("restore_rule", { id })).isError).toBe(true);
    expect(savedRules()[0].enabled).toBe(true);

    await callMcpTool("archive_rule", { id });
    expect((await callMcpTool("list_rules", {})).structuredContent).toEqual({ rules: [] });
    await callMcpTool("delete_rule", { id });
    expect(savedRules()).toEqual([]);
  });

  it("keeps a palette's active variant valid", async () => {
    const palette = await createPalette({ activeVariantName: "Roomy" });
    const [compact, roomy] = palette.variants;
    expect(palette.activeVariantId).toBe(roomy.id);

    const { id } = palette;
    const unknown = await callMcpTool("update_palette", { id, activeVariantId: "nope" });
    expect(unknown.isError).toBe(true);

    const replaced = await callMcpTool("update_palette", {
      id,
      variants: [compact, { name: "New", css: "" }],
    });
    expect(replaced.structuredContent?.palette).toMatchObject({
      activeVariantId: compact.id,
    });
  });
});
