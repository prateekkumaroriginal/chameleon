// WebSocket server the Chameleon extension connects to. The MCP tools send
// requests through it and wait for the extension's responses.

import { WebSocketServer, type WebSocket } from "ws";
import {
  MCP_BRIDGE_ALLOWED_ORIGIN_PREFIX,
  MCP_BRIDGE_CONNECT_WAIT_MS,
  MCP_BRIDGE_HOST,
  MCP_BRIDGE_PORT,
  MCP_BRIDGE_REQUEST_TIMEOUT_MS,
} from "../src/config";
import type {
  BridgeMethod,
  BridgeRequest,
  ExtensionToServerMessage,
} from "../src/mcp/protocol";

interface Pending {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

function log(message: string): void {
  // stdout carries the MCP protocol, so logs go to stderr.
  process.stderr.write(`[chameleon-mcp] ${message}\n`);
}

export class ExtensionBridge {
  private extension: WebSocket | null = null;
  private listenError: Error | null = null;
  private nextId = 1;
  private pending = new Map<number, Pending>();
  private waiters = new Set<() => void>();

  start(): void {
    const server = new WebSocketServer({
      host: MCP_BRIDGE_HOST,
      port: MCP_BRIDGE_PORT,
      // Only the extension may connect; web pages send an http(s) origin.
      verifyClient: ({ origin }: { origin?: string }) =>
        typeof origin === "string" &&
        origin.startsWith(MCP_BRIDGE_ALLOWED_ORIGIN_PREFIX),
    });

    server.on("listening", () =>
      log(`waiting for the extension on ws://${MCP_BRIDGE_HOST}:${MCP_BRIDGE_PORT}`)
    );
    server.on("error", (error) => {
      this.listenError = error;
      log(`bridge unavailable: ${error.message}`);
      this.wakeWaiters();
    });
    server.on("connection", (ws) => this.attach(ws));
  }

  private attach(ws: WebSocket): void {
    this.extension?.close();
    this.extension = ws;
    log("extension connected");
    this.wakeWaiters();

    ws.on("message", (data) => this.onMessage(data.toString()));
    ws.on("close", () => {
      if (this.extension !== ws) return;
      this.extension = null;
      log("extension disconnected");
      for (const [id, pending] of this.pending) {
        clearTimeout(pending.timer);
        pending.reject(new Error("The Chameleon extension disconnected"));
        this.pending.delete(id);
      }
    });
  }

  private onMessage(raw: string): void {
    let message: ExtensionToServerMessage;
    try {
      message = JSON.parse(raw);
    } catch {
      return;
    }
    if (message.type !== "response") return;

    const pending = this.pending.get(message.id);
    if (!pending) return;
    this.pending.delete(message.id);
    clearTimeout(pending.timer);
    if (message.ok) pending.resolve(message.result);
    else pending.reject(new Error(message.error ?? "Unknown extension error"));
  }

  private wakeWaiters(): void {
    for (const wake of this.waiters) wake();
    this.waiters.clear();
  }

  private async waitForExtension(): Promise<WebSocket> {
    if (this.extension) return this.extension;
    if (!this.listenError) {
      // The extension retries about every 30 seconds, so give it one cycle.
      await new Promise<void>((resolve) => {
        const timer = setTimeout(done, MCP_BRIDGE_CONNECT_WAIT_MS);
        function done() {
          clearTimeout(timer);
          resolve();
        }
        this.waiters.add(done);
      });
    }
    if (this.extension) return this.extension;
    if (this.listenError) {
      throw new Error(
        `Chameleon MCP could not listen on port ${MCP_BRIDGE_PORT} (${this.listenError.message}). ` +
          "Another Chameleon MCP server may already be running; stop it and restart this one."
      );
    }
    throw new Error(
      "The Chameleon extension is not connected. Open Chrome with the Chameleon extension installed and try again."
    );
  }

  async request(method: BridgeMethod, params: Record<string, unknown> = {}): Promise<unknown> {
    const ws = await this.waitForExtension();
    const id = this.nextId++;
    const message: BridgeRequest = { type: "request", id, method, params };

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`The extension did not answer "${method}" in time`));
      }, MCP_BRIDGE_REQUEST_TIMEOUT_MS);
      this.pending.set(id, { resolve, reject, timer });
      ws.send(JSON.stringify(message));
    });
  }
}
