// Connects the background worker to the local Chameleon MCP server while the
// user has turned agent access on in the options page. The server listens on
// localhost; the extension is the client because extensions cannot accept
// connections. An alarm retries the connection and wakes the worker, and a
// ping keeps the worker alive while connected.

import {
  MCP_BRIDGE_HOST,
  MCP_BRIDGE_KEEPALIVE_MS,
  MCP_BRIDGE_PORT,
  MCP_BRIDGE_RECONNECT_ALARM,
  MCP_BRIDGE_RECONNECT_MINUTES,
  MCP_ENABLED_STORAGE_KEY,
} from "@/config";
import {
  isBridgeMethod,
  type BridgeResponse,
  type ExtensionToServerMessage,
} from "@/mcp/protocol";
import { handleBridgeRequest } from "./mcpHandlers";

let socket: WebSocket | null = null;
let keepAliveTimer: ReturnType<typeof setInterval> | undefined;

function send(ws: WebSocket, message: ExtensionToServerMessage): void {
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(message));
}

async function handleMessage(ws: WebSocket, data: unknown): Promise<void> {
  if (typeof data !== "string") return;

  let message: { type?: unknown; id?: unknown; method?: unknown; params?: unknown };
  try {
    message = JSON.parse(data);
  } catch {
    return;
  }
  if (message.type !== "request" || typeof message.id !== "number") return;

  const response: BridgeResponse = { type: "response", id: message.id, ok: true };
  try {
    if (!isBridgeMethod(message.method)) {
      throw new Error(`Unknown method "${String(message.method)}"`);
    }
    const params =
      typeof message.params === "object" && message.params !== null
        ? (message.params as Record<string, unknown>)
        : {};
    response.result = (await handleBridgeRequest(message.method, params)) ?? null;
  } catch (error) {
    response.ok = false;
    response.error = error instanceof Error ? error.message : String(error);
  }
  send(ws, response);
}

function connect(): void {
  if (socket && socket.readyState <= WebSocket.OPEN) return;

  const ws = new WebSocket(`ws://${MCP_BRIDGE_HOST}:${MCP_BRIDGE_PORT}`);
  socket = ws;

  ws.onopen = () => {
    clearInterval(keepAliveTimer);
    keepAliveTimer = setInterval(() => send(ws, { type: "ping" }), MCP_BRIDGE_KEEPALIVE_MS);
  };
  ws.onmessage = (event) => void handleMessage(ws, event.data);
  ws.onclose = () => {
    if (socket === ws) socket = null;
    clearInterval(keepAliveTimer);
  };
  // Errors are expected whenever no MCP server is running; onclose cleans up.
  ws.onerror = () => {};
}

function setEnabled(enabled: boolean): void {
  if (enabled) {
    chrome.alarms.create(MCP_BRIDGE_RECONNECT_ALARM, {
      periodInMinutes: MCP_BRIDGE_RECONNECT_MINUTES,
    });
    connect();
  } else {
    chrome.alarms.clear(MCP_BRIDGE_RECONNECT_ALARM);
    socket?.close();
    socket = null;
  }
}

export function startMcpBridge(): void {
  chrome.alarms.onAlarm.addListener(async (alarm) => {
    if (alarm.name !== MCP_BRIDGE_RECONNECT_ALARM) return;
    const result = await chrome.storage.local.get(MCP_ENABLED_STORAGE_KEY);
    if (result[MCP_ENABLED_STORAGE_KEY] === true) connect();
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes[MCP_ENABLED_STORAGE_KEY]) {
      setEnabled(changes[MCP_ENABLED_STORAGE_KEY].newValue === true);
    }
  });
  chrome.storage.local.get(MCP_ENABLED_STORAGE_KEY).then((result) => {
    setEnabled(result[MCP_ENABLED_STORAGE_KEY] === true);
  });
}
