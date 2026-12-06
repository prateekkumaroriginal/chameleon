import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, Bot, Copy, Download, Maximize2, Plus, RefreshCw, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PageHeader } from "@/components/PageHeader";
import { useDesignMode } from "@/hooks/useDesignMode";
import { cn } from "@/lib/utils";
import { APP_NAME, MCP_RECONNECT_MESSAGE, MCP_SERVER_NAME } from "@/config";
import {
  createMcpToken,
  getMcpAccess,
  getMcpSettings,
  getMcpStatus,
  isValidMcpPort,
  normalizeAllowedHost,
  subscribeToMcp,
  subscribeToMcpAccess,
  updateMcpAccess,
  updateMcpSettings,
} from "@/lib/mcp-settings";
import type { McpAccess, McpSettings, McpStatus } from "@/lib/mcp-settings";
import { createMcpSetupScript, MCP_SETUP_FILE } from "@/lib/mcp-protocol";

const NOTICE_MS = 2500;

export function McpPage() {
  const navigate = useNavigate();
  const { mode } = useDesignMode();
  const [settings, setSettings] = useState<McpSettings | null>(null);
  const [access, setAccess] = useState<McpAccess | null>(null);
  const [status, setStatus] = useState<McpStatus>({ state: "off" });
  const [port, setPort] = useState("");
  const [newHost, setNewHost] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [windows, setWindows] = useState(false);
  const [promptOpen, setPromptOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => {
    let alive = true;
    void Promise.all([getMcpSettings(), getMcpStatus(), getMcpAccess()])
      .then(([nextSettings, nextStatus, nextAccess]) => {
        if (!alive) return;
        setSettings(nextSettings);
        setPort(String(nextSettings.port));
        setStatus(nextStatus);
        setAccess(nextAccess);
      })
      .catch(() => {
        if (alive) setError("Could not load MCP settings. Reopen this page to try again.");
      });
    void chrome.runtime.getPlatformInfo().then((info) => {
      if (alive) setWindows(info.os === "win");
    });
    const unsubscribe = subscribeToMcp((next) => {
      setSettings(next);
      setPort(String(next.port));
    }, setStatus);
    const unsubscribeAccess = subscribeToMcpAccess(setAccess);
    return () => {
      alive = false;
      unsubscribe();
      unsubscribeAccess();
      clearTimeout(noticeTimer.current);
    };
  }, []);

  // While the helper is missing, keep checking so setup run in a terminal (or by an agent) connects without clicking Retry.
  const setupNeeded = status.state === "error" && status.setupNeeded === true;
  useEffect(() => {
    if (!setupNeeded) return;
    const timer = setInterval(() => {
      void chrome.runtime.sendMessage({ type: MCP_RECONNECT_MESSAGE, quiet: true });
    }, 2000);
    return () => clearInterval(timer);
  }, [setupNeeded]);

  function showNotice(message: string) {
    clearTimeout(noticeTimer.current);
    setNotice(message);
    noticeTimer.current = setTimeout(() => setNotice(""), NOTICE_MS);
  }

  async function copy(value: string, done = "Copied") {
    try {
      await navigator.clipboard.writeText(value);
      showNotice(done);
      return true;
    } catch {
      setError("Could not copy. Select the text and copy it manually.");
      return false;
    }
  }

  async function update(change: Partial<McpSettings>) {
    setBusy(true);
    setError("");
    try {
      setSettings(await updateMcpSettings(change));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save MCP settings.");
    } finally {
      setBusy(false);
    }
  }

  async function changeAccess(change: Partial<McpAccess>) {
    setError("");
    try {
      setAccess(await updateMcpAccess(change));
      return true;
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save MCP settings.");
      return false;
    }
  }

  function savePort(event: FormEvent) {
    event.preventDefault();
    const value = Number(port);
    if (!isValidMcpPort(value)) {
      setError("Use a port from 1024 to 65535.");
      return;
    }
    void update({ port: value });
  }

  async function addHost(event: FormEvent) {
    event.preventDefault();
    if (!access) return;
    const host = normalizeAllowedHost(newHost);
    if (!host) {
      setError("Enter a hostname such as fonts.googleapis.com.");
      return;
    }
    if (await changeAccess({ allowedHosts: [...access.allowedHosts, host] })) setNewHost("");
  }

  const url = status.state === "running" ? status.url : `http://127.0.0.1:${settings?.port ?? ""}/mcp`;
  const authorization = `Bearer ${settings?.token ?? ""}`;
  const agents: { name: string; promptIntro?: string; intro: ReactNode; config: string }[] = [
    {
      name: "Claude Code",
      promptIntro: "If you are Claude Code, run:",
      intro: `Run this in a terminal. It adds ${APP_NAME} for all your projects.`,
      config: `claude mcp add --transport http --scope user ${MCP_SERVER_NAME} ${url} --header "Authorization: ${authorization}"`,
    },
    {
      name: "Codex",
      promptIntro: "If you are Codex, add this to ~/.codex/config.toml:",
      intro: <>Add this to <code className="font-mono">~/.codex/config.toml</code>. The Codex CLI and IDE extension both read it.</>,
      config: `[mcp_servers.${MCP_SERVER_NAME}]\nurl = "${url}"\nhttp_headers = { Authorization = "${authorization}" }`,
    },
    {
      name: "Cursor",
      promptIntro: "If you are Cursor, merge this into ~/.cursor/mcp.json:",
      intro: <>Add this to <code className="font-mono">~/.cursor/mcp.json</code>. If the file already lists servers, add <code className="font-mono">{MCP_SERVER_NAME}</code> next to them.</>,
      config: JSON.stringify({ mcpServers: { [MCP_SERVER_NAME]: { url, headers: { Authorization: authorization } } } }, null, 2),
    },
    {
      name: "Other",
      intro: "Most clients that support Streamable HTTP servers accept this. Check your client's documentation for where it goes.",
      config: JSON.stringify({ mcpServers: { [MCP_SERVER_NAME]: { type: "http", url, headers: { Authorization: authorization } } } }, null, 2),
    },
  ];
  const running = status.state === "running";
  const prompt = agentSetupPrompt({ url, authorization, install: !running, agents: agents.slice(0, 3) });
  const copyPromptLabel = running ? "Copy prompt" : "Copy prompt and download setup file";
  const setupCommand = windows ? `node "$HOME\\Downloads\\${MCP_SETUP_FILE}"` : `node ~/Downloads/${MCP_SETUP_FILE}`;

  async function copyPrompt() {
    if (!(await copy(prompt, "Prompt copied. Paste it into your agent."))) return;
    if (!running && (await downloadSetup())) showNotice("Prompt copied and setup file downloaded. Paste the prompt into your agent.");
  }

  async function downloadSetup() {
    setError("");
    try {
      const [installer, host] = await Promise.all(
        ["mcp/install.mjs", "mcp/host.mjs"].map(async (path) => {
          const response = await fetch(chrome.runtime.getURL(path));
          if (!response.ok) throw new Error();
          return response.text();
        })
      );
      const link = document.createElement("a");
      link.href = URL.createObjectURL(
        new Blob([createMcpSetupScript(installer, { extensionId: chrome.runtime.id, host })], { type: "text/javascript" })
      );
      link.download = MCP_SETUP_FILE;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
      return true;
    } catch {
      setError(`This ${APP_NAME} build does not include the MCP helper. Run pnpm build and load the dist folder.`);
      return false;
    }
  }

  const description = `Let an AI agent, such as Claude Code, Codex, or Cursor, list, create, edit and archive your rules and palettes. Changes apply immediately, just like edits made here.`;

  return (
    <div className="flex flex-col gap-6">
      {mode === "boring" ? (
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="icon" onClick={() => navigate("/")} aria-label="Back to rules">
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <h2 className="text-lg font-semibold">MCP</h2>
          <StatusBadge status={status} />
        </div>
      ) : (
        <>
          <PageHeader title="Connect an AI agent" description="Edit rules and palettes from Claude Code, Codex, or Cursor" onBack={() => navigate("/")} />
          <Separator />
        </>
      )}

      <p className="text-sm text-muted-foreground">{description}</p>

      {error && (
        <p className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive" role="alert">
          {error}
        </p>
      )}

      <Card className="gap-4">
        <CardHeader>
          <CardTitle>MCP server</CardTitle>
          <CardDescription>Runs on this computer only. Agents need the access token to connect.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <div className="flex items-center justify-between gap-4">
            <label htmlFor="mcp-enabled" className="text-sm font-medium">Enable MCP server</label>
            <Switch
              id="mcp-enabled"
              checked={settings?.enabled ?? false}
              disabled={!settings || busy}
              onCheckedChange={(enabled) => void update({ enabled })}
            />
          </div>
          <StatusLine status={status} />
          <Separator />
          <form className="flex flex-wrap items-end gap-3" onSubmit={savePort}>
            <div className="flex flex-col gap-2">
              <label htmlFor="mcp-port" className="text-sm font-medium">Port</label>
              <Input
                id="mcp-port"
                className="w-32"
                inputMode="numeric"
                value={port}
                disabled={!settings || busy}
                onChange={(event) => setPort(event.target.value)}
              />
            </div>
            <Button variant="outline" type="submit" disabled={!settings || busy || port === String(settings.port)}>
              Save port
            </Button>
          </form>
        </CardContent>
      </Card>

      <Card className="gap-4">
        <CardHeader>
          <CardTitle>Page access</CardTitle>
          <CardDescription>
            Lets agents outline the page in your active tab and read its computed styles, so they can write CSS that fits it. Agents never see what you type into forms, password or hidden fields, or scripts. Page text can contain instructions meant to mislead an agent, so turn this on only while you need it.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex items-center justify-between gap-4">
            <label htmlFor="mcp-page-access" className="text-sm font-medium">Let agents read the current page</label>
            <Switch
              id="mcp-page-access"
              checked={access?.pageAccess ?? false}
              disabled={!access}
              onCheckedChange={(pageAccess) => void changeAccess({ pageAccess })}
            />
          </div>
        </CardContent>
      </Card>

      <Card className="gap-4">
        <CardHeader>
          <CardTitle>Allowed hosts for remote CSS</CardTitle>
          <CardDescription>
            CSS that agents write can load fonts and images only from these hosts. Any other host is refused, because a remote file can track which pages you visit or leak what's on them. CSS you write yourself is never checked.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {access && access.allowedHosts.length === 0 ? (
            <p className="text-sm text-muted-foreground">No hosts allowed. Agent CSS can only use relative and data: URLs.</p>
          ) : (
            <ul className="flex flex-wrap gap-2" aria-label="Allowed hosts">
              {access?.allowedHosts.map((host) => (
                <li key={host}>
                  <Badge variant="secondary" className="gap-1 pr-1 font-mono">
                    {host}
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      className="size-5 rounded-full"
                      aria-label={`Remove ${host}`}
                      onClick={() => void changeAccess({ allowedHosts: access.allowedHosts.filter((item) => item !== host) })}
                    >
                      <X />
                    </Button>
                  </Badge>
                </li>
              ))}
            </ul>
          )}
          <form className="flex flex-wrap items-end gap-3" onSubmit={(event) => void addHost(event)}>
            <div className="flex min-w-60 flex-1 flex-col gap-2">
              <label htmlFor="mcp-new-host" className="text-sm font-medium">Add host</label>
              <Input
                id="mcp-new-host"
                className="font-mono"
                placeholder="cdn.example.com"
                value={newHost}
                disabled={!access}
                onChange={(event) => setNewHost(event.target.value)}
              />
            </div>
            <Button variant="outline" type="submit" disabled={!access || !newHost.trim()}>
              <Plus className="h-4 w-4" />
              Add
            </Button>
          </form>
        </CardContent>
      </Card>

      {settings?.enabled && (
        <>
          <Card className="gap-4">
            <CardHeader>
              <CardTitle>Let your agent set it up</CardTitle>
              <CardDescription>
                {running
                  ? `Paste this prompt into Claude Code, Codex, or Cursor. The agent adds ${APP_NAME} to its own configuration.`
                  : `Paste this prompt into Claude Code, Codex, or Cursor. The agent runs the downloaded setup file and adds ${APP_NAME} to its own configuration. Keep this page open until it finishes. The setup file needs Node.js 20 or newer.`}
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-wrap gap-3">
              <Button onClick={() => void copyPrompt()}>
                <Bot className="h-4 w-4" />
                {copyPromptLabel}
              </Button>
              <Button variant="outline" onClick={() => setPromptOpen(true)}>
                <Maximize2 className="h-4 w-4" />
                View prompt
              </Button>
            </CardContent>
          </Card>

          <Dialog open={promptOpen} onOpenChange={setPromptOpen}>
            <DialogContent className="flex h-[calc(100dvh-4rem)] flex-col sm:max-w-4xl">
              <DialogHeader>
                <DialogTitle>Agent setup prompt</DialogTitle>
                <DialogDescription>
                  Paste this into Claude Code, Codex, or Cursor.{running ? "" : " It expects the setup file in your Downloads folder."}
                </DialogDescription>
              </DialogHeader>
              <CodeBlock label="agent prompt" value={prompt} onCopy={copy} fill />
              <DialogFooter>
                <DialogClose asChild>
                  <Button variant="outline">Close</Button>
                </DialogClose>
                <Button onClick={() => void copyPrompt()}>
                  <Bot className="h-4 w-4" />
                  {copyPromptLabel}
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>

          <p className="text-sm font-medium text-muted-foreground">Or set it up yourself</p>

          <Card className="gap-4">
            <CardHeader>
              <CardTitle>1. Install the helper</CardTitle>
              <CardDescription>
                Chrome can only start programs registered with it, so this is a one-time setup. It needs Node.js 20 or newer. Download the setup file, then run it in a terminal. Run it again after updating {APP_NAME}.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col items-start gap-3">
              <Button variant="outline" onClick={() => void downloadSetup()}>
                <Download className="h-4 w-4" />
                Download setup file
              </Button>
              <CodeBlock label="setup command" value={setupCommand} onCopy={copy} />
              <p className="text-sm text-muted-foreground">
                If your browser saved the file somewhere else, use that path. {APP_NAME} connects automatically while this page is open.
              </p>
            </CardContent>
          </Card>

          <Card className="gap-4">
            <CardHeader>
              <CardTitle>2. Add {APP_NAME} to your agent</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              <Tabs defaultValue="Claude Code" className="gap-3">
                <TabsList variant="line" aria-label="Agent">
                  {agents.map((agent) => (
                    <TabsTrigger key={agent.name} value={agent.name}>{agent.name}</TabsTrigger>
                  ))}
                </TabsList>
                {agents.map((agent) => (
                  <TabsContent key={agent.name} value={agent.name} className="flex flex-col gap-3">
                    <p className="text-sm text-muted-foreground">{agent.intro}</p>
                    <CodeBlock label={`${agent.name} configuration`} value={agent.config} onCopy={copy} />
                  </TabsContent>
                ))}
              </Tabs>
              <Separator />
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="min-w-0 flex-1 text-sm text-muted-foreground">
                  The access token works only on this computer. Regenerating it disconnects agents using the old token.
                </p>
                <Button variant="outline" disabled={busy} onClick={() => void update({ token: createMcpToken() })}>
                  <RefreshCw className="h-4 w-4" />
                  Regenerate token
                </Button>
              </div>
            </CardContent>
          </Card>
        </>
      )}

      {notice && (
        <p className="fixed right-6 bottom-6 z-50 rounded-lg border bg-card px-4 py-2 text-sm shadow-lg" role="status">
          {notice}
        </p>
      )}
    </div>
  );
}

function StatusBadge({ status }: { status: McpStatus }) {
  const label = status.state === "running" ? "Running" : status.state === "starting" ? "Starting" : status.state === "error" ? "Error" : "Off";
  return <Badge variant={status.state === "error" ? "destructive" : "secondary"}>{label}</Badge>;
}

function StatusLine({ status }: { status: McpStatus }) {
  const [retrying, setRetrying] = useState(false);
  if (status.state === "error") {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive" role="alert">
        <span className="min-w-0 flex-1">{status.message}</span>
        <Button
          variant="outline"
          size="sm"
          disabled={retrying}
          onClick={() => {
            setRetrying(true);
            void chrome.runtime.sendMessage({ type: MCP_RECONNECT_MESSAGE }).finally(() => setRetrying(false));
          }}
        >
          Retry
        </Button>
      </div>
    );
  }
  const text =
    status.state === "running" ? <>Running at <code className="font-mono">{status.url}</code></> : status.state === "starting" ? "Starting…" : "Off";
  return (
    <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
      <span className={cn("size-2 rounded-full", status.state === "running" ? "bg-primary" : "bg-muted-foreground/40")} />
      {text}
    </p>
  );
}

function CodeBlock({ label, value, onCopy, fill = false }: { label: string; value: string; onCopy: (value: string) => unknown; fill?: boolean }) {
  return (
    <div className={cn("relative w-full", fill && "min-h-0 flex-1")}>
      <pre
        className={cn(
          "overflow-x-auto rounded-md border bg-muted/50 py-3 pr-12 pl-3 font-mono text-xs leading-5 whitespace-pre-wrap [overflow-wrap:anywhere]",
          fill && "h-full overflow-y-auto"
        )}
      >
        {value}
      </pre>
      <Button variant="ghost" size="icon-sm" className="absolute top-2 right-2" aria-label={`Copy ${label}`} onClick={() => void onCopy(value)}>
        <Copy />
      </Button>
    </div>
  );
}

type PromptAgent = { promptIntro?: string; config: string };

function agentSetupPrompt({ url, authorization, install, agents }: { url: string; authorization: string; install: boolean; agents: PromptAgent[] }) {
  const copyName = MCP_SETUP_FILE.replace(/\.mjs$/, " (1).mjs");
  const steps = [
    ...(install
      ? [
          `Install the ${APP_NAME} MCP helper. I just downloaded its setup file, ${MCP_SETUP_FILE}, usually into my Downloads folder. If there are several copies, such as "${copyName}", use the newest one. Run it with Node.js 20 or newer: node <path to the file>. If Node.js 20 or newer isn't installed, stop and tell me.`,
          `Wait up to a minute for the server. ${APP_NAME} starts it automatically while its MCP settings page is open. It's ready when a POST request to ${url} without a token returns HTTP 401. If it doesn't, ask me to check the ${APP_NAME} MCP page for an error.`,
        ]
      : []),
    `Add the server to your own MCP configuration so it's available in every project. Replace any existing "${MCP_SERVER_NAME}" entry and keep the other servers.
   - Name: ${MCP_SERVER_NAME}
   - Transport: Streamable HTTP
   - URL: ${url}
   - Header: Authorization: ${authorization}
${agents.map((agent) => `   ${agent.promptIntro}\n${agent.config.replace(/^/gm, "     ")}`).join("\n")}
   For any other client, use its own configuration format.`,
    `Tell me when it's done, and whether I need to restart you or start a new session before the ${APP_NAME} tools appear.`,
  ];
  return `Connect yourself to ${APP_NAME}, a Chrome extension that injects CSS into websites, through its local MCP server. Do each step yourself, and only ask me if a step fails.\n\n${steps.map((step, index) => `${index + 1}. ${step}`).join("\n\n")}`;
}
