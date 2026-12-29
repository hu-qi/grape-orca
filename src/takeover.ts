import { Buffer } from 'node:buffer'
import { execFileSync } from 'node:child_process'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  rmSync,
  statSync,
  unlinkSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { writeAuthFileAt } from './auth-file'
import { repoKeyFor } from './focus'
import type { HostInfo } from './host-os'
import { GrapeClient } from './grape-http'
import type { TakeoverSessionItem } from './protocol'

export type PathPlatform = 'win32' | 'darwin' | 'linux'

export interface BundleScript {
  name: string
  filename: string
  ext: string
  mode?: string
  exec?: string
  content: string
}

const KNOWN_SCRIPT_FILES = [
  '.grape-takeover-env.sh',
  '.grape-takeover-report.sh',
  '.grape-takeover-request-finish.sh',
  '.grape-takeover-env.ps1',
  '.grape-takeover-report.ps1',
  '.grape-takeover-request-finish.ps1'
]

function isAbsWin(p: string): boolean {
  return /^[A-Za-z]:[\\/]/.test(p) || /^\\\\[^\\]/.test(p)
}

export function isFullyQualifiedPath(p: string, platform: PathPlatform): boolean {
  if (!p) return false
  return platform === 'win32' ? isAbsWin(p) : p.startsWith('/')
}

export function sanitizeSegment(segment: string): string {
  const raw = String(segment ?? '')
  if (!raw) return ''
  const replaced = raw
    .replace(/[<>:"|?*\u0000-\u001f]/g, '_')
    .replace(/[. ]+$/, '')
  if (replaced === '' || replaced === '.' || replaced === '..') return ''
  return replaced
}

function splitSegments(value: string): string[] {
  return String(value || '')
    .split(/[\\/]+/)
    .map((s) => s.trim())
    .filter(Boolean)
}

export function tailAfterWorkspaceRoot(remoteCwd: string): string {
  const parts = splitSegments(remoteCwd)
  const idx = parts.lastIndexOf('grape-workspaces')
  if (idx < 0 || idx === parts.length - 1) return ''
  return parts.slice(idx + 1).join('/')
}

export function derivedTail(repo: string, issueNumber: string, agentType: string): string {
  const repoParts = splitSegments(repo)
  const issue = sanitizeSegment(String(issueNumber || '').replace(/^#/, '')) || '0'
  const agent = sanitizeSegment(agentType) || 'agent'
  return [...repoParts, 'issues', issue, agent].map(sanitizeSegment).filter(Boolean).join('/')
}

export function resolveTakeoverRoot(opts: {
  configured?: string
  env?: Record<string, string | undefined>
  home?: string
  platform?: PathPlatform
}): string {
  const platform = opts.platform ?? ((process.platform as PathPlatform) || 'linux')
  const env = opts.env ?? {}
  const home = String(opts.home || '').trim()
  let configured = String(
    opts.configured || env.GRAPE_TAKEOVER_WORKSPACE_ROOT || env.GRAPE_WORKSPACE_ROOT || ''
  ).trim()
  if (configured.startsWith('~/') && home) {
    configured = (platform === 'win32' ? path.win32 : path.posix).join(home, configured.slice(2))
  }
  if (configured && isFullyQualifiedPath(configured, platform)) {
    return configured.replace(/[\\/]+$/, '')
  }
  if (!home) return ''
  return (platform === 'win32' ? path.win32 : path.posix).join(home, 'grape-workspaces')
}

export function localizeTakeoverCwd(opts: {
  remoteCwd: string
  repo?: string
  issueNumber?: string
  agentType?: string
  root: string
  platform?: PathPlatform
  exists?: (p: string) => boolean
}): { cwd: string; source: 'local' | 'mapped' | 'derived'; note: string } {
  const platform = opts.platform ?? ((process.platform as PathPlatform) || 'linux')
  const pathApi = platform === 'win32' ? path.win32 : path.posix
  const exists = opts.exists ?? existsSync
  const remote = String(opts.remoteCwd || '').trim()

  if (remote && isFullyQualifiedPath(remote, platform) && exists(remote)) {
    return {
      cwd: remote.replace(/[\\/]+$/, ''),
      source: 'local',
      note: `使用本机已有目录 ${remote}`
    }
  }

  const root = String(opts.root || '').trim().replace(/[\\/]+$/, '')
  const mapped = tailAfterWorkspaceRoot(remote)
  const tail =
    mapped || derivedTail(String(opts.repo || ''), String(opts.issueNumber || ''), String(opts.agentType || ''))
  if (!tail || !root) {
    return { cwd: '', source: 'derived', note: '无法确定本机接管工作区目录' }
  }
  const safeTail = splitSegments(tail).map(sanitizeSegment).filter(Boolean)
  const cwd = pathApi.join(root, ...safeTail)
  return {
    cwd,
    source: mapped ? 'mapped' : 'derived',
    note: `已映射接管目录到 ${cwd}`
  }
}

export function safeScriptPath(cwd: string, filename: string): string {
  const name = String(filename || '')
  if (!name || name === '.' || name === '..') throw new Error('脚本文件名非法')
  if (name.includes('/') || name.includes('\\')) throw new Error(`脚本文件名不得包含路径分隔符：${name}`)
  if (path.isAbsolute(name) || name.includes('\0')) throw new Error(`脚本文件名非法：${name}`)
  const file = path.resolve(cwd, name)
  const root = path.resolve(cwd)
  if (file !== root && !file.startsWith(root + path.sep)) {
    throw new Error(`脚本目标越出工作目录：${name}`)
  }
  return file
}

export function writeTakeoverScripts(
  cwd: string,
  scripts: BundleScript[],
  host: HostInfo
): Array<{ name: string; file: string; ok: boolean; error?: string }> {
  const out: Array<{ name: string; file: string; ok: boolean; error?: string }> = []
  if (!Array.isArray(scripts) || scripts.length === 0) return out
  const wanted = new Set(scripts.map((s) => s.filename))
  for (const f of KNOWN_SCRIPT_FILES) {
    if (wanted.has(f)) continue
    const p = path.join(cwd, f)
    try {
      if (existsSync(p)) unlinkSync(p)
    } catch {
      // Ignore cleanup errors.
    }
  }
  const localCwd = host.isWindows ? cwd.replace(/\//g, '\\') : cwd
  for (const s of scripts) {
    let file: string
    try {
      file = safeScriptPath(cwd, s.filename)
    } catch (e) {
      out.push({ name: s.name, file: String(s.filename || ''), ok: false, error: String(e) })
      continue
    }
    const body = String(s.content || '').split('{{CWD}}').join(localCwd)
    try {
      if (host.isWindows) {
        const buf = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(body, 'utf8')])
        writeFileSync(file, buf)
      } else {
        writeFileSync(file, body, { mode: 0o600 })
        const want = s.mode === '0700' ? 0o700 : 0o600
        try {
          chmodSync(file, want)
        } catch {
          // Ignore best-effort chmod failure.
        }
      }
      out.push({ name: s.name, file, ok: true })
    } catch (e) {
      out.push({ name: s.name, file, ok: false, error: String(e) })
    }
  }
  return out
}

export async function prepareTakeoverWorkspace(
  cwd: string,
  env: Record<string, string>
): Promise<{ created: boolean; envFile: string; tokenFile: string; error: string }> {
  if (!cwd) return { created: false, envFile: '', tokenFile: '', error: '缺少 cwd' }
  let created = false
  try {
    if (!existsSync(cwd)) {
      mkdirSync(cwd, { recursive: true, mode: 0o700 })
      try {
        chmodSync(cwd, 0o700)
      } catch {
        // Ignore on Windows.
      }
      created = true
    }
  } catch (e) {
    return { created: false, envFile: '', tokenFile: '', error: `创建目录失败：${String(e)}` }
  }

  const keys = [
    'GRAPE_SESSION_TOKEN',
    'GRAPE_SERVER_URL',
    'GRAPE_BASE_URL',
    'GRAPE_CLI_MODE',
    'GRAPE_BOUND_SKILL',
    'GRAPE_ISSUE_ID',
    'GRAPE_SCENE_ID',
    'GRAPE_WORK_BRANCH',
    'ISSUE_ID',
    'REPO_FULL_NAME',
    'REPO_OWNER',
    'REPO_NAME',
    'ISSUE_NUMBER',
    'ACCOUNT',
    'AGENT_NAME',
    'GRAPE_TAKEOVER_ID'
  ]
  const lines = ['#!/bin/sh', '# Generated by grape-orca on takeover (0600)']
  for (const k of keys) {
    const v = env[k]
    if (!v) continue
    lines.push(`export ${k}='${String(v).replace(/'/g, `'\\''`)}'`)
  }

  const tok = env.GRAPE_SESSION_TOKEN || ''
  let tokenFile = ''
  if (tok) {
    try {
      const written = writeAuthFileAt(path.join(cwd, '.grape-takeover-token'), String(tok))
      tokenFile = written.file
      lines.push(`export GRAPE_AUTH_FILE='${tokenFile}'`)
    } catch {
      tokenFile = ''
    }
  }

  const envFile = path.join(cwd, '.grape-takeover-env.sh')
  try {
    writeFileSync(envFile, `${lines.join('\n')}\n`, { mode: 0o600 })
    try {
      chmodSync(envFile, 0o600)
    } catch {
      // Ignore on Windows.
    }
  } catch (e) {
    return { created, envFile: '', tokenFile, error: `写环境文件失败：${String(e)}` }
  }
  return { created, envFile, tokenFile, error: '' }
}

export async function materializeBundleAssets(
  cwd: string,
  bundle: Record<string, unknown>,
  host: HostInfo
): Promise<{ ok: boolean; skillMode: string; files: number; error: string }> {
  if (!cwd) return { ok: false, skillMode: 'none', files: 0, error: 'no cwd' }
  const assets = (bundle.assets || {}) as Record<string, unknown>
  const skill = (assets.skill || {}) as Record<string, unknown>
  const skillName = String(skill.name || '')
  const skillDirName = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(skillName) ? skillName : ''
  let files = 0
  let error = ''

  const writeAll = (root: string, dict: unknown): void => {
    if (!dict || typeof dict !== 'object') return
    const resolvedRoot = path.resolve(root)
    for (const [rel, content] of Object.entries(dict as Record<string, unknown>)) {
      if (!rel || rel === '.metadata.json') continue
      const segments = rel.split('/').filter((seg) => seg && seg !== '.' && seg !== '..')
      if (!segments.length) continue
      const dest = path.resolve(root, ...segments)
      if (dest !== resolvedRoot && !dest.startsWith(resolvedRoot + path.sep)) continue
      mkdirSync(path.dirname(dest), { recursive: true })
      writeFileSync(dest, String(content ?? ''), 'utf8')
      files += 1
    }
  }

  try {
    const flatten = (raw: unknown): Record<string, string> => {
      const out: Record<string, string> = {}
      if (!raw || typeof raw !== 'object') return out
      for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
        if (v && typeof v === 'object') {
          for (const [k2, v2] of Object.entries(v as Record<string, unknown>)) {
            out[String(k2).replace(/^\.?\//, '')] = String(v2 ?? '')
          }
        } else if (k !== skillName) {
          out[String(k).replace(/^\.?\//, '')] = String(v ?? '')
        }
      }
      if (Object.keys(out).length === 0) {
        const only = (raw as Record<string, unknown>)[skillName]
        if (typeof only === 'string') out['SKILL.md'] = only
      }
      return out
    }

    const skillFiles = skill.files as unknown
    if (skillDirName && skillFiles && typeof skillFiles === 'object' && Object.keys(skillFiles).length > 0) {
      const dest = path.join(cwd, '.grape-takeover-skills', skillDirName)
      try {
        rmSync(dest, { recursive: true, force: true })
      } catch {
        // Ignore cleanup failures.
      }
      writeAll(dest, flatten(skillFiles))
    } else if (skillDirName && skill.zip_url) {
      const tmpZip = path.join(tmpdir(), `grape-skill-${Date.now()}.zip`)
      const res = await fetch(String(skill.zip_url))
      if (!res.ok) throw new Error(`skill zip download failed: HTTP ${res.status}`)
      writeFileSync(tmpZip, Buffer.from(await res.arrayBuffer()))
      const dest = path.join(cwd, '.grape-takeover-skills')
      mkdirSync(dest, { recursive: true })
      const tryCmds: string[][] = host.isWindows
        ? [
            ['tar', '-xf', tmpZip, '-C', dest],
            ['powershell', '-NoProfile', '-Command', `Expand-Archive -LiteralPath '${tmpZip}' -DestinationPath '${dest}' -Force`]
          ]
        : [
            ['unzip', '-oq', tmpZip, '-d', dest],
            ['tar', '-xf', tmpZip, '-C', dest]
          ]
      let unzipped = false
      let lastErr = ''
      for (const cmd of tryCmds) {
        try {
          execFileSync(cmd[0], cmd.slice(1), { timeout: 60_000, stdio: 'ignore' })
          unzipped = true
          break
        } catch (e) {
          lastErr = String(e)
        }
      }
      try {
        unlinkSync(tmpZip)
      } catch {
        // Ignore tmp cleanup errors.
      }
      if (!unzipped) throw new Error(`skill zip extract failed: ${lastErr}`)
      files += 1
    }

    const pi = assets.project_info as Record<string, unknown> | undefined
    const kn = assets.knowledge as Record<string, unknown> | undefined
    writeAll(cwd, pi?.files)
    writeAll(cwd, kn?.files)

    const scripts = assets.scripts as BundleScript[] | undefined
    if (Array.isArray(scripts) && scripts.length) {
      const written = writeTakeoverScripts(cwd, scripts, host)
      const bad = written.filter((w) => !w.ok)
      files += written.filter((w) => w.ok).length
      if (bad.length) error = bad.map((b) => `${b.file}: ${b.error || ''}`).join('; ')
    }
    return { ok: files > 0, skillMode: String(skill.mode || 'none'), files, error }
  } catch (e) {
    return {
      ok: false,
      skillMode: String(skill.mode || 'none'),
      files,
      error: e instanceof Error ? e.message : String(e)
    }
  }
}

export function removeTakeoverToken(cwd: string): { removed: boolean; error: string } {
  const dir = String(cwd || '').trim()
  if (!dir) return { removed: false, error: '' }
  try {
    rmSync(path.join(dir, '.grape-takeover-token'), { force: true })
    return { removed: true, error: '' }
  } catch (e) {
    return { removed: false, error: e instanceof Error ? e.message : String(e) }
  }
}

export function collectGitArtifacts(cwd: string): {
  summary: string
  evidence: string
  files: string[]
  actions: string[]
  artifacts: string[]
  issueSummary: string
} {
  const out = {
    summary: '',
    evidence: '',
    files: [] as string[],
    actions: [] as string[],
    artifacts: [] as string[],
    issueSummary: ''
  }
  if (!cwd) return out
  try {
    const hasGit = (d: string): boolean => existsSync(path.join(d, '.git'))
    let repo = ''
    for (const cand of [cwd, path.join(cwd, 'repo'), path.join(cwd, 'worktree')]) {
      if (existsSync(cand) && hasGit(cand)) {
        repo = cand
        break
      }
    }
    if (!repo) {
      for (const entry of readdirSync(cwd)) {
        const sub = path.join(cwd, entry)
        try {
          if (statSync(sub).isDirectory() && hasGit(sub)) {
            repo = sub
            break
          }
        } catch {
          // Ignore unreadable dirs.
        }
      }
    }
    if (!repo) return out
    const git = (args: string[]): string =>
      execFileSync('git', ['-C', repo, ...args], {
        timeout: 15_000,
        stdio: ['ignore', 'pipe', 'ignore']
      }).toString()
    const noise = /(__pycache__|\.pytest_cache|node_modules|\.venv|dist\/|\.DS_Store)/
    out.files = git(['status', '--porcelain'])
      .split('\n')
      .map((l) => l.slice(3).trim())
      .filter((f) => f && !noise.test(f))
      .slice(0, 50)
    const log = git(['log', '--oneline', '-3']).trim()
    const stat = git(['diff', '--stat']).trim().split('\n').slice(-3).join('\n')
    out.evidence = [log ? `commits:\n${log}` : '', stat ? `diff:\n${stat}` : '']
      .filter(Boolean)
      .join('\n')
      .slice(0, 1200)
    const commits = log.split('\n').map((l) => l.trim()).filter(Boolean)
    out.actions = commits.map((c) => `提交 ${c}`.slice(0, 200))
    if (out.files.length) out.actions.push(`修改 ${out.files.length} 个文件`)
    out.artifacts = [
      ...out.files.slice(0, 10),
      ...commits
        .map((c) => c.split(' ')[0])
        .filter(Boolean)
        .slice(0, 5)
        .map((sha) => `commit ${sha}`)
    ]
    try {
      const br = git(['rev-parse', '--abbrev-ref', 'HEAD']).trim()
      if (br && br !== 'HEAD') out.artifacts.unshift(`分支 ${br}`)
    } catch {
      // Ignore detached HEAD.
    }
    if (out.files.length) {
      out.summary = `本地接管完成（${out.files.slice(0, 5).join(', ')}）`.slice(0, 800)
      out.issueSummary = `本次接管改动 ${out.files.length} 个文件：${out.files.slice(0, 5).join(', ')}`
    } else if (commits.length) {
      out.summary = `本地接管完成（${commits[0]}）`.slice(0, 800)
    }
  } catch {
    // Git collection is best-effort.
  }
  return out
}

export interface TakeoverBundleOutcome {
  ok: boolean
  status: number
  code: string
  message: string
  requestId: string
  degraded: boolean
  notice: string
  takeoverId: string
  bundle: Record<string, unknown>
  cancelOk: boolean
  cancelError: string
}

function buildLegacyPrompt(input: {
  repo: string
  issueNumber: string
  agentType: string
  skill: string
  taskId: string
  messages: Array<{ type?: string; tool?: string; content?: string; output?: string }>
  originalPrompt?: string
}): string {
  const lines: string[] = []
  for (const m of input.messages) {
    const type = String(m.type ?? '')
    const tool = String(m.tool ?? '')
    const content = String(m.content ?? '').slice(0, 500)
    const output = String(m.output ?? '').slice(0, 500)
    if (type === 'step_start') lines.push(`\n--- ${content} ---`)
    else if (type === 'reasoning') lines.push(`[思考] ${content}`)
    else if (type === 'text') lines.push(`[回复] ${content}`)
    else if (type === 'tool_use') lines.push(`[工具调用] ${tool}${content ? `: ${content}` : ''}`)
    else if (type === 'tool_result') lines.push(`[工具结果] ${content || output}`)
    else if (type === 'error') lines.push(`[错误] ${content}`)
    else if (type === 'log') lines.push(`[日志] ${content}`)
  }
  const parts = [
    '## 任务接管',
    `你接管了 Issue #${input.issueNumber} 的 ${input.agentType} 任务。`,
    `仓库: ${input.repo}`,
    `技能: ${input.skill}`,
    `原任务: ${input.taskId}`,
    ''
  ]
  if (lines.length) {
    parts.push(`## 原任务执行日志（最近 ${input.messages.length} 条）`, '', lines.join('\n').slice(-8000), '')
  }
  if (input.originalPrompt) {
    parts.push('## 原始任务 Prompt', '', input.originalPrompt.slice(-4000), '')
  }
  parts.push(`请基于以上上下文继续处理 Issue #${input.issueNumber}。`)
  return parts.join('\n')
}

export async function fetchTakeoverBundle(
  client: GrapeClient,
  params: {
    platform?: string
    owner: string
    repo: string
    issueNumber: string
    agentType: string
    host: string
    hostInfo: HostInfo
  }
): Promise<TakeoverBundleOutcome> {
  const fullRepo = `${params.owner}/${params.repo}`
  const repoKey = repoKeyFor(params.platform, fullRepo)
  const api = await client.rawCall('POST', '/api/takeover/sessions', {
    body: {
      repo_key: repoKey,
      issue_id: String(params.issueNumber).replace(/^#/, ''),
      agent_type: params.agentType,
      host: params.host,
      host_os: params.hostInfo.os,
      host_arch: params.hostInfo.arch,
      host_shell: params.hostInfo.shell,
      client_version: '0.1.0'
    },
    timeoutMs: 45_000
  })

  if (api.ok) {
    const data = api.data
    const takeoverId = String(data.takeover_id || '')
    return {
      ok: true,
      status: api.status,
      code: '',
      message: '',
      requestId: api.requestId,
      degraded: false,
      notice: '',
      takeoverId,
      bundle: data,
      cancelOk: data.cancel_ok !== false,
      cancelError: String(data.cancel_error || '')
    }
  }

  if (api.status !== 404 && api.status !== 405) {
    const msg =
      String(api.data.message || api.data.error || api.data.detail || '') ||
      `接管失败（HTTP ${api.status}）`
    return {
      ok: false,
      status: api.status,
      code: String(api.data.code || api.data.error_code || 'takeover_failed'),
      message: msg,
      requestId: api.requestId,
      degraded: false,
      notice: '',
      takeoverId: '',
      bundle: {},
      cancelOk: false,
      cancelError: ''
    }
  }

  // Fallback for legacy servers without /api/takeover/sessions
  const qs = new URLSearchParams({
    repo: fullRepo,
    repo_key: repoKey,
    issue_number: String(params.issueNumber).replace(/^#/, ''),
    agent_type: params.agentType
  })
  const legacy = await client.rawCall('GET', `/api/runtime/issues/takeover-context?${qs.toString()}`, {
    timeoutMs: 30_000
  })
  if (!legacy.ok) {
    return {
      ok: false,
      status: legacy.status,
      code: 'legacy_takeover_failed',
      message:
        String(legacy.data.message || legacy.data.detail || '') ||
        '服务端不支持接管接口',
      requestId: legacy.requestId,
      degraded: true,
      notice: '',
      takeoverId: '',
      bundle: {},
      cancelOk: false,
      cancelError: ''
    }
  }
  const ctx = legacy.data
  const taskId = String(ctx.task_id || '')
  const agentType = String(ctx.agent_type || params.agentType)
  const skill = String(ctx.skill || agentType)
  const messages = Array.isArray(ctx.messages)
    ? (ctx.messages as Array<{ type?: string; tool?: string; content?: string; output?: string }>)
    : []
  let envExtra: Record<string, string> = {}
  if (ctx.env_extra && typeof ctx.env_extra === 'object') {
    envExtra = ctx.env_extra as Record<string, string>
  } else if (typeof ctx.env_extra === 'string') {
    try {
      envExtra = JSON.parse(ctx.env_extra) as Record<string, string>
    } catch {
      envExtra = {}
    }
  }
  const takeoverId = `legacy:${taskId}`
  return {
    ok: true,
    status: 200,
    code: '',
    message: '',
    requestId: legacy.requestId,
    degraded: true,
    notice: '服务端版本较旧，已降级到旧接管协议',
    takeoverId,
    bundle: {
      takeover_id: takeoverId,
      workspace: { cwd_hint: String(ctx.cwd || '') },
      env: envExtra,
      instructions: {
        prompt: buildLegacyPrompt({
          repo: fullRepo,
          issueNumber: params.issueNumber,
          agentType,
          skill,
          taskId,
          messages,
          originalPrompt: String(ctx.prompt || '')
        })
      },
      history: { messages },
      task: { id: taskId, agent_type: agentType, skill },
      warnings: ['legacy server: server-rendered scripts unavailable']
    },
    cancelOk: true,
    cancelError: ''
  }
}

export function normalizeTakeoverSessions(raw: unknown): TakeoverSessionItem[] {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  const list = Array.isArray(raw) ? raw : Array.isArray(obj.sessions) ? obj.sessions : []
  return list
    .map((item): TakeoverSessionItem | null => {
      if (!item || typeof item !== 'object') return null
      const o = item as Record<string, unknown>
      const id = String(o.id || '')
      if (!id) return null
      return {
        id,
        repoKey: String(o.repo_key || ''),
        issueId: String(o.issue_id || ''),
        agentType: String(o.agent_type || ''),
        status: String(o.status || ''),
        username: String(o.username || ''),
        host: String(o.host || ''),
        clientSession: String(o.client_session || ''),
        workspaceCwd: String(o.workspace_cwd || ''),
        createdAt: String(o.created_at || ''),
        updatedAt: String(o.updated_at || '')
      }
    })
    .filter((s): s is TakeoverSessionItem => s !== null)
}

export function isLegacyTakeoverId(tid: string): boolean {
  return String(tid || '').startsWith('legacy:')
}

export function evaluateRedispatchGuard(input: {
  event: { repo_key?: string; issue_id?: string } | null
  sessions?: Array<{ id?: string; username?: string; agent_type?: string; issue_id?: string }> | null
}): { blocked: boolean; message: string } {
  const bare = (v: unknown) => String(v ?? '').replace(/^#/, '').trim().replace(/^0+(?=\d)/, '')
  const issueId = bare(input.event?.issue_id)
  if (!input.event || !issueId) return { blocked: false, message: '' }
  const sessions = (input.sessions ?? []).filter((s) => {
    const raw = bare(s.issue_id)
    return !raw || raw === issueId
  })
  if (!sessions.length) return { blocked: false, message: '' }
  const first = sessions[0]
  const detail = [
    first.agent_type ? `${first.agent_type} 节点` : '',
    first.username ? `@${first.username}` : '',
    first.id ? `takeover=${first.id}` : ''
  ]
    .filter(Boolean)
    .join(' · ')
  return {
    blocked: true,
    message: `该 issue 正被接管${detail ? `（${detail}）` : ''}：接管期间平台暂停自动派发，请先「确认完成」或「放弃接管」，再重新派发。`
  }
}
