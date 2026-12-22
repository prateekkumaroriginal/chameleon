// Chrome starts this process through native messaging when MCP is enabled in
// Chameleon. It serves MCP over HTTP and relays tool calls to the extension.
import type { Server } from "node:http";
import {
  MCP_BRIDGE_PROTOCOL,
  MCP_CALL_TIMEOUT_MS,
  MCP_HTTP_HOST,
  MCP_HTTP_PATH,
  MCP_LISTEN_ATTEMPTS,
  MCP_LISTEN_RETRY_MS,
} from "../src/config.ts";
import { splitNativeMessage } from "../src/mcp/protocol.ts";
import type {
  ExtensionToHostMessage,
  HostToExtensionMessage,
  McpToolResult,
} from "../src/mcp/protocol.ts";
import { encodeNativeMessage, readNativeMessages } from "./native-messaging.ts";
import { createMcpHttpServer } from "./server.ts";

const pending = new Map<number, (result: McpToolResult) => void>();
let nextId = 1;
let server: Server | null = null;

function send(message: HostToExtensionMessage) {
  for (const part of splitNativeMessage(message, nextId++))
    process.stdout.write(encodeNativeMessage(part));
}

function callTool(name: string, args: Record<string, unknown>): Promise<McpToolResult> {
  return new Promise((resolve) => {
    const id = nextId++;
    const timer = setTimeout(() => {
      pending.delete(id);
      resolve({
        isError: true,
        content: [
          {
            type: "text",
            text: "Chameleon did not respond in time. Check that the browser is running, then try again.",
          },
        ],
      });
    }, MCP_CALL_TIMEOUT_MS);
    pending.set(id, (result) => {
      pending.delete(id);
      clearTimeout(timer);
      resolve(result);
    });
    send({ type: "call", id, name, arguments: args });
  });
}

function start(message: Extract<ExtensionToHostMessage, { type: "start" }>) {
  if (message.protocol !== MCP_BRIDGE_PROTOCOL) {
    send({
      type: "status",
      protocol: MCP_BRIDGE_PROTOCOL,
      state: "error",
      message:
        "The installed MCP helper does not match this version of Chameleon. Download and run the setup file again.",
    });
    return;
  }
  if (server) return;
  const { port } = message;
  const http = createMcpHttpServer({ ...message, callTool });
  server = http;
  let attempts = 1;
  const listen = () => http.listen(port, MCP_HTTP_HOST);
  http.on("error", (error: NodeJS.ErrnoException) => {
    // After a restart, the previous helper may still be exiting.
    if (error.code === "EADDRINUSE" && attempts++ < MCP_LISTEN_ATTEMPTS) {
      setTimeout(listen, MCP_LISTEN_RETRY_MS);
      return;
    }
    send({
      type: "status",
      protocol: MCP_BRIDGE_PROTOCOL,
      state: "error",
      message:
        error.code === "EADDRINUSE"
          ? `Port ${port} is already in use. Choose another port.`
          : `The MCP server could not start: ${error.message}`,
    });
  });
  http.on("listening", () => {
    send({
      type: "status",
      protocol: MCP_BRIDGE_PROTOCOL,
      state: "listening",
      url: `http://${MCP_HTTP_HOST}:${port}${MCP_HTTP_PATH}`,
    });
  });
  listen();
}

readNativeMessages(process.stdin, (raw) => {
  const message = raw as ExtensionToHostMessage;
  if (message.type === "start") start(message);
  else if (message.type === "result") pending.get(message.id)?.(message.result);
});
// Chrome closes stdin when the extension disconnects or the browser exits.
process.stdin.on("end", () => process.exit(0));
