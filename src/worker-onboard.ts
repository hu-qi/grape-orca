import { Buffer } from 'node:buffer'
import { spawn } from 'node:child_process'
import { unlinkSync, writeFileSync } from 'node:fs'
import { hostname, tmpdir } from 'node:os'
import { join as joinPath } from 'node:path'
import type { HostInfo } from './host-os'
import { normalizeBaseUrl } from './grape-http'
import { serverUrlMismatch, type LocalWorkerFacts } from './local-runtime'

export const INSTALL_TOKEN_ENV = 'GRAPE_INSTALL_TOKEN'
const INSTALL_TIMEOUT_MS = 10 * 60 * 1000
const OUTPUT_TAIL_CHARS = 200_000
const DEVICE_NAME_MAX = 88
const SAFE_TOKEN = /^[A-Za-z0-9._~+/=-]{1,512}$/
const SAFE_DEVICE = /^[A-Za-z0-9._-]{1,64}$/

export function sanitizeDeviceName(raw: string): string {
  const name = String(raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')
  if (!name) return ''
  return name.slice(0, DEVICE_NAME_MAX).replace(/-+$/, '')
}

export function defaultDeviceName(host: string = hostname()): string {
  return sanitizeDeviceName(`orca-${host}`) || 'orca-worker'
}

export function resolveOnboardDeviceName(
  configuredName: string,
  localDeviceName: string,
  host: string = hostname()
): string {
  const configured = sanitizeDeviceName(configuredName)
  if (configured) return configured
  const local = String(localDeviceName ?? '').trim()
  if (local) return local
  return defaultDeviceName(host)
}

export interface ServerCredential {
  id: number
  name: string
  status: string
  device_name: string
  last_seen_at: string | null
  created_at: string
}

export interface ServerDevice {
  credential_id: number
  name: string
  device_name: string
  credential_status: string
  health: string
  last_seen_at: string | null
  worker_version: string
}

export async function mintCredential(
  cfg: { baseUrl: string; token: string; timeout?: number },
  name: string
): Promise<{ token: string; id: number; name: string }> {
  const base = normalizeBaseUrl(cfg.baseUrl)
  const timeoutMs = Math.max(5, Number(cfg.timeout ?? 30)) * 1000
  const resp = await fetch(`${base}/api/settings/runtime-credentials`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${cfg.token}`,
      'PRIVATE-TOKEN': cfg.token,
      accept: 'application/json'
    },
    body: JSON.stringify({ name, scope: 'user', repo_key: '' }),
    signal: AbortSignal.timeout(timeoutMs)
  })
  const text = await resp.text()
  let data: Record<string, unknown> = {}
  try {
    data = JSON.parse(text) as Record<string, unknown>
  } catch {
    // Use raw text fallback below.
  }
  if (!resp.ok) {
    const detail = data.detail ?? data.message ?? text
    const msg =
      typeof detail === 'object' && detail !== null
        ? String((detail as { message?: unknown }).message ?? JSON.stringify(detail))
        : String(detail)
    throw new Error(`签发凭据失败 HTTP ${resp.status}: ${msg.slice(0, 200)}`)
  }
  const rta = String(data.token ?? '')
  if (!rta) throw new Error('签发凭据成功但响应里没有 token 字段')
  return { token: rta, id: Number(data.id ?? 0), name: String(data.name ?? name) }
}

export async function listCredentials(cfg: {
  baseUrl: string
  token: string
  timeout?: number
}): Promise<ServerCredential[]> {
  const base = normalizeBaseUrl(cfg.baseUrl)
  const timeoutMs = Math.max(5, Number(cfg.timeout ?? 30)) * 1000
  const resp = await fetch(`${base}/api/settings/runtime-credentials`, {
    headers: {
      authorization: `Bearer ${cfg.token}`,
      'PRIVATE-TOKEN': cfg.token,
      accept: 'application/json'
    },
    signal: AbortSignal.timeout(timeoutMs)
  })
  if (!resp.ok) {
    const text = await resp.text().catch(() => '')
    throw new Error(`读取凭据失败 HTTP ${resp.status}: ${text.slice(0, 200)}`)
  }
  const data = (await resp.json()) as { credentials?: Array<Record<string, unknown>> }
  return (data.credentials ?? []).map((c) => ({
    id: Number(c.id ?? 0),
    name: String(c.name ?? ''),
    status: String(c.status ?? ''),
    device_name: String(c.device_name ?? ''),
    last_seen_at: c.last_seen_at ? String(c.last_seen_at) : null,
    created_at: String(c.created_at ?? '')
  }))
}

export async function listServerDevices(
  cfg: { baseUrl: string; token: string; timeout?: number },
  opts: { pageSize?: number; maxPages?: number } = {}
): Promise<ServerDevice[]> {
  const base = normalizeBaseUrl(cfg.baseUrl)
  if (!base || !cfg.token) return []
  const pageSize = Math.max(1, Number(opts.pageSize ?? 100))
  const maxPages = Math.max(1, Number(opts.maxPages ?? 20))
  const timeoutMs = Math.max(5, Number(cfg.timeout ?? 30)) * 1000
  const out: ServerDevice[] = []
  for (let page = 1; page <= maxPages; page += 1) {
    try {
      const resp = await fetch(
        `${base}/api/settings/runtime-devices?page=${page}&page_size=${pageSize}`,
        {
          headers: {
            authorization: `Bearer ${cfg.token}`,
            'PRIVATE-TOKEN': cfg.token,
            accept: 'application/json'
          },
          signal: AbortSignal.timeout(timeoutMs)
        }
      )
      if (!resp.ok) break
      const data = (await resp.json()) as { devices?: Array<Record<string, unknown>>; total?: unknown }
      const rows = Array.isArray(data.devices) ? data.devices : []
      for (const row of rows) {
        out.push({
          credential_id: Number(row.credential_id ?? 0),
          name: String(row.name ?? ''),
          device_name: String(row.device_name ?? ''),
          credential_status: String(row.credential_status ?? ''),
          health: String(row.health ?? ''),
          last_seen_at: row.last_seen_at ? String(row.last_seen_at) : null,
          worker_version: String(row.worker_version ?? '')
        })
      }
      const total = Number(data.total ?? 0)
      if (!rows.length || !Number.isFinite(total) || out.length >= total) break
    } catch {
      break
    }
  }
  return out
}

export async function revokeCredential(
  cfg: { baseUrl: string; token: string; timeout?: number },
  cid: number
): Promise<void> {
  const base = normalizeBaseUrl(cfg.baseUrl)
  const id = Number(cid)
  if (!Number.isFinite(id) || id <= 0) throw new Error(`凭据 id 非法：${String(cid)}`)
  const timeoutMs = Math.max(5, Number(cfg.timeout ?? 30)) * 1000
  const resp = await fetch(`${base}/api/settings/runtime-credentials/${id}/revoke`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${cfg.token}`,
      'PRIVATE-TOKEN': cfg.token,
      accept: 'application/json'
    },
    signal: AbortSignal.timeout(timeoutMs)
  })
  if (!resp.ok) {
    const text = await resp.text().catch(() => '')
    throw new Error(`吊销凭据失败 HTTP ${resp.status}: ${text.slice(0, 200)}`)
  }
}

export function matchCredential<T extends { name: string; status: string; device_name: string }>(
  creds: T[],
  deviceName: string
): T | null {
  const name = String(deviceName || '').trim()
  if (!name) return null
  const candidates = creds.filter((c) => c.device_name === name || c.name === name)
  if (!candidates.length) return null
  return candidates.find((c) => c.status === 'active') ?? candidates[0]
}

export interface OnboardServerState {
  credential?: ServerCredential | null
  device?: ServerDevice | null
  unknown?: boolean
}

export async function readServerState(
  cfg: { baseUrl: string; token: string; timeout?: number },
  deviceName: string
): Promise<OnboardServerState> {
  if (!cfg.baseUrl || !cfg.token) return { unknown: true }
  try {
    const [creds, devices] = await Promise.all([listCredentials(cfg), listServerDevices(cfg)])
    const name = String(deviceName || '').trim()
    return {
      credential: matchCredential(creds, name),
      device: name ? (devices.find((d) => d.device_name === name) ?? null) : null
    }
  } catch {
    return { unknown: true }
  }
}

export function decideOnboard(
  local: LocalWorkerFacts,
  server: OnboardServerState,
  opts: { baseUrl?: string } = {}
): {
  action: 'read-error' | 'server-mismatch' | 'already-connected' | 'conflict' | 'initialize'
  status: number
  message: string
} {
  if (local.readError) {
    return { action: 'read-error', status: 500, message: `设备信息读取失败：${local.readError}` }
  }
  if (local.installed && opts.baseUrl && serverUrlMismatch(local.serverUrl, opts.baseUrl)) {
    return {
      action: 'server-mismatch',
      status: 200,
      message: `本机 worker 连接的是 ${local.serverUrl || '未知环境'}，与插件配置的 ${opts.baseUrl} 不一致，将重新接入并覆盖 runtime.env。`
    }
  }
  if (server.device) {
    return { action: 'already-connected', status: 200, message: '本环境已登记该设备，无需重新接入。' }
  }
  if (server.unknown && local.installed) {
    return {
      action: 'conflict',
      status: 409,
      message: '服务端状态读取失败，本机已安装 worker，为避免重复签发凭据已阻止接入；请检查网络与 API Key。'
    }
  }
  if (server.credential && server.credential.status === 'active') {
    return {
      action: 'conflict',
      status: 409,
      message: `本环境已存在同名凭据 #${server.credential.id}（active），请先吊销或更换设备名。`
    }
  }
  return { action: 'initialize', status: 200, message: '本环境尚未登记设备。' }
}

export async function verifyDeviceOnline(
  cfg: { baseUrl: string; token: string; timeout?: number },
  credentialId: number,
  deviceName = '',
  opts: { budgetMs?: number; intervalMs?: number } = {}
): Promise<'online' | 'pending' | 'failed'> {
  const budgetMs = Math.max(0, Number(opts.budgetMs ?? 60_000))
  const intervalMs = Math.max(200, Number(opts.intervalMs ?? 3000))
  const deadline = Date.now() + budgetMs
  while (Date.now() < deadline) {
    const devices = await listServerDevices({ ...cfg, timeout: Math.min(Number(cfg.timeout ?? 30), 10) })
    const row =
      credentialId > 0
        ? devices.find((d) => d.credential_id === credentialId)
        : deviceName
          ? devices.find((d) => d.device_name === deviceName)
          : undefined
    if (row) {
      if (row.credential_status && row.credential_status !== 'active') return 'failed'
      if (row.health === 'online') return 'online'
    }
    await new Promise((r) => setTimeout(r, intervalMs))
  }
  return 'pending'
}

export async function runOnboardTransaction(deps: {
  deviceName: string
  mint: (name: string) => Promise<{ id: number; token: string; name: string }>
  install: (token: string, deviceName: string) => Promise<void>
  verify: (credentialId: number, deviceName: string) => Promise<'online' | 'pending' | 'failed'>
  revoke: (id: number) => Promise<void>
  lookup?: (name: string) => Promise<{ id: number; name: string } | null>
}): Promise<{
  ok: true
  credentialId: number
  credentialName: string
  online: boolean
  pending: boolean
}> {
  let created: { id: number; token: string; name: string } | null = null
  try {
    created = await deps.mint(deps.deviceName)
    await deps.install(created.token, deps.deviceName)
    const state = await deps.verify(created.id, deps.deviceName)
    if (state === 'failed') throw new Error(`接入校验失败：设备 ${deps.deviceName} 未能注册上线`)
    return {
      ok: true,
      credentialId: created.id,
      credentialName: created.name,
      online: state === 'online',
      pending: state === 'pending'
    }
  } catch (err) {
    if (created) {
      try {
        await deps.revoke(created.id)
      } catch {
        // Keep original error.
      }
    } else if (deps.lookup) {
      try {
        const orphan = await deps.lookup(deps.deviceName)
        if (orphan && orphan.id > 0) await deps.revoke(orphan.id)
      } catch {
        // Keep original error.
      }
    }
    throw err
  }
}

function safeDevice(device: string): string {
  const d = String(device || '').trim()
  if (d && !SAFE_DEVICE.test(d)) throw new Error('设备名含非法字符')
  return d
}

function safeToken(token: string): string {
  const t = String(token || '')
  if (!SAFE_TOKEN.test(t)) throw new Error('凭据格式含非法字符')
  return t
}

function shQuote(v: string): string {
  return `'${String(v).replace(/'/g, `'\\''`)}'`
}

function psQuote(v: string): string {
  return `'${String(v).replace(/'/g, "''")}'`
}

export function applyPipRoutingPatch(text: string): { text: string; applied: boolean } {
  const pipPatch = [
    '    if ($CommandPath -match \'pip\\.exe$\') {',
    '        $CommandPath = $CommandPath -replace \'pip\\.exe$\', \'python.exe\'',
    '        if (-not $Arguments) { $Arguments = @() }',
    '        $Arguments = @(\'-m\',\'pip\') + $Arguments',
    '    }',
    ''
  ].join('\r\n')
  for (const nl of ['\r\n', '\n']) {
    const anchor = `    )${nl}    $prevEAP = $ErrorActionPreference`
    if (!text.includes(anchor)) continue
    const replacement = `    )${nl}${pipPatch}    $prevEAP = $ErrorActionPreference`
    return { text: text.replace(anchor, () => replacement), applied: true }
  }
  return { text, applied: false }
}

function streamInstallChild(
  bin: string,
  args: string[],
  env: Record<string, string>,
  onLine?: (line: string) => void
): Promise<{ stdout: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, {
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, ...env }
    })
    let outText = ''
    let errText = ''
    let pendingOut = ''
    let pendingErr = ''
    const emit = (line: string) => {
      const t = line.trim()
      if (t) onLine?.(t)
    }
    const consume = (chunk: string, isErr: boolean) => {
      if (isErr) {
        errText = `${errText}${chunk}`.slice(-OUTPUT_TAIL_CHARS)
        pendingErr += chunk
        const parts = pendingErr.split(/\r?\n/)
        pendingErr = parts.pop() ?? ''
        for (const l of parts) emit(l)
      } else {
        outText = `${outText}${chunk}`.slice(-OUTPUT_TAIL_CHARS)
        pendingOut += chunk
        const parts = pendingOut.split(/\r?\n/)
        pendingOut = parts.pop() ?? ''
        for (const l of parts) emit(l)
      }
    }
    const timer = setTimeout(() => {
      try {
        child.kill('SIGKILL')
      } catch {
        // Already exited.
      }
    }, INSTALL_TIMEOUT_MS)
    child.stdout?.on('data', (d: Buffer) => consume(d.toString('utf8'), false))
    child.stderr?.on('data', (d: Buffer) => consume(d.toString('utf8'), true))
    child.on('error', (err) => {
      clearTimeout(timer)
      reject(err)
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      emit(pendingOut)
      emit(pendingErr)
      if (code === 0) resolve({ stdout: outText })
      else {
        const tail = (errText || outText)
          .split(/\r?\n/)
          .filter(Boolean)
          .slice(-20)
          .join('\n')
        reject(new Error(`worker 安装失败 (exit=${code ?? 'null'})${tail ? `\n${tail}` : ''}`))
      }
    })
  })
}

export async function runWorkerInstall(options: {
  baseUrl: string
  token: string
  device: string
  host: HostInfo
  onLine?: (line: string) => void
}): Promise<void> {
  const base = normalizeBaseUrl(options.baseUrl)
  const tok = safeToken(options.token)
  const dev = safeDevice(options.device)

  if (options.host.isWindows) {
    const res = await fetch(`${base}/api/runtime/install.ps1`, {
      headers: { accept: 'text/plain' },
      signal: AbortSignal.timeout(60_000)
    })
    if (!res.ok) throw new Error(`下载 install.ps1 失败 HTTP ${res.status}`)
    const patched = applyPipRoutingPatch(await res.text())
    const scriptPath = joinPath(tmpdir(), `grape-orca-install-${Date.now().toString(36)}.ps1`)
    writeFileSync(scriptPath, `\ufeff${patched.text}`, 'utf8')
    const wrapper = `& ${psQuote(scriptPath)} -Token $env:${INSTALL_TOKEN_ENV} -Server ${psQuote(base)}${
      dev ? ` -Device ${psQuote(dev)}` : ''
    }`
    try {
      await streamInstallChild(
        'powershell.exe',
        ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(wrapper, 'utf16le').toString('base64')],
        { [INSTALL_TOKEN_ENV]: tok },
        options.onLine
      )
    } finally {
      try {
        unlinkSync(scriptPath)
      } catch {
        // Ignore cleanup failure on Windows.
      }
    }
    return
  }

  const command = `curl -sSL ${shQuote(`${base}/api/runtime/install`)} | bash -s -- --token "$${INSTALL_TOKEN_ENV}" --server ${shQuote(base)}${
    dev ? ` --device ${shQuote(dev)}` : ''
  }`
  await streamInstallChild('/bin/sh', ['-c', command], { [INSTALL_TOKEN_ENV]: tok }, options.onLine)
}
