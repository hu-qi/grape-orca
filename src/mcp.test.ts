import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { assert, describe, test } from 'orca/testing'

const MCP_ENTRY = new URL('../mcp/grape-mcp.mjs', import.meta.url).pathname

async function rpcExchange(
  requests: Array<Record<string, unknown>>,
  envOverrides: Record<string, string> = {}
): Promise<Array<Record<string, unknown>>> {
  const cleanEnv = { ...process.env }
  delete cleanEnv.GRAPE_AUTH_FILE
  delete cleanEnv.GRAPE_SESSION_TOKEN
  delete cleanEnv.GRAPE_API_TOKEN
  delete cleanEnv.GRAPE_BASE_URL
  delete cleanEnv.GRAPE_SERVER_URL
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [MCP_ENTRY], {
      stdio: ['pipe', 'pipe', 'pipe'],
      env: { ...cleanEnv, ...envOverrides }
    })
    let out = ''
    let err = ''
    child.stdout.setEncoding('utf8')
    child.stderr.setEncoding('utf8')
    child.stdout.on('data', (c) => {
      out += c
    })
    child.stderr.on('data', (c) => {
      err += c
    })
    child.on('error', reject)
    child.on('close', (code) => {
      if (code !== 0 && code !== null) {
        reject(new Error(`grape-mcp exited ${code}: ${err}`))
        return
      }
      const lines = out
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean)
        .map((line) => JSON.parse(line) as Record<string, unknown>)
      resolve(lines)
    })
    for (const msg of requests) {
      child.stdin.write(`${JSON.stringify(msg)}\n`)
    }
    child.stdin.end()
  })
}

describe('grape-mcp stdio server', () => {
  test('responds to initialize, tools/list (46 tools), and rejects unauthenticated call cleanly', async () => {
    const emptyHome = mkdtempSync(join(tmpdir(), 'grape-mcp-test-'))
    try {
      const replies = await rpcExchange(
        [
          { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05' } },
          { jsonrpc: '2.0', id: 2, method: 'ping', params: {} },
          { jsonrpc: '2.0', id: 3, method: 'tools/list', params: {} },
          { jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'grape_list_managed_repos', arguments: {} } },
          { jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'grape_nonexistent', arguments: {} } }
        ],
        { GRAPE_HOME: emptyHome }
      )

      assert.equal(replies.length, 5)
      const byId = (id: number) => replies.find((r) => r.id === id) as Record<string, unknown>
      const init = byId(1).result as { serverInfo?: { name?: string } }
      assert.equal(init.serverInfo?.name, 'grape-orca')
      assert.deepEqual(byId(2).result, {})

      const listed = byId(3).result as { tools?: Array<{ name: string }> }
      assert.equal(listed.tools?.length, 46)
      assert.ok(listed.tools?.some((t) => t.name === 'grape_takeover_start'))

      const unauth = byId(4).result as { isError?: boolean; content?: Array<{ text?: string }> }
      assert.equal(unauth.isError, true)
      assert.match(unauth.content?.[0]?.text || '', /未配置|Grape/)

      const unknown = byId(5).result as { isError?: boolean; content?: Array<{ text?: string }> }
      assert.equal(unknown.isError, true)
      assert.match(unknown.content?.[0]?.text || '', /未知工具/)
    } finally {
      rmSync(emptyHome, { recursive: true, force: true })
    }
  })
})
