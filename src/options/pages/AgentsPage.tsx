import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { Bot, Download, Maximize2, RefreshCw } from "lucide-react";
import {
  APP_NAME,
  MCP_HELPER_PATH,
  MCP_HTTP_HOST,
  MCP_HTTP_PATH,
  MCP_INSTALLER_PATH,
  MCP_MAX_PORT,
  MCP_MIN_PORT,
  MCP_SETUP_FILE,
} from "@/config";
import { CodeBlock } from "@/components/CodeBlock";
import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { reconnectMcp, useMcp } from "@/hooks/useMcp";
import { cn } from "@/lib/utils";
import { getAgentConfigs, getAgentSetupPrompt } from "@/mcp/agentSetup";
import { createMcpSetupScript } from "@/mcp/protocol";
import {
  createMcpToken,
  isValidMcpPort,
  type McpSettings,
  type McpStatus,
} from "@/mcp/settings";

const SETUP_COMMAND = navigator.userAgent.includes("Windows")
  ? `node "$HOME\\Downloads\\${MCP_SETUP_FILE}"`
  : `node ~/Downloads/${MCP_SETUP_FILE}`;

async function readExtensionFile(path: string): Promise<string> {
  const response = await fetch(chrome.runtime.getURL(path));
  if (!response.ok) throw new Error(`${path} is missing`);
  return response.text();
}

/** Downloads the installer with the helper and this extension's ID embedded. */
async function downloadSetupFile(): Promise<void> {
  const [installer, host] = await Promise.all(
    [MCP_INSTALLER_PATH, MCP_HELPER_PATH].map(readExtensionFile)
  );
  const script = createMcpSetupScript(installer, { extensionId: chrome.runtime.id, host });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([script], { type: "text/javascript" }));
  link.download = MCP_SETUP_FILE;
  link.click();
}

export function AgentsPage() {
  const navigate = useNavigate();
  const { settings, status, update } = useMcp();
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const run = async (action: () => Promise<void>, failure: string) => {
    setError("");
    setNotice("");
    try {
      await action();
    } catch {
      setError(failure);
    }
  };
  const save = (updates: Partial<McpSettings>) =>
    run(() => update(updates), "Could not save the MCP settings. Try again.");
  const download = () =>
    run(
      downloadSetupFile,
      `This ${APP_NAME} build does not include the MCP helper. Run pnpm build, then reload the extension.`
    );

  if (!settings) return null;

  const running = status.state === "running";
  const url = running
    ? status.url
    : `http://${MCP_HTTP_HOST}:${settings.port}${MCP_HTTP_PATH}`;
  const agents = getAgentConfigs(url, settings.token);
  const prompt = getAgentSetupPrompt(url, settings.token, !running);

  const copyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(prompt);
    } catch {
      setError("Could not copy. Open View prompt, then select the text and copy it.");
      return;
    }
    if (!running) await download();
    setNotice("Prompt copied. Paste it into your agent.");
  };

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Agents"
        description="Let an AI agent, such as Claude Code, Codex, or Cursor, manage your rules and palettes"
        onBack={() => navigate("/")}
      />

      {error && <ErrorMessage message={error} />}

      <Card>
        <CardHeader>
          <CardTitle>MCP server</CardTitle>
          <CardDescription>
            Runs on this computer while Chrome is open. Changes agents make apply immediately.
          </CardDescription>
          <CardAction>
            <Switch
              aria-label="MCP server enabled"
              checked={settings.enabled}
              onCheckedChange={(enabled) => void save({ enabled })}
            />
          </CardAction>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <StatusLine status={status} />
          {/* Remount when the saved port changes, so the field shows it. */}
          <PortForm
            key={settings.port}
            port={settings.port}
            onSave={(port) => void save({ port })}
          />
        </CardContent>
      </Card>

      {settings.enabled && (
        <>
          <Card>
            <CardHeader>
              <CardTitle>Let your agent set it up</CardTitle>
              <CardDescription>
                {running
                  ? `Paste this prompt into your agent. It adds ${APP_NAME} to its own configuration.`
                  : `Paste this prompt into your agent. It runs the downloaded setup file and adds ${APP_NAME} to its own configuration. Keep this page open until it finishes. The setup file needs Node.js 20 or newer.`}
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-wrap items-center gap-3">
              <Button onClick={() => void copyPrompt()}>
                <Bot />
                {running ? "Copy prompt" : "Copy prompt and download setup file"}
              </Button>
              <Dialog>
                <DialogTrigger asChild>
                  <Button variant="outline">
                    <Maximize2 />
                    View prompt
                  </Button>
                </DialogTrigger>
                <DialogContent className="flex max-h-[calc(100dvh-4rem)] flex-col sm:max-w-3xl">
                  <DialogHeader>
                    <DialogTitle>Agent setup prompt</DialogTitle>
                    <DialogDescription>
                      Paste this into your agent.
                      {!running && " It expects the setup file in your Downloads folder."}
                    </DialogDescription>
                  </DialogHeader>
                  <CodeBlock label="agent prompt" code={prompt} className="min-h-0" />
                </DialogContent>
              </Dialog>
              <p className="text-sm text-muted-foreground" role="status">
                {notice}
              </p>
            </CardContent>
          </Card>

          <h3 className="text-sm font-medium text-muted-foreground">Or set it up yourself</h3>

          <Card>
            <CardHeader>
              <CardTitle>1. Install the helper</CardTitle>
              <CardDescription>
                Chrome can only start programs registered with it, so this is a one-time setup.
                It needs Node.js 20 or newer. Download the setup file, then run it in a
                terminal. Run it again after updating {APP_NAME}.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col items-start gap-4">
              <Button variant="outline" onClick={() => void download()}>
                <Download />
                Download setup file
              </Button>
              <CodeBlock label="setup command" code={SETUP_COMMAND} className="w-full" />
              <p className="text-sm text-muted-foreground">
                If your browser saved the file somewhere else, use that path. {APP_NAME}{" "}
                connects automatically while this page is open.
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>2. Add {APP_NAME} to your agent</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              <Tabs defaultValue={agents[0].name}>
                <TabsList aria-label="Agent">
                  {agents.map(({ name }) => (
                    <TabsTrigger key={name} value={name}>
                      {name}
                    </TabsTrigger>
                  ))}
                </TabsList>
                {agents.map(({ name, intro, config }) => (
                  <TabsContent key={name} value={name} className="flex flex-col gap-3">
                    <p className="text-sm text-muted-foreground">{intro}</p>
                    <CodeBlock label={`${name} configuration`} code={config} />
                  </TabsContent>
                ))}
              </Tabs>
              <Separator />
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-sm text-muted-foreground">
                  The access token works only on this computer. Regenerating it disconnects
                  agents using the old token.
                </p>
                <Button
                  variant="outline"
                  onClick={() => void save({ token: createMcpToken() })}
                >
                  <RefreshCw />
                  Regenerate token
                </Button>
              </div>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}

function ErrorMessage({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center gap-3 rounded-md border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive"
    >
      <span className="min-w-0 flex-1">{message}</span>
      {onRetry && (
        <Button variant="outline" size="sm" onClick={onRetry}>
          Retry
        </Button>
      )}
    </div>
  );
}

function StatusLine({ status }: { status: McpStatus }) {
  if (status.state === "error") {
    return <ErrorMessage message={status.message} onRetry={() => void reconnectMcp()} />;
  }
  return (
    <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
      <span
        className={cn(
          "size-2 rounded-full",
          status.state === "running" ? "bg-primary" : "bg-muted-foreground/40"
        )}
      />
      {status.state === "running" && `Running at ${status.url}`}
      {status.state === "starting" && "Starting…"}
      {status.state === "off" && "Off"}
    </p>
  );
}

function PortForm({ port, onSave }: { port: number; onSave: (port: number) => void }) {
  const [value, setValue] = useState(String(port));
  const next = Number(value);
  const valid = isValidMcpPort(next);

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (valid) onSave(next);
  };

  return (
    <form className="flex flex-col gap-2" onSubmit={handleSubmit}>
      <label className="text-sm font-medium" htmlFor="mcp-port">
        Port
      </label>
      <div className="flex items-center gap-3">
        <Input
          id="mcp-port"
          className="w-28"
          inputMode="numeric"
          value={value}
          aria-invalid={!valid}
          onChange={(event) => setValue(event.target.value)}
        />
        <Button type="submit" variant="outline" disabled={!valid || next === port}>
          Save port
        </Button>
        {!valid && (
          <p className="text-sm text-destructive" role="alert">
            Use a port from {MCP_MIN_PORT} to {MCP_MAX_PORT}.
          </p>
        )}
      </div>
    </form>
  );
}
