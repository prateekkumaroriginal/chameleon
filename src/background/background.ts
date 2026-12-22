// Chameleon background service worker
// CSS injection is handled by the content script registered in the manifest.
// The worker also runs the optional local MCP server.

import { startMcpBridge } from "./mcpBridge";

chrome.runtime.onInstalled.addListener(() => {
  console.log("Chameleon extension installed");
});

// Chrome only runs this worker at browser startup if something listens for it.
// Loading the script is enough: startMcpBridge() below does the work.
chrome.runtime.onStartup.addListener(() => {});

startMcpBridge();
