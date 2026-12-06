import * as z from 'zod/mini'
import { MCP_ACCESS_KEY, MCP_DEFAULT_ALLOWED_HOSTS, MCP_DEFAULT_PORT, MCP_SETTINGS_KEY, MCP_STATUS_KEY } from '../config.ts'

export { MCP_ACCESS_KEY, MCP_SETTINGS_KEY, MCP_STATUS_KEY }

const PortSchema = z.int().check(z.minimum(1024), z.maximum(65535))
export const McpSettingsSchema = z.object({
  enabled: z.catch(z.boolean(), false),
  port: z.catch(PortSchema, MCP_DEFAULT_PORT),
  token: z.catch(z.string(), ''),
})
export type McpSettings = z.infer<typeof McpSettingsSchema>

export const McpStatusSchema = z.discriminatedUnion('state', [
  z.object({ state: z.literal('off') }),
  z.object({ state: z.literal('starting') }),
  z.object({ state: z.literal('running'), url: z.string() }),
  z.object({ state: z.literal('error'), message: z.string(), setupNeeded: z.optional(z.boolean()) }),
])
export type McpStatus = z.infer<typeof McpStatusSchema>

export function isValidMcpPort(value: number): boolean {
  return PortSchema.safeParse(value).success
}

export function createMcpToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(24))
  return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
}

export async function getMcpSettings(): Promise<McpSettings> {
  const stored = await chrome.storage.local.get(MCP_SETTINGS_KEY)
  return McpSettingsSchema.parse(stored[MCP_SETTINGS_KEY] ?? {})
}

// Enabling always leaves a token in place, so the endpoint is never unauthenticated.
export async function updateMcpSettings(update: Partial<McpSettings>): Promise<McpSettings> {
  return navigator.locks.request(MCP_SETTINGS_KEY, async () => {
    const next = { ...await getMcpSettings(), ...update }
    if (!isValidMcpPort(next.port)) throw new Error('Use a port from 1024 to 65535.')
    if (!next.token) next.token = createMcpToken()
    await chrome.storage.local.set({ [MCP_SETTINGS_KEY]: next })
    return next
  })
}

export async function getMcpStatus(): Promise<McpStatus> {
  const stored = await chrome.storage.session.get(MCP_STATUS_KEY)
  const parsed = McpStatusSchema.safeParse(stored[MCP_STATUS_KEY])
  return parsed.success ? parsed.data : { state: 'off' }
}

export function subscribeToMcp(onSettings: (settings: McpSettings) => void, onStatus: (status: McpStatus) => void): () => void {
  const listener = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
    if (area === 'local' && MCP_SETTINGS_KEY in changes) onSettings(McpSettingsSchema.parse(changes[MCP_SETTINGS_KEY].newValue ?? {}))
    if (area === 'session' && MCP_STATUS_KEY in changes) {
      const parsed = McpStatusSchema.safeParse(changes[MCP_STATUS_KEY].newValue)
      onStatus(parsed.success ? parsed.data : { state: 'off' })
    }
  }
  chrome.storage.onChanged.addListener(listener)
  return () => chrome.storage.onChanged.removeListener(listener)
}

// What agents may do beyond editing rules and palettes. Stored apart from McpSettings so
// changing it doesn't restart the server. Only the MCP page writes it; no tool can.
export const McpAccessSchema = z.object({
  /** Lets inspect_page and get_element_styles read the active tab. */
  pageAccess: z.catch(z.boolean(), false),
  /** Hosts that agent-written CSS may load files from. */
  allowedHosts: z.catch(z.array(z.string()), [...MCP_DEFAULT_ALLOWED_HOSTS]),
})
export type McpAccess = z.infer<typeof McpAccessSchema>

const HOST_PATTERN = /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)*[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$|^\[[0-9a-f:.]+\]$/

/** Reduces a typed host or URL to a lowercase hostname, or returns null when it isn't one. */
export function normalizeAllowedHost(input: string): string | null {
  let value = input.trim().toLowerCase()
  if (!value) return null
  try {
    value = new URL(value.includes('//') ? value : `https://${value}`).hostname
  } catch {
    return null
  }
  return HOST_PATTERN.test(value) ? value : null
}

export async function getMcpAccess(): Promise<McpAccess> {
  const stored = await chrome.storage.local.get(MCP_ACCESS_KEY)
  return McpAccessSchema.parse(stored[MCP_ACCESS_KEY] ?? {})
}

export async function updateMcpAccess(update: Partial<McpAccess>): Promise<McpAccess> {
  return navigator.locks.request(MCP_ACCESS_KEY, async () => {
    const next = { ...await getMcpAccess(), ...update }
    const hosts = next.allowedHosts.map(normalizeAllowedHost)
    if (hosts.some(host => host === null)) throw new Error('Enter a hostname such as fonts.googleapis.com.')
    next.allowedHosts = [...new Set(hosts as string[])]
    await chrome.storage.local.set({ [MCP_ACCESS_KEY]: next })
    return next
  })
}

export function subscribeToMcpAccess(onAccess: (access: McpAccess) => void): () => void {
  const listener = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
    if (area === 'local' && MCP_ACCESS_KEY in changes) onAccess(McpAccessSchema.parse(changes[MCP_ACCESS_KEY].newValue ?? {}))
  }
  chrome.storage.onChanged.addListener(listener)
  return () => chrome.storage.onChanged.removeListener(listener)
}
