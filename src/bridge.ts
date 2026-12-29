import { randomBytes } from 'node:crypto'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import http, { type Server } from 'node:http'
import { homedir, platform as osPlatform, tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

export interface BridgeDescriptor {
  transport: 'unix' | 'tcp'
  socketPath?: string
  port?: number
  secret: string
  pid: number
  updatedAt: number
}

export interface BridgeCredentials {
  baseUrl: string
  token: string
}

export function bridgeDescriptorPath(env: NodeJS.ProcessEnv = process.env, home: string = homedir()): string {
  const grapeHome = String(env.GRAPE_HOME || '').trim() || join(home, '.grape')
  return join(grapeHome, 'orca-bridge.json')
}

function toggleMode(target: string, mode: number): void {
  try {
    chmodSync(target, mode)
  } catch {
    // Best effort on Windows.
  }
}

/**
 * Local IPC credential bridge hosted by the Orca worker so `mcp/grape-mcp.mjs` can fetch the
 * current `{ baseUrl, token }` from Orca's encrypted secrets without writing plaintext `grape_`
 * tokens to disk.
 */
export class WorkerCredentialBridge {
  private server: Server | null = null
  private socketDir = ''
  private descriptorFile = ''
  private secret = ''

  constructor(private readonly readCreds: () => BridgeCredentials) {}

  async start(descriptorFile: string = bridgeDescriptorPath()): Promise<BridgeDescriptor> {
    await this.stop()
    this.descriptorFile = descriptorFile
    this.secret = randomBytes(24).toString('base64url')

    const server = http.createServer((req, res) => {
      const auth = String(req.headers.authorization || '')
      if (auth !== `Bearer ${this.secret}` || req.url !== '/credentials' || req.method !== 'GET') {
        res.writeHead(403, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ ok: false }))
        return
      }
      const creds = this.readCreds()
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' })
      res.end(JSON.stringify({ ok: true, baseUrl: creds.baseUrl, token: creds.token }))
    })
    this.server = server

    const isWindows = osPlatform() === 'win32'
    let descriptor: BridgeDescriptor
    if (!isWindows) {
      this.socketDir = mkdtempSync(join(tmpdir(), `grape-orca-ipc-${process.pid}-`))
      toggleMode(this.socketDir, 0o700)
      const socketPath = join(this.socketDir, 'bridge.sock')
      await new Promise<void>((resolve, reject) => {
        server.once('error', reject)
        server.listen(socketPath, () => {
          server.removeListener('error', reject)
          toggleMode(socketPath, 0o600)
          resolve()
        })
      })
      descriptor = {
        transport: 'unix',
        socketPath,
        secret: this.secret,
        pid: process.pid,
        updatedAt: Date.now()
      }
    } else {
      await new Promise<void>((resolve, reject) => {
        server.once('error', reject)
        server.listen(0, '127.0.0.1', () => {
          server.removeListener('error', reject)
          resolve()
        })
      })
      const addr = server.address()
      const port = typeof addr === 'object' && addr ? addr.port : 0
      descriptor = {
        transport: 'tcp',
        port,
        secret: this.secret,
        pid: process.pid,
        updatedAt: Date.now()
      }
    }

    const parent = dirname(this.descriptorFile)
    if (!existsSync(parent)) mkdirSync(parent, { recursive: true, mode: 0o700 })
    toggleMode(parent, 0o700)
    writeFileSync(this.descriptorFile, JSON.stringify(descriptor, null, 2), { mode: 0o600 })
    toggleMode(this.descriptorFile, 0o600)
    return descriptor
  }

  async stop(): Promise<void> {
    if (this.server) {
      const srv = this.server
      this.server = null
      await new Promise<void>((resolve) => srv.close(() => resolve()))
    }
    if (this.socketDir) {
      try {
        rmSync(this.socketDir, { recursive: true, force: true })
      } catch {
        // Ignore cleanup errors.
      }
      this.socketDir = ''
    }
    if (this.descriptorFile) {
      try {
        if (existsSync(this.descriptorFile)) rmSync(this.descriptorFile, { force: true })
      } catch {
        // Ignore cleanup errors.
      }
      this.descriptorFile = ''
    }
  }
}
