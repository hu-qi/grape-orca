import { spawn, spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { homedir, platform as osPlatform } from 'node:os'
import { join, posix as pathPosix, win32 as pathWin32 } from 'node:path'
import { parseServerTimeMs } from './focus'
import { redactSensitiveText } from './repo-diagnostics'
import type { WorkerStateId } from './protocol'

export const PYTHON_MIN_MINOR = 10
export const AUTO_START_THROTTLE_MS = 5 * 60 * 1000

export interface CommandResult {
  ok: boolean
  status: number | null
  stdout: string
  stderr: string
  error: string
  missing: boolean
}

export type ProbeFn = (bin: string, args: readonly string[], timeoutMs?: number) => CommandResult

export function commandWrapper(
  bin: string,
  platform: NodeJS.Platform = osPlatform(),
  env: NodeJS.ProcessEnv = process.env
): { bin: string; args: string[] } {
  const name = String(bin || '')
  if (platform !== 'win32' || !/\.(cmd|bat)$/i.test(name)) return { bin: name, args: [] }
  const comspec =
    String(env.ComSpec || env.COMSPEC || '').trim() ||
    pathWin32.join(String(env.SystemRoot || 'C:\\Windows'), 'System32', 'cmd.exe')
  return { bin: comspec, args: ['/c', name] }
}

export function runLocal(bin: string, args: readonly string[], timeoutMs = 5000): CommandResult {
  const wrapper = commandWrapper(bin, osPlatform())
  const r = spawnSync(wrapper.bin, [...wrapper.args, ...args], {
    encoding: 'utf8',
    timeout: timeoutMs,
    windowsHide: true,
    shell: false
  })
  const err = r.error as (Error & { code?: string }) | undefined
  return {
    ok: r.status === 0 && !err,
    status: typeof r.status === 'number' ? r.status : null,
    stdout: String(r.stdout ?? ''),
    stderr: String(r.stderr ?? ''),
    error: err ? String(err.message) : '',
    missing: err?.code === 'ENOENT'
  }
}

export function pythonLaunchers(platform: NodeJS.Platform = osPlatform()): string[] {
  return platform === 'win32' ? ['py', 'python', 'python3'] : ['python3', 'python']
}

export function parsePythonVersion(raw: string): { major: number; minor: number; micro: number } | null {
  const m = /(\d+)\.(\d+)(?:\.(\d+))?/.exec(String(raw || ''))
  if (!m) return null
  return { major: Number(m[1]), minor: Number(m[2]), micro: Number(m[3] ?? 0) }
}

export interface PythonProbe {
  bin: string
  version: string
  ok: boolean
}

export function findPython(
  platform: NodeJS.Platform = osPlatform(),
  probe: ProbeFn = runLocal
): PythonProbe | null {
  let best: (PythonProbe & { score: number }) | null = null
  for (const bin of pythonLaunchers(platform)) {
    const r = probe(bin, ['--version'])
    if (!r.ok) continue
    const v = parsePythonVersion(`${r.stdout}\n${r.stderr}`)
    if (!v) continue
    const ok = v.major > 3 || (v.major === 3 && v.minor >= PYTHON_MIN_MINOR)
    const cand = {
      bin,
      version: `Python ${v.major}.${v.minor}.${v.micro}`,
      ok,
      score: v.major * 1000 + v.minor
    }
    if (ok) return { bin: cand.bin, version: cand.version, ok }
    if (!best || cand.score > best.score) best = cand
  }
  return best ? { bin: best.bin, version: best.version, ok: false } : null
}

export function grapeExecutable(platform: NodeJS.Platform = osPlatform()): string {
  return platform === 'win32' ? 'grape.exe' : 'grape'
}

export interface InstallLayout {
  platform: 'windows' | 'posix'
  installDir: string
  venvDir: string
  venvPython: string
  venvPip: string
  grapeBin: string
  linkPath: string
}

export function installLayout(
  platform: NodeJS.Platform = osPlatform(),
  env: NodeJS.ProcessEnv = process.env,
  home: string = homedir()
): InstallLayout {
  if (platform === 'win32') {
    const win = pathWin32
    const localAppData = String(env.LOCALAPPDATA || '').trim() || win.join(home, 'AppData', 'Local')
    const installDir = win.join(localAppData, 'grape-cli')
    const venvDir = win.join(installDir, '.venv')
    const scripts = win.join(venvDir, 'Scripts')
    return {
      platform: 'windows',
      installDir,
      venvDir,
      venvPython: win.join(scripts, 'python.exe'),
      venvPip: win.join(scripts, 'pip.exe'),
      grapeBin: win.join(scripts, 'grape.exe'),
      linkPath: ''
    }
  }
  const posix = pathPosix
  const installDir = posix.join(posix.sep, 'opt', 'grape-cli')
  const venvDir = posix.join(installDir, '.venv')
  const binDir = posix.join(venvDir, 'bin')
  return {
    platform: 'posix',
    installDir,
    venvDir,
    venvPython: posix.join(binDir, 'python'),
    venvPip: posix.join(binDir, 'pip'),
    grapeBin: posix.join(binDir, 'grape'),
    linkPath: posix.join(posix.sep, 'usr', 'local', 'bin', 'grape')
  }
}

export interface WorkerLayout {
  platform: 'windows' | 'posix'
  rootMode: boolean
  installDir: string
  envFile: string
  versionFile: string
  startScript: string
  pidFile: string
}

function currentUid(): number | null {
  try {
    const fn = (process as { getuid?: () => number }).getuid
    return typeof fn === 'function' ? fn() : null
  } catch {
    return null
  }
}

export function workerLayout(
  platform: NodeJS.Platform = osPlatform(),
  env: NodeJS.ProcessEnv = process.env,
  home: string = homedir(),
  uid: number | null = currentUid()
): WorkerLayout {
  if (platform === 'win32') {
    const win = pathWin32
    const installDir = win.join(home, 'grape')
    const cfgDir = win.join(home, '.grape')
    return {
      platform: 'windows',
      rootMode: false,
      installDir,
      envFile: win.join(cfgDir, 'runtime.env'),
      versionFile: win.join(cfgDir, 'worker.version'),
      startScript: win.join(installDir, 'start-worker.ps1'),
      pidFile: win.join(installDir, 'data', 'worker.pid')
    }
  }
  const posix = pathPosix
  const isRoot = uid !== null ? uid === 0 : String(env.USER || env.LOGNAME || '') === 'root'
  if (isRoot) {
    const installDir = posix.join(posix.sep, 'opt', 'grape')
    const cfgDir = posix.join(posix.sep, 'etc', 'grape')
    return {
      platform: 'posix',
      rootMode: true,
      installDir,
      envFile: posix.join(cfgDir, 'runtime.env'),
      versionFile: posix.join(cfgDir, 'worker.version'),
      startScript: posix.join(installDir, 'start-worker.sh'),
      pidFile: posix.join(installDir, 'data', 'worker.pid')
    }
  }
  const installDir = posix.join(home, 'grape')
  const cfgDir = posix.join(home, '.grape')
  return {
    platform: 'posix',
    rootMode: false,
    installDir,
    envFile: posix.join(cfgDir, 'runtime.env'),
    versionFile: posix.join(cfgDir, 'worker.version'),
    startScript: posix.join(installDir, 'start-worker.sh'),
    pidFile: posix.join(installDir, 'data', 'worker.pid')
  }
}

export function workerLayoutCandidates(
  platform: NodeJS.Platform = osPlatform(),
  env: NodeJS.ProcessEnv = process.env,
  home: string = homedir(),
  uid: number | null = currentUid()
): WorkerLayout[] {
  const primary = workerLayout(platform, env, home, uid)
  if (primary.platform === 'windows') return [primary]
  const alt = workerLayout(platform, env, home, primary.rootMode ? 1000 : 0)
  return alt.envFile === primary.envFile ? [primary] : [primary, alt]
}

export function parseEnvText(text: string): Record<string, string> {
  const out: Record<string, string> = {}
  const lines = String(text ?? '').replace(/^\uFEFF/, '').split(/\r?\n/)
  for (const line of lines) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const body = trimmed
      .replace(/^export\s+/i, '')
      .replace(/^set\s+/i, '')
      .replace(/^\$env:/i, '')
      .trim()
    const eq = body.indexOf('=')
    if (eq <= 0) continue
    const key = body.slice(0, eq).trim()
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue
    let value = body.slice(eq + 1).trim()
    const quoted =
      value.length >= 2 &&
      ((value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'")))
    if (quoted) {
      value = value.slice(1, -1)
    } else {
      const hash = /\s#/.exec(value)
      if (hash) value = value.slice(0, hash.index).trim()
    }
    out[key] = value
  }
  return out
}

export type GrapeBinSource =
  | 'config'
  | 'env'
  | 'installed'
  | 'plugin-install'
  | 'worker-install'
  | 'PATH'
  | 'missing'

export function resolveGrapeBin(input: {
  configured?: string
  envValue?: string
  installed?: string
  platform?: NodeJS.Platform
  env?: NodeJS.ProcessEnv
  home?: string
  exists?: (p: string) => boolean
  probe?: (bin: string) => boolean
} = {}): { bin: string; source: GrapeBinSource; tried: string[] } {
  const platform = input.platform ?? osPlatform()
  const env = input.env ?? process.env
  const home = input.home ?? homedir()
  const exists = input.exists ?? existsSync
  const probe = input.probe ?? ((bin: string) => runLocal(bin, ['--version']).ok)
  const fallbackName = grapeExecutable(platform)
  const tried: string[] = []

  const checkExplicit = (bin: string, source: GrapeBinSource) => {
    const value = String(bin || '').trim()
    if (!value) return null
    tried.push(value)
    if (source === 'config' || source === 'env') return { bin: value, source, tried }
    return probe(value) ? { bin: value, source, tried } : null
  }

  for (const hit of [
    checkExplicit(input.configured || '', 'config'),
    checkExplicit(input.envValue || '', 'env'),
    checkExplicit(input.installed || '', 'installed')
  ]) {
    if (hit) return hit
  }

  const plugin = installLayout(platform, env, home)
  const candidates: Array<{ bin: string; source: GrapeBinSource }> = [
    { bin: plugin.grapeBin, source: 'plugin-install' },
    ...(platform === 'win32'
      ? [{ bin: pathWin32.join(home, 'grape', '.venv', 'Scripts', 'grape.exe'), source: 'worker-install' as const }]
      : [
          { bin: pathPosix.join(home, 'grape', '.venv', 'bin', 'grape'), source: 'worker-install' as const },
          { bin: pathPosix.join(pathPosix.sep, 'opt', 'grape', '.venv', 'bin', 'grape'), source: 'worker-install' as const }
        ])
  ]

  for (const c of candidates) {
    if (!c.bin || !exists(c.bin)) continue
    const hit = checkExplicit(c.bin, c.source)
    if (hit) return hit
  }

  tried.push(fallbackName)
  if (probe(fallbackName)) return { bin: fallbackName, source: 'PATH', tried }
  return { bin: fallbackName, source: 'missing', tried }
}

export interface WorkerProcess {
  pid: number
  command: string
  ppid?: number
}

export interface WorkerProbeFacts {
  method: 'pid-file' | 'powershell' | 'ps' | 'pgrep' | 'custom' | 'none'
  command: string
  timeoutMs: number
  ok: boolean
  status: number | null
  error: string
  stderrLines: string[]
  matched: WorkerProcess[]
}

const WORKER_MODULES = ['src.runtime.agent', 'src.domains.runtime.engine.agent'] as const

export function isWorkerCommand(command: string): boolean {
  const cmd = String(command || '')
  if (!cmd) return false
  if (WORKER_MODULES.some((mod) => cmd === mod)) return true
  const hasModule = WORKER_MODULES.some((mod) =>
    new RegExp(`(^|\\s)-m\\s+${mod.replace(/\./g, '\\.')}(\\s|$)`).test(cmd)
  )
  if (!hasModule) return false
  return /(^|["'/\\\s])(python[0-9.]*(\.exe)?|py)(\s|["']|$)/i.test(cmd)
}

export function parseProcessList(text: string): WorkerProcess[] {
  const out: WorkerProcess[] = []
  for (const line of String(text ?? '').split(/\r?\n/)) {
    const m3 = /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(line)
    if (m3) {
      out.push({ pid: Number(m3[1]), ppid: Number(m3[2]), command: m3[3] })
      continue
    }
    const m = /^\s*(\d+)\s+(.*)$/.exec(line)
    if (m) out.push({ pid: Number(m[1]), command: m[2] })
  }
  return out
}

export function collapseWorkerProcesses(list: WorkerProcess[]): WorkerProcess[] {
  if (list.length <= 1) return list
  const pids = new Set(list.map((p) => p.pid))
  return list.filter((p) => p.ppid === undefined || !pids.has(p.ppid))
}

export function stderrLineSummary(text: string, limit = 20): string[] {
  return String(text ?? '')
    .split(/\r?\n/)
    .map((s) => s.trimEnd())
    .filter((s) => s.trim().length > 0)
    .slice(0, Math.max(0, limit))
}

export function collectWorkerProcesses(
  platform: NodeJS.Platform = osPlatform(),
  probe: ProbeFn = runLocal
): WorkerProbeFacts {
  if (platform === 'win32') {
    const command = 'powershell.exe -NoProfile -NonInteractive -Command "Get-CimInstance Win32_Process"'
    const r = probe(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        "Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object { $_.Name -like 'python*' -and $_.CommandLine -like '*-m src.*agent*' } | ForEach-Object { \"$($_.ProcessId) $($_.ParentProcessId) $($_.CommandLine)\" }"
      ],
      8000
    )
    return {
      method: 'powershell',
      command,
      timeoutMs: 8000,
      ok: r.ok,
      status: r.status,
      error: r.ok ? '' : r.error || r.stderr.trim() || `exit code ${r.status ?? 'null'}`,
      stderrLines: stderrLineSummary(r.stderr),
      matched: r.ok
        ? collapseWorkerProcesses(parseProcessList(r.stdout).filter((p) => isWorkerCommand(p.command)))
        : []
    }
  }

  const ps = probe('ps', ['-A', '-o', 'pid,ppid,args'], 8000)
  if (ps.ok) {
    return {
      method: 'ps',
      command: 'ps -A -o pid,ppid,args',
      timeoutMs: 8000,
      ok: true,
      status: ps.status,
      error: '',
      stderrLines: stderrLineSummary(ps.stderr),
      matched: collapseWorkerProcesses(parseProcessList(ps.stdout).filter((p) => isWorkerCommand(p.command)))
    }
  }

  const pg = probe('pgrep', ['-f', 'src\\.(runtime\\.agent|domains\\.runtime\\.engine\\.agent)'], 8000)
  const noMatch = pg.status === 1 && !pg.stderr.trim()
  return {
    method: 'pgrep',
    command: 'pgrep -f src\\.(runtime\\.agent|domains\\.runtime\\.engine\\.agent)',
    timeoutMs: 8000,
    ok: pg.ok || noMatch,
    status: pg.status,
    error: pg.ok || noMatch ? '' : pg.error || pg.stderr.trim() || ps.error || `ps exit ${ps.status ?? 'null'}`,
    stderrLines: stderrLineSummary(`${ps.stderr}\n${pg.stderr}`),
    matched:
      pg.ok || noMatch
        ? pg.stdout
            .split(/\r?\n/)
            .map((s) => Number(s.trim()))
            .filter((pid) => Number.isFinite(pid) && pid > 0)
            .map((pid) => ({ pid, command: 'src.runtime.agent' }))
        : []
  }
}

export interface LocalWorkerFacts {
  installed: boolean
  running: boolean
  deviceName: string
  serverUrl: string
  version: string
  tokenPresent: boolean
  installDir: string
  envFile: string
  source: 'runtime-env' | 'process' | 'install-dir' | 'none'
  readError: string
  processes: WorkerProcess[]
  probe: WorkerProbeFacts
  probeFailed: boolean
  heartbeatIntervalSec: number
}

function defaultKillZero(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

export function readLocalWorker(deps: {
  platform?: NodeJS.Platform
  env?: NodeJS.ProcessEnv
  home?: string
  uid?: number | null
  readFileText?: (p: string) => string
  exists?: (p: string) => boolean
  listProcesses?: () => WorkerProcess[]
  probe?: ProbeFn
  killZero?: (pid: number) => boolean
} = {}): LocalWorkerFacts {
  const platform = deps.platform ?? osPlatform()
  const env = deps.env ?? process.env
  const home = deps.home ?? homedir()
  const uid = deps.uid === undefined ? currentUid() : deps.uid
  const exists = deps.exists ?? existsSync
  const readText = deps.readFileText ?? ((p: string) => readFileSync(p, 'utf8'))
  const killZero = deps.killZero ?? defaultKillZero
  const candidates = workerLayoutCandidates(platform, env, home, uid)

  const empty = (layout: WorkerLayout): LocalWorkerFacts => ({
    installed: false,
    running: false,
    deviceName: '',
    serverUrl: '',
    version: '',
    tokenPresent: false,
    installDir: layout.installDir,
    envFile: layout.envFile,
    source: 'none',
    readError: '',
    processes: [],
    probe: {
      method: 'none',
      command: '',
      timeoutMs: 0,
      ok: true,
      status: null,
      error: '',
      stderrLines: [],
      matched: []
    },
    probeFailed: false,
    heartbeatIntervalSec: 15
  })

  let layout = candidates[0]
  let envVars: Record<string, string> | null = null
  for (const cand of candidates) {
    try {
      envVars = parseEnvText(readText(cand.envFile))
      layout = cand
      break
    } catch (err) {
      const code = (err as { code?: string }).code
      if (code === 'ENOENT' || code === 'ENOTDIR') continue
      return {
        ...empty(cand),
        readError: `读取 ${cand.envFile} 失败：${err instanceof Error ? err.message : String(err)}`
      }
    }
  }

  const facts = empty(layout)
  if (envVars) {
    facts.deviceName = String(envVars.RUNTIME_DEVICE_NAME ?? '').trim()
    facts.serverUrl = String(envVars.RUNTIME_SERVER_URL ?? '').trim()
    facts.tokenPresent = Boolean(String(envVars.RUNTIME_TOKEN ?? '').trim())
    const hb = Number(envVars.RUNTIME_HEARTBEAT_INTERVAL)
    if (Number.isFinite(hb) && hb > 0) facts.heartbeatIntervalSec = hb
    facts.installed = true
  }

  const dirFound = exists(layout.installDir) || exists(layout.versionFile) || exists(layout.envFile)
  if (envVars || dirFound) {
    for (const vf of [layout.versionFile, join(layout.installDir, 'VERSION')]) {
      try {
        const text = readText(vf).trim()
        if (text) {
          facts.version = text.split(/\r?\n/)[0].trim()
          break
        }
      } catch {
        // Version is optional display metadata.
      }
    }
  }

  let running = false
  if (facts.installed || dirFound) {
    try {
      const pid = Number(readText(layout.pidFile).trim())
      if (Number.isFinite(pid) && pid > 0 && killZero(pid)) {
        running = true
        facts.probe = {
          method: 'pid-file',
          command: `worker.pid → pid ${pid}`,
          timeoutMs: 0,
          ok: true,
          status: 0,
          error: '',
          stderrLines: [],
          matched: [{ pid, command: 'worker.pid' }]
        }
      }
    } catch {
      // Fall through to process enumeration.
    }
  }

  if (!running) {
    if (deps.listProcesses) {
      const listed = deps.listProcesses().filter((p) => isWorkerCommand(p.command))
      facts.probe = {
        method: 'custom',
        command: 'host/listProcesses',
        timeoutMs: 0,
        ok: true,
        status: 0,
        error: '',
        stderrLines: [],
        matched: listed
      }
    } else {
      facts.probe = collectWorkerProcesses(platform, deps.probe ?? runLocal)
    }
    running = facts.probe.matched.some((p) => isWorkerCommand(p.command) || p.command === 'worker.pid')
  }

  facts.processes = facts.probe.matched
  facts.probeFailed =
    !facts.probe.ok && facts.probe.method !== 'none' && facts.probe.method !== 'pid-file'
  facts.running = running
  facts.installed = Boolean(envVars) || running || dirFound
  facts.source = envVars ? 'runtime-env' : running ? 'process' : dirFound ? 'install-dir' : 'none'
  return facts
}

export function normalizeServerUrl(raw: string | null | undefined): string {
  const text = String(raw ?? '').trim()
  if (!text) return ''
  try {
    const url = new URL(text)
    const defaultPort =
      (url.protocol === 'https:' && url.port === '443') ||
      (url.protocol === 'http:' && url.port === '80')
    const path = url.pathname.replace(/\/+$/, '')
    const port = defaultPort || !url.port ? '' : `:${url.port}`
    return `${url.protocol}//${url.hostname.toLowerCase()}${port}${path}`.toLowerCase()
  } catch {
    return text.replace(/\/+$/, '').toLowerCase()
  }
}

export function serverUrlMismatch(localServerUrl: string, configuredBaseUrl: string): boolean {
  const configured = normalizeServerUrl(configuredBaseUrl)
  if (!configured) return false
  return normalizeServerUrl(localServerUrl) !== configured
}

export const WORKER_STATE_ADVICE: Record<WorkerStateId, string> = {
  online: '本机进程与服务端心跳一致，无需操作。',
  'not-installed': '未检测到本机 Worker 安装。点击「接入本机」完成安装与凭据签发。',
  'installed-stopped': '已安装但进程未运行，可手动或自动拉起（同设备 5 分钟最多自动拉起 1 次）。',
  'started-waiting-heartbeat': '进程已在运行，但服务端尚未看到心跳，等待一个周期后刷新。',
  'server-online-probe-failed': '服务端显示在线，本机进程探测不可用（非未运行），切勿重复拉起。',
  'server-online-no-local-process': '服务端显示在线但本机未枚举到进程（可能运行在容器/其它账号下）。',
  'identity-mismatch': '本机设备名或服务地址与配置不一致，请核对或重新接入。',
  'credential-inactive': '本机凭据不是 active 状态，请重新接入以重建凭据。',
  'autostart-throttled': '自动拉起处于 5 分钟节流窗口内，请稍后刷新或手动启动。',
  'autostart-blocked': '自动拉起已被拦截（凭据被吊销或用户已停止），需要显式操作后才能启动。',
  'probe-failed': '本机进程探测失败且服务端未显示在线，修复探测环境后再判断。',
  'read-error': '读取本机配置失败（权限/IO），修复前请勿重复接入。'
}

export function classifyWorkerState(input: {
  local: LocalWorkerFacts
  server?: {
    device_name?: string
    health?: string
    last_seen_at?: string | null
    credential_status?: string
  } | null
  cred?: { id?: number; status?: string } | null
  throttle?: { blocked?: string | null; lastStartAt?: number | null } | null
  expected?: { serverUrl?: string } | null
  now?: number
}): { state: WorkerStateId; basis: string[]; advice: string; canAutoStart: boolean } {
  const now = input.now ?? Date.now()
  const local = input.local
  const server = input.server ?? null
  const windowMs = Math.max(15, local.heartbeatIntervalSec || 15) * 2000
  const lastMs = parseServerTimeMs(server?.last_seen_at)
  const ageMs = lastMs === null ? null : Math.max(0, now - lastMs)
  const serverOnline =
    String(server?.health ?? '').toLowerCase() === 'online' && ageMs !== null && ageMs <= windowMs

  const basis: string[] = [
    `本机：installed=${local.installed} running=${local.running} source=${local.source} 进程数=${local.processes.length}`
  ]
  if (local.deviceName) basis.push(`本机设备名：${local.deviceName}`)
  if (local.serverUrl) basis.push(`本机服务地址：${local.serverUrl}`)
  basis.push(
    server
      ? `服务端：health=${server.health || 'unknown'} last_seen_at=${server.last_seen_at ?? 'null'}（距今 ${
          ageMs === null ? '未知' : `${Math.round(ageMs / 1000)}s`
        }，在线窗口 ${Math.round(windowMs / 1000)}s）`
      : '服务端：无匹配设备行'
  )
  basis.push(`探测：method=${local.probe.method} failed=${local.probeFailed}`)
  if (input.cred?.status) basis.push(`凭据：id=${input.cred.id ?? '未知'} status=${input.cred.status}`)
  if (input.throttle?.blocked) basis.push(`拉起护栏：已拦截（${input.throttle.blocked}）`)
  else if (input.throttle?.lastStartAt) {
    basis.push(`拉起护栏：上次拉起 ${new Date(input.throttle.lastStartAt).toISOString()}`)
  }

  const done = (state: WorkerStateId, extra: string[] = []) => ({
    state,
    basis: [...basis, ...extra],
    advice: WORKER_STATE_ADVICE[state],
    canAutoStart: state === 'installed-stopped'
  })

  if (local.readError) return done('read-error', [`读取错误：${local.readError}`])

  const expectedName = String(server?.device_name ?? '').trim()
  const nameMismatch = Boolean(
    local.running && local.deviceName && expectedName && local.deviceName !== expectedName
  )
  const expectedUrl = normalizeServerUrl(input.expected?.serverUrl)
  const urlMismatch = Boolean(
    local.running && expectedUrl && local.serverUrl && normalizeServerUrl(local.serverUrl) !== expectedUrl
  )
  if (nameMismatch || urlMismatch) {
    return done('identity-mismatch', [
      nameMismatch ? `设备名不一致：本机 ${local.deviceName} ≠ 服务端 ${expectedName}` : '',
      urlMismatch ? `服务地址不一致：本机 ${local.serverUrl} ≠ 配置 ${input.expected?.serverUrl}` : ''
    ].filter(Boolean))
  }

  if (serverOnline) {
    if (local.probeFailed) return done('server-online-probe-failed')
    if (!local.running) return done('server-online-no-local-process')
    return done('online')
  }

  const credStatus = String(server?.credential_status || input.cred?.status || '').trim()
  if (credStatus && credStatus.toLowerCase() !== 'active') {
    return done('credential-inactive', [`凭据状态为 ${credStatus}`])
  }

  if (!local.installed) return done('not-installed')
  if (local.running) return done('started-waiting-heartbeat')
  if (local.probeFailed) return done('probe-failed')
  if (input.throttle?.blocked) return done('autostart-blocked')
  const lastStart = Number(input.throttle?.lastStartAt ?? 0)
  if (lastStart > 0 && now - lastStart < AUTO_START_THROTTLE_MS) return done('autostart-throttled')
  return done('installed-stopped')
}

export type AutoStartBlockReason = 'credential-revoked' | 'user-stopped'
const AUTO_START_AT = new Map<string, number>()
const AUTO_START_BLOCKED = new Map<string, AutoStartBlockReason>()

export function blockAutoStart(key: string, reason: AutoStartBlockReason): void {
  if (key) AUTO_START_BLOCKED.set(key, reason)
}

export function clearAutoStartBlock(key: string): void {
  if (key) AUTO_START_BLOCKED.delete(key)
}

export function recordAutoStart(key: string, now = Date.now()): void {
  if (key) AUTO_START_AT.set(key, now)
}

export function autoStartStatus(key: string, now = Date.now()) {
  const last = key ? (AUTO_START_AT.get(key) ?? null) : null
  return {
    blocked: key ? (AUTO_START_BLOCKED.get(key) ?? null) : null,
    lastStartAt: last,
    throttled: last !== null && now - last < AUTO_START_THROTTLE_MS
  }
}

export function shouldAutoStartWorker(input: {
  key: string
  installed: boolean
  running: boolean
  readError?: string
  probeFailed?: boolean
  survivingProcesses?: number
  now?: number
}): { start: boolean; reason: string } {
  const now = input.now ?? Date.now()
  if (input.readError) return { start: false, reason: 'read-error' }
  if (!input.installed) return { start: false, reason: 'not-installed' }
  if (input.running) return { start: false, reason: 'running' }
  if (Number(input.survivingProcesses ?? 0) > 0) return { start: false, reason: 'process-alive' }
  if (input.probeFailed) return { start: false, reason: 'probe-failed' }
  const blocked = AUTO_START_BLOCKED.get(input.key)
  if (blocked) return { start: false, reason: `blocked:${blocked}` }
  const last = AUTO_START_AT.get(input.key) ?? 0
  if (now - last < AUTO_START_THROTTLE_MS) return { start: false, reason: 'throttled' }
  AUTO_START_AT.set(input.key, now)
  return { start: true, reason: 'ok' }
}

export interface StartWorkerResult {
  started: boolean
  error: string
  pid: number
}

export function startLocalWorker(
  layout: WorkerLayout,
  platform: NodeJS.Platform = osPlatform(),
  onExit?: (code: number | null) => void
): StartWorkerResult {
  const spawnDetached = (bin: string, args: string[], detach = true): StartWorkerResult => {
    const result: StartWorkerResult = { started: false, error: '', pid: 0 }
    let child
    try {
      child = spawn(bin, args, {
        detached: detach,
        stdio: 'ignore',
        windowsHide: true,
        shell: false
      })
    } catch (err) {
      result.error = err instanceof Error ? err.message : String(err)
      return result
    }
    child.on('error', (err) => {
      result.started = false
      result.pid = 0
      result.error = `启动失败：${err.message}`
    })
    if (onExit) child.on('exit', (code) => onExit(code))
    try {
      child.unref()
    } catch {
      // Ignore unref error.
    }
    result.pid = typeof child.pid === 'number' && child.pid > 0 ? child.pid : 0
    result.started = result.pid > 0
    if (!result.started) result.error = '子进程未返回 pid'
    return result
  }

  if (platform === 'win32') {
    if (!existsSync(layout.startScript)) {
      return { started: false, error: `启动脚本不存在：${layout.startScript}`, pid: 0 }
    }
    return spawnDetached(
      'powershell.exe',
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', layout.startScript],
      false
    )
  }
  if (layout.rootMode) {
    const r = runLocal('systemctl', ['start', 'runtime-agent.service'], 20_000)
    if (r.ok) return { started: true, error: '', pid: 0 }
    if (!existsSync(layout.startScript)) {
      return {
        started: false,
        error: (r.stderr.trim() || r.error || `systemctl exit ${r.status}`).slice(0, 200),
        pid: 0
      }
    }
    return spawnDetached(layout.startScript, [], true)
  }
  if (!existsSync(layout.startScript)) {
    return { started: false, error: `启动脚本不存在：${layout.startScript}`, pid: 0 }
  }
  return spawnDetached(layout.startScript, [], true)
}

export function stopRuntimeAgent(
  platform: NodeJS.Platform = osPlatform(),
  probe: ProbeFn = runLocal
): CommandResult | null {
  if (platform === 'win32') {
    const sc = probe('sc.exe', ['stop', 'runtime-agent'], 10_000)
    if (sc.ok) return sc
    return probe(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', 'Stop-Service -Name runtime-agent -ErrorAction SilentlyContinue'],
      10_000
    )
  }
  return probe('systemctl', ['stop', 'runtime-agent.service'], 10_000)
}

export function buildWorkerStartRecord(input: {
  started: StartWorkerResult
  expected?: { deviceName?: string; serverUrl?: string }
  actual?: { deviceName?: string; serverUrl?: string; tokenPresent?: boolean }
}) {
  const mismatch: string[] = []
  const expName = String(input.expected?.deviceName || '').trim()
  const actName = String(input.actual?.deviceName || '').trim()
  if (expName && actName && expName !== actName) mismatch.push(`device_name: ${actName} ≠ ${expName}`)
  const expUrl = normalizeServerUrl(input.expected?.serverUrl)
  const actUrl = normalizeServerUrl(input.actual?.serverUrl)
  if (expUrl && actUrl && expUrl !== actUrl) mismatch.push(`server_url: ${actUrl} ≠ ${expUrl}`)
  if (input.actual?.tokenPresent === false) mismatch.push('runtime.env 缺少 RUNTIME_TOKEN')
  return {
    at: new Date().toISOString(),
    pid: input.started.pid,
    exitCode: null as number | null,
    error: redactSensitiveText(input.started.error),
    stderrLines: stderrLineSummary(input.started.error).map(redactSensitiveText),
    deviceName: actName,
    tokenPresent: input.actual?.tokenPresent === true,
    verifyState: input.actual ? (mismatch.length ? 'mismatch' : 'ok') : 'unverified',
    verifyDetail: mismatch.join('；')
  }
}
