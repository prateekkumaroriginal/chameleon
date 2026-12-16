import { beforeEach, describe, expect, it, vi } from "vitest";
import { STORAGE_KEY } from "@/config";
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

const { handleBridgeRequest } = await import("./mcpHandlers");

describe("handleBridgeRequest", () => {
  beforeEach(() => {
    delete store[STORAGE_KEY];
  });

  it("keeps every rule when agents create rules in parallel", async () => {
    await Promise.all(
      ["a", "b", "c"].map((name) =>
        handleBridgeRequest("createRule", { name, domain: "example.com", css: "" })
      )
    );
    const saved = store[STORAGE_KEY] as CSSRule[];
    expect(saved.map((r) => r.name).sort()).toEqual(["a", "b", "c"]);
  });

  it("keeps running requests after one fails", async () => {
    await expect(
      handleBridgeRequest("createRule", { name: "bad", domain: "regex:(" })
    ).rejects.toThrow("Invalid domain");
    await handleBridgeRequest("createRule", { name: "ok", domain: "*" });
    expect((store[STORAGE_KEY] as CSSRule[]).map((r) => r.name)).toEqual(["ok"]);
  });
});
