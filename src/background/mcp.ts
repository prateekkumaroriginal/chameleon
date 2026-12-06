import { APP_NAME, MCP_PAGE_MESSAGE, MCP_RECONNECT_MESSAGE } from '@/config'
import { callMcpTool, MCP_INSTRUCTIONS, MCP_TOOLS } from '@/lib/mcp-tools'
import type { McpToolDeps } from '@/lib/mcp-tools'
import { createChunkAssembler, MCP_BRIDGE_PROTOCOL, MCP_HOST_NAME } from '@/lib/mcp-protocol'
import type { ExtensionToHostMessage, HostToExtensionMessage } from '@/lib/mcp-protocol'
import { getMcpSettings, MCP_SETTINGS_KEY, MCP_STATUS_KEY } from '@/lib/mcp-settings'
import type { McpStatus } from '@/lib/mcp-settings'
import type { PageRequest, PageResponse } from '@/lib/page-inspect'

const SETUP_HINT = `Download and run the setup file shown on this page. ${APP_NAME} connects automatically while this page is open.`

/** Reads the active tab of the focused window through the content script. Only http and https pages. */
export async function readActivePage(request: PageRequest): Promise<PageResponse> {
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true })
  if (tab?.id === undefined || !tab.url) return { ok: false, error: 'No browser tab is active. Ask the user to open the page in Chrome.' }
  let url: URL
  try { url = new URL(tab.url) } catch { return { ok: false, error: 'The active tab has no readable address.' } }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return { ok: false, error: `The active tab is not a website (${url.protocol}). Only http and https pages can be read. Ask the user to switch to the page.` }
  }
  try {
    const response = await chrome.tabs.sendMessage(tab.id, { type: MCP_PAGE_MESSAGE, request }, { frameId: 0 }) as PageResponse | undefined
    if (!response) return { ok: false, error: `${APP_NAME} could not read the page. Ask the user to reload the tab, then try again.` }
    // The tab may have navigated away from an http(s) page while the message was in flight.
    if (response.ok && !/^https?:/i.test(response.url)) return { ok: false, error: 'The active tab is not a website. Only http and https pages can be read.' }
    return response
  } catch {
    return { ok: false, error: `${APP_NAME} could not reach the page. Ask the user to reload the tab (pages opened before ${APP_NAME} was installed or updated need a reload), then try again.` }
  }
}

export function startMcpBridge(deps: McpToolDeps = { readPage: readActivePage }): void {
  let host: chrome.runtime.Port | null = null
  let queue: Promise<void> = Promise.resolve()

  const setStatus = (status: McpStatus) => chrome.storage.session.set({ [MCP_STATUS_KEY]: status })

  function stop() {
    const current = host
    host = null
    current?.disconnect()
  }

  // A quiet attempt keeps the current error visible instead of flashing Starting while the page polls for setup.
  async function connect(quiet = false) {
    stop()
    const settings = await getMcpSettings()
    if (!settings.enabled || !settings.token) return setStatus({ state: 'off' })
    if (!quiet) await setStatus({ state: 'starting' })
    let port: chrome.runtime.Port
    try {
      // The open native port also keeps this worker alive while MCP is enabled.
      port = chrome.runtime.connectNative(MCP_HOST_NAME)
    } catch (error) {
      return setStatus({ state: 'error', message: `${error instanceof Error ? error.message : String(error)} ${SETUP_HINT}`, setupNeeded: true })
    }
    host = port
    const assemble = createChunkAssembler()
    const post = (message: ExtensionToHostMessage) => { if (host === port) port.postMessage(message) }
    const fail = (status: Extract<McpStatus, { state: 'error' }>) => {
      if (host !== port) return
      stop()
      void setStatus(status)
    }

    port.onDisconnect.addListener(() => {
      const reason = chrome.runtime.lastError?.message ?? 'The MCP helper stopped.'
      const setupNeeded = /not found|forbidden/i.test(reason)
      fail({ state: 'error', message: setupNeeded ? `Chrome could not start the ${APP_NAME} MCP helper (${reason}) ${SETUP_HINT}` : reason, setupNeeded })
    })
    port.onMessage.addListener((raw: HostToExtensionMessage) => {
      const message = (raw.type === 'chunk' ? assemble(raw) : raw) as HostToExtensionMessage | undefined
      if (!message) return
      if (message.type === 'status') {
        if (message.protocol !== MCP_BRIDGE_PROTOCOL) {
          fail({ state: 'error', message: `The installed MCP helper does not match this version of ${APP_NAME}. ${SETUP_HINT}`, setupNeeded: true })
        } else if (message.state === 'error') fail({ state: 'error', message: message.message })
        else if (host === port) void setStatus({ state: 'running', url: message.url })
      } else if (message.type === 'call') {
        void callMcpTool(message.name, message.arguments, deps).then(result => post({ type: 'result', id: message.id, result }))
      }
    })
    post({
      type: 'start', protocol: MCP_BRIDGE_PROTOCOL, port: settings.port, token: settings.token,
      version: chrome.runtime.getManifest().version, instructions: MCP_INSTRUCTIONS, tools: MCP_TOOLS,
    })
  }

  const reconnect = (quiet = false) => {
    queue = queue.then(() => connect(quiet)).catch(error => {
      console.error('Failed to start the MCP helper.', error)
      return setStatus({ state: 'error', message: error instanceof Error ? error.message : String(error) })
    })
    return queue
  }

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && MCP_SETTINGS_KEY in changes) void reconnect()
  })
  chrome.runtime.onMessage.addListener((message, _sender, respond) => {
    if (message?.type !== MCP_RECONNECT_MESSAGE) return
    void reconnect(message.quiet === true).then(() => respond({ ok: true }))
    return true
  })
  void reconnect()
}
