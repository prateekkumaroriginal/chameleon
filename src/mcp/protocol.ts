// Messages exchanged between the local MCP server and the extension's
// background worker. Kept free of chrome/DOM/Node APIs so both sides can import it.

export const BRIDGE_METHODS = [
  "getActiveTab",
  "listRules",
  "getRule",
  "createRule",
  "updateRule",
  "archiveRule",
  "restoreRule",
  "deleteRule",
  "listPalettes",
  "getPalette",
  "createPalette",
  "updatePalette",
  "archivePalette",
  "restorePalette",
  "deletePalette",
] as const;

export type BridgeMethod = (typeof BRIDGE_METHODS)[number];

export interface BridgeRequest {
  type: "request";
  id: number;
  method: BridgeMethod;
  params: Record<string, unknown>;
}

export interface BridgeResponse {
  type: "response";
  id: number;
  ok: boolean;
  result?: unknown;
  error?: string;
}

export interface BridgePing {
  type: "ping";
}

export type ExtensionToServerMessage = BridgeResponse | BridgePing;
export type ServerToExtensionMessage = BridgeRequest;

export function isBridgeMethod(value: unknown): value is BridgeMethod {
  return (
    typeof value === "string" &&
    (BRIDGE_METHODS as readonly string[]).includes(value)
  );
}
