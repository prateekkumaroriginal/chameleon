// Chameleon background service worker
// CSS injection is handled by the content script registered in the manifest.
// The worker also bridges the optional local MCP server to extension storage.

import { startMcpBridge } from "./mcpBridge";

chrome.runtime.onInstalled.addListener(() => {
  console.log("Chameleon extension installed");
});

startMcpBridge();
