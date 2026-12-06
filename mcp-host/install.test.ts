import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { expect, test } from 'vitest'
import { installMcpHost, uninstallMcpHost } from './install.ts'
import { createMcpSetupScript, MCP_SETUP_FILE, readMcpEmbeddedSetup } from '../src/lib/mcp-protocol.ts'

const STABLE = 'a'.repeat(32)
const DEV = 'b'.repeat(32)

function setup() {
  const home = mkdtempSync(join(tmpdir(), 'chameleon-install-'))
  const hostSource = join(home, 'host.mjs')
  writeFileSync(hostSource, 'console.log("host")\n')
  mkdirSync(join(home, '.config', 'google-chrome'), { recursive: true })
  const custom = join(home, 'custom-profile')
  const options = { home, env: {}, platform: 'linux' as const, hostSource, nodePath: "/opt/node's/bin/node" }
  return { home, custom, options, cleanup: () => rmSync(home, { recursive: true, force: true }) }
}

test('install registers detected and requested browser profiles and merges extension IDs across runs', () => {
  const { home, custom, options, cleanup } = setup()
  try {
    const first = installMcpHost({ ...options, extensionIds: [STABLE] })
    const chromeManifest = join(home, '.config', 'google-chrome', 'NativeMessagingHosts', 'com.chameleon.mcp.json')
    expect(first.manifests).toEqual([chromeManifest])
    expect(existsSync(join(home, '.config', 'chromium'))).toBe(false)

    installMcpHost({ ...options, extensionIds: [DEV.toUpperCase()], browserDirs: [custom] })
    const manifest = JSON.parse(readFileSync(chromeManifest, 'utf8'))
    expect(manifest).toEqual({
      name: 'com.chameleon.mcp', description: 'Chameleon MCP server', type: 'stdio',
      path: join(home, '.local', 'share', 'chameleon-mcp', 'chameleon-mcp-host'),
      allowed_origins: [`chrome-extension://${STABLE}/`, `chrome-extension://${DEV}/`],
    })
    expect(JSON.parse(readFileSync(join(custom, 'NativeMessagingHosts', 'com.chameleon.mcp.json'), 'utf8')).allowed_origins).toEqual([`chrome-extension://${DEV}/`])

    // The wrapper survives paths with quotes and does not depend on PATH.
    expect(readFileSync(manifest.path, 'utf8')).toBe(`#!/bin/sh\nexec '/opt/node'\\''s/bin/node' '${join(home, '.local', 'share', 'chameleon-mcp', 'host.mjs')}' "$@"\n`)
    // Windows has no executable bit.
    if (process.platform !== 'win32') expect(statSync(manifest.path).mode & 0o111).toBe(0o111)
    expect(readFileSync(join(home, '.local', 'share', 'chameleon-mcp', 'host.mjs'), 'utf8')).toBe('console.log("host")\n')

    const removed = uninstallMcpHost({ ...options, browserDirs: [custom] })
    expect(removed.manifests.length).toBe(2)
    expect(existsSync(chromeManifest)).toBe(false)
    expect(existsSync(join(home, '.local', 'share', 'chameleon-mcp'))).toBe(false)
  } finally { cleanup() }
})

test('install rejects invalid extension IDs and missing browser profiles without writing files', () => {
  const { home, options, cleanup } = setup()
  try {
    expect(() => installMcpHost({ ...options, extensionIds: ['not-an-id'] })).toThrow(/Invalid: not-an-id/)
    expect(() => installMcpHost({ ...options, extensionIds: [] })).toThrow(/extension ID/)
    rmSync(join(home, '.config'), { recursive: true })
    expect(() => installMcpHost({ ...options, extensionIds: [STABLE] })).toThrow(/--browser-dir/)
    expect(existsSync(join(home, '.local'))).toBe(false)
  } finally { cleanup() }
})

test('Windows install registers the manifest path for each supported browser', () => {
  const { home, options, cleanup } = setup()
  try {
    const registry: [string, string | null][] = []
    const result = installMcpHost({ ...options, platform: 'win32', env: { LOCALAPPDATA: join(home, 'Local') }, extensionIds: [STABLE],
      registry: (key, value) => registry.push([key, value]) })
    expect(result.manifests).toEqual([join(home, 'Local', 'Chameleon', 'MCP', 'com.chameleon.mcp.json')])
    expect(registry.map(([key]) => key)).toEqual([
      'HKCU\\Software\\Google\\Chrome\\NativeMessagingHosts\\com.chameleon.mcp',
      'HKCU\\Software\\Chromium\\NativeMessagingHosts\\com.chameleon.mcp',
      'HKCU\\Software\\Microsoft\\Edge\\NativeMessagingHosts\\com.chameleon.mcp',
      'HKCU\\Software\\BraveSoftware\\Brave-Browser\\NativeMessagingHosts\\com.chameleon.mcp',
    ])
    expect(registry.every(([, value]) => value === result.manifests[0])).toBe(true)
    expect(readFileSync(result.wrapper, 'utf8')).toMatch(/^@echo off\r\n"\/opt\/node's\/bin\/node" ".*host\.mjs" %\*\r\n$/)
    expect(result.wrapper.endsWith('chameleon-mcp-host.bat')).toBe(true)
  } finally { cleanup() }
})

test('the downloaded setup file embeds the helper and extension ID under Chameleon\'s name', () => {
  expect(MCP_SETUP_FILE).toBe('chameleon-mcp-setup.mjs')
  const script = createMcpSetupScript('/* installer */', { extensionId: STABLE, host: 'console.log(1)' })
  expect(script.startsWith('globalThis.__chameleonMcpSetup = ')).toBe(true)
  const scope: Record<string, unknown> = {}
  new Function('globalThis', script.replace('/* installer */', ''))(scope)
  expect(readMcpEmbeddedSetup(scope)).toEqual({ extensionId: STABLE, host: 'console.log(1)' })
})

test('setup runs when started through a symlinked folder', { skip: process.platform === 'win32' }, () => {
  const { home, cleanup } = setup()
  try {
    const link = join(home, 'Downloads')
    symlinkSync(resolve('mcp-host'), link)
    const output = execFileSync(process.execPath, ['--experimental-strip-types', join(link, 'install.ts'), '--uninstall'],
      { env: { ...process.env, HOME: home }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
    expect(output).toMatch(/Removed the Chameleon MCP helper/)
  } finally { cleanup() }
})
