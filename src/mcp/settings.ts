import {
  MCP_DEFAULT_PORT,
  MCP_MAX_PORT,
  MCP_MIN_PORT,
  MCP_SETTINGS_STORAGE_KEY,
  MCP_STATUS_STORAGE_KEY,
  MCP_TOKEN_BYTES,
} from "@/config";

export interface McpSettings {
  enabled: boolean;
  port: number;
  token: string;
}

export type McpStatus =
  | { state: "off" }
  | { state: "starting" }
  | { state: "running"; url: string }
  | { state: "error"; message: string; setupNeeded?: boolean };

export function isValidMcpPort(value: unknown): value is number {
  return (
    Number.isInteger(value) &&
    (value as number) >= MCP_MIN_PORT &&
    (value as number) <= MCP_MAX_PORT
  );
}

function parseSettings(stored: unknown): McpSettings {
  const value = (stored ?? {}) as Partial<Record<keyof McpSettings, unknown>>;
  return {
    enabled: value.enabled === true,
    port: isValidMcpPort(value.port) ? value.port : MCP_DEFAULT_PORT,
    token: typeof value.token === "string" ? value.token : "",
  };
}

function parseStatus(stored: unknown): McpStatus {
  return (stored as McpStatus | undefined) ?? { state: "off" };
}

export function createMcpToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(MCP_TOKEN_BYTES));
  return btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
}

export async function getMcpSettings(): Promise<McpSettings> {
  const result = await chrome.storage.local.get(MCP_SETTINGS_STORAGE_KEY);
  return parseSettings(result[MCP_SETTINGS_STORAGE_KEY]);
}

/** Saving always leaves a token in place, so the endpoint is never unauthenticated. */
export async function updateMcpSettings(
  updates: Partial<McpSettings>
): Promise<McpSettings> {
  return navigator.locks.request(MCP_SETTINGS_STORAGE_KEY, async () => {
    const next = { ...(await getMcpSettings()), ...updates };
    if (!next.token) next.token = createMcpToken();
    await chrome.storage.local.set({ [MCP_SETTINGS_STORAGE_KEY]: next });
    return next;
  });
}

// Status lives in session storage: it describes the running browser only.
export async function getMcpStatus(): Promise<McpStatus> {
  const result = await chrome.storage.session.get(MCP_STATUS_STORAGE_KEY);
  return parseStatus(result[MCP_STATUS_STORAGE_KEY]);
}

export async function setMcpStatus(status: McpStatus): Promise<void> {
  await chrome.storage.session.set({ [MCP_STATUS_STORAGE_KEY]: status });
}

export function subscribeToMcp(
  onSettings: (settings: McpSettings) => void,
  onStatus: (status: McpStatus) => void
): () => void {
  const listener = (
    changes: Record<string, chrome.storage.StorageChange>,
    area: string
  ) => {
    if (area === "local" && MCP_SETTINGS_STORAGE_KEY in changes) {
      onSettings(parseSettings(changes[MCP_SETTINGS_STORAGE_KEY].newValue));
    }
    if (area === "session" && MCP_STATUS_STORAGE_KEY in changes) {
      onStatus(parseStatus(changes[MCP_STATUS_STORAGE_KEY].newValue));
    }
  };
  chrome.storage.onChanged.addListener(listener);
  return () => chrome.storage.onChanged.removeListener(listener);
}
