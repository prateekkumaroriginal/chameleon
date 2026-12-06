import { PassThrough } from 'node:stream'
import { request } from 'node:http'
import type { AddressInfo } from 'node:net'
import { expect, test } from 'vitest'
import { createMcpHttpServer } from './server.ts'
import { encodeNativeMessage, readNativeMessages } from './native-messaging.ts'
import { createChunkAssembler, splitNativeMessage } from '../src/lib/mcp-protocol.ts'
import type { HostToExtensionMessage, McpToolResult } from '../src/lib/mcp-protocol.ts'

const TOKEN = 'secret-token'
type Rpc = {
  result: { tools: { name: string }[]; protocolVersion: string; serverInfo: unknown; instructions: string }
  error: { code: number }
}

async function withServer(run: (send: (body: unknown, headers?: Record<string, string>, method?: string) => Promise<{ status: number; body: Rpc; headers: Record<string, unknown> }>, calls: unknown[]) => Promise<void>) {
  const calls: unknown[] = []
  const server = createMcpHttpServer({
    token: TOKEN, version: '1.2.3', instructions: 'Use rules.',
    tools: [{ name: 'list_rules', description: 'List', inputSchema: { type: 'object' } }],
    callTool: async (name, args): Promise<McpToolResult> => { calls.push({ name, args }); return { content: [{ type: 'text', text: 'ok' }] } },
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as AddressInfo
  const send = (body: unknown, headers: Record<string, string> = {}, method = 'POST') => new Promise<{ status: number; body: Rpc; headers: Record<string, unknown> }>((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, path: '/mcp', method, headers: {
      'content-type': 'application/json', authorization: `Bearer ${TOKEN}`, ...headers,
    } }, response => {
      let text = ''
      response.on('data', chunk => { text += chunk })
      response.on('end', () => {
        let parsed: unknown = text
        try { parsed = JSON.parse(text) } catch { /* Plain-text error. */ }
        resolve({ status: response.statusCode!, body: parsed as Rpc, headers: response.headers })
      })
    })
    req.on('error', reject)
    req.end(method === 'GET' ? undefined : typeof body === 'string' ? body : JSON.stringify(body))
  })
  try { await run(send, calls) } finally { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)) }
}

test('the endpoint rejects unauthenticated, browser, and DNS-rebound requests before reaching tools', async () => {
  await withServer(async (send, calls) => {
    const call = { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'list_rules' } }
    const missing = await send(call, { authorization: '' })
    expect(missing.status).toBe(401)
    expect(missing.headers['www-authenticate']).toBe('Bearer realm="chameleon"')
    expect((await send(call, { authorization: 'Bearer wrong' })).status).toBe(401)
    expect((await send(call, { origin: 'http://localhost:4200' })).status).toBe(403)
    expect((await send(call, { host: 'attacker.example:47822' })).status).toBe(403)
    expect((await send(call, { 'content-type': 'text/plain' })).status).toBe(415)
    expect((await send(call, {}, 'GET')).status).toBe(405)
    expect((await send(call, { 'mcp-protocol-version': '1999-01-01' })).status).toBe(400)
    expect(calls).toEqual([])
    expect((await send(call, { host: 'localhost:47822' })).status).toBe(200)
    expect(calls.length).toBe(1)
  })
})

test('JSON-RPC methods negotiate the protocol, list tools, relay calls, and acknowledge notifications', async () => {
  await withServer(async (send, calls) => {
    const init = await send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {} } })
    expect(init.body.result.serverInfo).toEqual({ name: 'chameleon', title: 'Chameleon', version: '1.2.3' })
    expect(init.body.result.protocolVersion).toBe('2025-06-18')
    expect(init.body.result.instructions).toBe('Use rules.')
    const future = await send({ jsonrpc: '2.0', id: 2, method: 'initialize', params: { protocolVersion: '2099-01-01' } })
    expect(future.body.result.protocolVersion).toBe('2025-11-25')

    const notification = await send({ jsonrpc: '2.0', method: 'notifications/initialized' })
    expect([notification.status, notification.body]).toEqual([202, ''])
    expect((await send({ jsonrpc: '2.0', id: 3, method: 'tools/list' })).body.result.tools.map(tool => tool.name)).toEqual(['list_rules'])
    const call = await send({ jsonrpc: '2.0', id: 'call', method: 'tools/call', params: { name: 'list_rules', arguments: { site: 'example.com' } } })
    expect(call.body).toEqual({ jsonrpc: '2.0', id: 'call', result: { content: [{ type: 'text', text: 'ok' }] } })
    expect(calls).toEqual([{ name: 'list_rules', args: { site: 'example.com' } }])

    expect((await send({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'nope' } })).body.error.code).toBe(-32602)
    expect((await send({ jsonrpc: '2.0', id: 5, method: 'resources/list' })).body.error.code).toBe(-32601)
    expect((await send('{bad json')).body.error.code).toBe(-32700)
    const batch = await send([{ jsonrpc: '2.0', id: 6, method: 'ping' }, { jsonrpc: '2.0', method: 'notifications/cancelled' }])
    expect(batch.body).toEqual([{ jsonrpc: '2.0', id: 6, result: {} }])
  })
})

test('native messages round-trip through framing and messages over Chrome\'s 1 MB limit are chunked', async () => {
  const css = 'é'.repeat(700_000)
  const message: HostToExtensionMessage = { type: 'call', id: 9, name: 'create_rule', arguments: { css } }
  const parts = splitNativeMessage(message, 1)
  expect(parts.length).toBeGreaterThan(1)
  for (const part of parts) expect(encodeNativeMessage(part).length).toBeLessThan(1024 * 1024)
  expect(splitNativeMessage({ type: 'call', id: 1, name: 'list_rules', arguments: {} }, 2).length).toBe(1)

  const stream = new PassThrough()
  const received: unknown[] = []
  readNativeMessages(stream, value => received.push(value))
  const bytes = Buffer.concat(parts.map(encodeNativeMessage))
  // Deliver arbitrary slices, as pipes do.
  for (let offset = 0; offset < bytes.length; offset += 65_521) stream.write(bytes.subarray(offset, offset + 65_521))
  await new Promise(resolve => setImmediate(resolve))
  const assemble = createChunkAssembler()
  const assembled = received.map(part => (part as HostToExtensionMessage).type === 'chunk'
    ? assemble(part as Extract<HostToExtensionMessage, { type: 'chunk' }>) : part).filter(Boolean)
  expect(assembled).toEqual([message])
})
