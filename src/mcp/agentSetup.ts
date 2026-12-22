// Client configurations and the copyable setup prompt shown on the Agents page.

import { APP_NAME, MCP_SERVER_NAME, MCP_SETUP_FILE } from "@/config";

export interface AgentConfig {
  name: string;
  intro: string;
  /** Introduces the configuration in the setup prompt. Left out of the prompt when absent. */
  promptIntro?: string;
  config: string;
}

export function getAgentConfigs(url: string, token: string): AgentConfig[] {
  const authorization = `Bearer ${token}`;
  const json = (server: Record<string, unknown>) =>
    JSON.stringify({ mcpServers: { [MCP_SERVER_NAME]: server } }, null, 2);
  const headers = { Authorization: authorization };
  return [
    {
      name: "Claude Code",
      intro: `Run this in a terminal. It adds ${APP_NAME} for all your projects.`,
      promptIntro: "If you are Claude Code, run:",
      config: `claude mcp add --transport http --scope user ${MCP_SERVER_NAME} ${url} --header "Authorization: ${authorization}"`,
    },
    {
      name: "Codex",
      intro: "Add this to ~/.codex/config.toml. The Codex CLI and IDE extension both read it.",
      promptIntro: "If you are Codex, add this to ~/.codex/config.toml:",
      config: `[mcp_servers.${MCP_SERVER_NAME}]\nurl = "${url}"\nhttp_headers = { Authorization = "${authorization}" }`,
    },
    {
      name: "Cursor",
      intro: `Add this to ~/.cursor/mcp.json. If the file already lists servers, add ${MCP_SERVER_NAME} next to them.`,
      promptIntro: "If you are Cursor, merge this into ~/.cursor/mcp.json:",
      config: json({ url, headers }),
    },
    {
      name: "Other",
      intro:
        "Most clients that support Streamable HTTP servers accept this. Check your client's documentation for where it goes.",
      config: json({ type: "http", url, headers }),
    },
  ];
}

export function getAgentSetupPrompt(url: string, token: string, install: boolean): string {
  const configs = getAgentConfigs(url, token)
    .filter((agent) => agent.promptIntro)
    .map((agent) => `   ${agent.promptIntro}\n${agent.config.replace(/^/gm, "     ")}`)
    .join("\n");
  const copyName = MCP_SETUP_FILE.replace(".mjs", " (1).mjs");
  const steps = [
    ...(install
      ? [
          `Install the ${APP_NAME} MCP helper. I just downloaded its setup file, ${MCP_SETUP_FILE}, usually into my Downloads folder. If there are several copies, such as "${copyName}", use the newest one. Run it with Node.js 20 or newer: node <path to the file>. If Node.js 20 or newer isn't installed, stop and tell me.`,
          `Wait up to a minute for the server. ${APP_NAME} starts it automatically while its Agents page is open. It's ready when a POST request to ${url} with the headers Content-Type: application/json and Authorization: Bearer ${token}, and the body {"jsonrpc":"2.0","id":1,"method":"ping"}, returns HTTP 200. If it doesn't, stop and ask me to check the Agents page for an error.`,
        ]
      : []),
    `Add the server to your own MCP configuration so it's available in every project. Replace any existing "${MCP_SERVER_NAME}" entry and keep the other servers.
   - Name: ${MCP_SERVER_NAME}
   - Transport: Streamable HTTP
   - URL: ${url}
   - Header: Authorization: Bearer ${token}
${configs}
   For any other client, use its own configuration format.`,
    `Tell me when it's done, and whether I need to restart you or start a new session before the ${APP_NAME} tools appear.`,
  ];
  return `Connect yourself to ${APP_NAME}, a Chrome extension that injects custom CSS into websites, through its local MCP server. Do each step yourself, and only ask me if a step fails.\n\n${steps
    .map((step, index) => `${index + 1}. ${step}`)
    .join("\n\n")}`;
}
