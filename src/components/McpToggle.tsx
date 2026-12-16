import { useEffect, useState } from "react";
import { MCP_ENABLED_STORAGE_KEY } from "@/config";
import { Switch } from "@/components/ui/switch";

/** Lets the user allow the local Chameleon MCP server to manage rules. */
export function McpToggle() {
  const [enabled, setEnabled] = useState(false);

  useEffect(() => {
    chrome.storage.local.get(MCP_ENABLED_STORAGE_KEY).then((result) => {
      setEnabled(result[MCP_ENABLED_STORAGE_KEY] === true);
    });
  }, []);

  const handleChange = (value: boolean) => {
    setEnabled(value);
    chrome.storage.local.set({ [MCP_ENABLED_STORAGE_KEY]: value });
  };

  return (
    <label
      className="flex items-center gap-2 text-sm text-muted-foreground"
      title="Let the local Chameleon MCP server read and change your rules and palettes"
    >
      <Switch size="sm" checked={enabled} onCheckedChange={handleChange} />
      Agent access (MCP)
    </label>
  );
}
