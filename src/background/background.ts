// Chameleon background service worker
// Content scripts are registered via manifest for <all_urls> and apply CSS themselves.
// This worker runs the MCP bridge that lets local agents edit rules and palettes.
import { startMcpBridge } from "./mcp";

chrome.runtime.onInstalled.addListener(() => {
  console.log("Chameleon extension installed");
});

startMcpBridge();
