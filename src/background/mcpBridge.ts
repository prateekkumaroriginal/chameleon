// Runs the MCP helper while the user has agent access turned on. Chrome starts
// the helper through native messaging; it serves MCP on localhost and sends tool
// calls back over the native port.

import {
  MCP_BRIDGE_PROTOCOL,
  MCP_HOST_NAME,
  MCP_RECONNECT_MESSAGE,
  MCP_SETTINGS_STORAGE_KEY,
} from "@/config";
import {
  createChunkAssembler,
  type ExtensionToHostMessage,
  type HostToExtensionMessage,
} from "@/mcp/protocol";
import { getMcpSettings, setMcpStatus, type McpStatus } from "@/mcp/settings";
import { callMcpTool, MCP_INSTRUCTIONS, MCP_TOOLS } from "./mcpTools";

const SETUP_HINT =
  "Download and run the setup file shown on this page. Chameleon connects automatically while this page is open.";

let host: chrome.runtime.Port | null = null;
let queue: Promise<void> = Promise.resolve();

function stop(): void {
  const current = host;
  host = null;
  current?.disconnect();
}

/** A quiet attempt keeps the current error visible while the Agents page polls for setup. */
async function connect(quiet: boolean): Promise<void> {
  stop();
  const settings = await getMcpSettings();
  if (!settings.enabled || !settings.token) return setMcpStatus({ state: "off" });
  if (!quiet) await setMcpStatus({ state: "starting" });

  // The open native port also keeps this worker alive while MCP is on.
  const port = chrome.runtime.connectNative(MCP_HOST_NAME);
  host = port;
  const assemble = createChunkAssembler();
  const post = (message: ExtensionToHostMessage) => {
    if (host === port) port.postMessage(message);
  };
  const fail = (status: Extract<McpStatus, { state: "error" }>) => {
    if (host !== port) return;
    stop();
    void setMcpStatus(status);
  };

  port.onDisconnect.addListener(() => {
    const reason = chrome.runtime.lastError?.message ?? "The MCP helper stopped.";
    const setupNeeded = /not found|forbidden/i.test(reason);
    fail({
      state: "error",
      message: setupNeeded
        ? `Chrome could not start the Chameleon MCP helper (${reason}) ${SETUP_HINT}`
        : reason,
      setupNeeded,
    });
  });
  port.onMessage.addListener((raw: HostToExtensionMessage) => {
    const message = (raw.type === "chunk" ? assemble(raw) : raw) as
      | HostToExtensionMessage
      | undefined;
    if (!message) return;
    if (message.type === "call") {
      void callMcpTool(message.name, message.arguments).then((result) =>
        post({ type: "result", id: message.id, result })
      );
    } else if (message.type === "status") {
      if (message.protocol !== MCP_BRIDGE_PROTOCOL) {
        fail({
          state: "error",
          message: `The installed MCP helper does not match this version of Chameleon. ${SETUP_HINT}`,
          setupNeeded: true,
        });
      } else if (message.state === "error") {
        fail({ state: "error", message: message.message });
      } else if (host === port) {
        void setMcpStatus({ state: "running", url: message.url });
      }
    }
  });
  post({
    type: "start",
    protocol: MCP_BRIDGE_PROTOCOL,
    port: settings.port,
    token: settings.token,
    version: chrome.runtime.getManifest().version,
    instructions: MCP_INSTRUCTIONS,
    tools: MCP_TOOLS,
  });
}

function reconnect(quiet = false): Promise<void> {
  queue = queue
    .then(() => connect(quiet))
    .catch((error) =>
      setMcpStatus({
        state: "error",
        message: error instanceof Error ? error.message : String(error),
      })
    );
  return queue;
}

export function startMcpBridge(): void {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && MCP_SETTINGS_STORAGE_KEY in changes) void reconnect();
  });
  chrome.runtime.onMessage.addListener((message, _sender, respond) => {
    if (message?.type !== MCP_RECONNECT_MESSAGE) return;
    void reconnect(message.quiet === true).then(() => respond({ ok: true }));
    return true;
  });
  void reconnect();
}
