import { useCallback, useEffect, useState } from "react";
import { MCP_RECONNECT_MESSAGE, MCP_SETUP_POLL_MS } from "@/config";
import {
  getMcpSettings,
  getMcpStatus,
  subscribeToMcp,
  updateMcpSettings,
  type McpSettings,
  type McpStatus,
} from "@/mcp/settings";

export function reconnectMcp(quiet = false): Promise<unknown> {
  return chrome.runtime.sendMessage({ type: MCP_RECONNECT_MESSAGE, quiet });
}

interface UseMcpReturn {
  /** Null until loaded. */
  settings: McpSettings | null;
  status: McpStatus;
  update: (updates: Partial<McpSettings>) => Promise<void>;
}

export function useMcp(): UseMcpReturn {
  const [settings, setSettings] = useState<McpSettings | null>(null);
  const [status, setStatus] = useState<McpStatus>({ state: "off" });

  useEffect(() => {
    let alive = true;
    const unsubscribe = subscribeToMcp(setSettings, setStatus);
    void Promise.all([getMcpSettings(), getMcpStatus()]).then(([nextSettings, nextStatus]) => {
      if (!alive) return;
      setSettings(nextSettings);
      setStatus(nextStatus);
      // Opening the page doesn't start the worker, so wake it if it never ran.
      if (nextSettings.enabled && nextStatus.state === "off") void reconnectMcp();
    });
    return () => {
      alive = false;
      unsubscribe();
    };
  }, []);

  // While the helper is missing, keep checking, so setup run in a terminal or by
  // an agent connects without clicking Retry.
  const setupNeeded = status.state === "error" && status.setupNeeded === true;
  useEffect(() => {
    if (!setupNeeded) return;
    const timer = setInterval(() => void reconnectMcp(true), MCP_SETUP_POLL_MS);
    return () => clearInterval(timer);
  }, [setupNeeded]);

  const update = useCallback(async (updates: Partial<McpSettings>) => {
    setSettings(await updateMcpSettings(updates));
  }, []);

  return { settings, status, update };
}
