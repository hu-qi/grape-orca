import { existsSync, mkdirSync, symlinkSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { OrcaWorkerApi } from 'orca/worker'
import { ensureAuthFile } from './auth-file'
import { repoKeyFor } from './focus'
import { GrapeClient, GrapeHttpError, normalizeRepos } from './grape-http'
import { detectHostInfo } from './host-os'
import {
  findPython,
  installLayout,
  readLocalWorker,
  resolveGrapeBin,
  runLocal,
  type LocalWorkerFacts
} from './local-runtime'
import { derivePipelineViewFromData, projectSceneNodes } from './pipeline-model'
import type {
  AgentProbeItem,
  AgentProbeResult,
  ConnectionStatus,
  DispatchRecord,
  OrcaTargets,
  PinCardState,
  PinRef,
  PluginSettingsSnapshot,
  RepoIssueItem,
  ReposListResult
} from './protocol'
import { buildReposDiagnostics, redactSensitiveText, summarizeViewer } from './repo-diagnostics'
import { buildDispatchPrompt } from './task-view'

export const SECRET_TOKEN = 'grape-token'
export const STORAGE_PINS = 'pins'
export const STORAGE_REPOS_CACHE = 'reposCache'
export const STORAGE_DISPATCHES = 'dispatches'
export const STORAGE_CHECKED_AT = 'checkedAt'
export const MAX_PINS = 10
export const MAX_DISPATCHES = 50
export const PIN_CACHE_TTL_MS = 18_000
export const SCENE_CACHE_TTL_MS = 300_000
export const REPOS_CACHE_TTL_MS = 300_000

export const DEFAULT_SETTINGS: PluginSettingsSnapshot = {
  baseUrl: '',
  defaultAgent: 'atomcode -y',
  fallbackAgent: 'claude',
  deviceName: '',
  statusFilter: '',
  repoKeyFilter: '',
  extraInstructions: '',
  autoWriteBack: true,
  writeBackStatus: 'pending_review',
  autoWatchOnCreate: true,
  maxBatch: 3,
  vcsHost: '',
  injectAgentEnv: true,
  takeoverRoot: ''
}

export async function readAllSettings(orca: OrcaWorkerApi): Promise<PluginSettingsSnapshot> {
  const raw = (await orca.settings.get()) as Record<string, unknown>
  const str = (k: string, fb = '') => (typeof raw[k] === 'string' ? (raw[k] as string).trim() : fb)
  const bool = (k: string, fb: boolean) => (typeof raw[k] === 'boolean' ? (raw[k] as boolean) : fb)
  const num = (k: string, fb: number) =>
    typeof raw[k] === 'number' && Number.isFinite(raw[k]) ? (raw[k] as number) : fb
  return {
    baseUrl: str('baseUrl'),
    defaultAgent: str('defaultAgent', DEFAULT_SETTINGS.defaultAgent) || 'atomcode -y',
    fallbackAgent: str('fallbackAgent', DEFAULT_SETTINGS.fallbackAgent) || 'claude',
    deviceName: str('deviceName'),
    statusFilter: str('statusFilter'),
    repoKeyFilter: str('repoKeyFilter'),
    extraInstructions: str('extraInstructions'),
    autoWriteBack: bool('autoWriteBack', true),
    writeBackStatus: str('writeBackStatus', 'pending_review'),
    autoWatchOnCreate: bool('autoWatchOnCreate', true),
    maxBatch: Math.min(Math.max(Math.trunc(num('maxBatch', 3)), 1), 8),
    vcsHost: str('vcsHost'),
    injectAgentEnv: bool('injectAgentEnv', true),
    takeoverRoot: str('takeoverRoot')
  }
}

export async function readConnection(
  orca: OrcaWorkerApi
): Promise<{ baseUrl: string; token: string; settings: PluginSettingsSnapshot }> {
  const [settings, secret] = await Promise.all([
    readAllSettings(orca),
    orca.secrets.get(SECRET_TOKEN)
  ])
  return {
    baseUrl: settings.baseUrl.replace(/\/+$/, ''),
    token: String(secret ?? '').trim(),
    settings
  }
}

export async function buildConnectionStatus(
  orca: OrcaWorkerApi,
  pluginVersion: string,
  patch: { reachable?: boolean; error?: string | null; checkedAt?: number | null } = {}
): Promise<ConnectionStatus> {
  const [{ baseUrl, token }, checkedAtRaw] = await Promise.all([
    readConnection(orca),
    orca.storage.get(STORAGE_CHECKED_AT)
  ])
  const checkedAt =
    patch.checkedAt !== undefined
      ? patch.checkedAt
      : typeof checkedAtRaw === 'number' && checkedAtRaw > 0
        ? checkedAtRaw
        : null
  return {
    configured: Boolean(baseUrl && token),
    baseUrl,
    hasToken: Boolean(token),
    reachable: patch.reachable ?? (patch.error ? false : checkedAt !== null),
    checkedAt,
    error: patch.error ?? null,
    pluginVersion,
    orcaVersion: String(process.env.ORCA_APP_VERSION || `${orca.api.major}.${orca.api.minor}`)
  }
}

export function clientFor(baseUrl: string, token: string, fetchImpl?: typeof fetch): GrapeClient {
  if (!baseUrl) {
    throw new GrapeHttpError('未配置 Grape 服务地址（baseUrl）。', 'invalid_base_url')
  }
  if (!token) {
    throw new GrapeHttpError('未配置 Grape API Key（grape_...）。', 'unauthorized')
  }
  return new GrapeClient({ baseUrl, token, fetchImpl })
}

export async function readStoredJson<T>(orca: OrcaWorkerApi, key: string, fallback: T): Promise<T> {
  const raw = await orca.storage.get(key)
  if (typeof raw !== 'string' || !raw) return fallback
  try {
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

export async function writeStoredJson(orca: OrcaWorkerApi, key: string, value: unknown): Promise<void> {
  await orca.storage.set(key, JSON.stringify(value))
}

export async function readPins(orca: OrcaWorkerApi): Promise<PinRef[]> {
  const list = await readStoredJson<PinRef[]>(orca, STORAGE_PINS, [])
  return Array.isArray(list) ? list : []
}

export async function writePins(orca: OrcaWorkerApi, pins: PinRef[]): Promise<void> {
  await writeStoredJson(orca, STORAGE_PINS, pins.slice(0, MAX_PINS))
}

export function pinKeyOf(input: { platform?: string; owner: string; repo: string; number: string }): string {
  const plat = (input.platform || 'gitcode').toLowerCase()
  const num = String(input.number).replace(/^#/, '').trim()
  return `${plat}:${input.owner}/${input.repo}#${num}`
}

export async function readDispatches(orca: OrcaWorkerApi): Promise<DispatchRecord[]> {
  const list = await readStoredJson<DispatchRecord[]>(orca, STORAGE_DISPATCHES, [])
  return Array.isArray(list) ? list : []
}

export async function writeDispatches(orca: OrcaWorkerApi, records: DispatchRecord[]): Promise<void> {
  await writeStoredJson(orca, STORAGE_DISPATCHES, records.slice(0, MAX_DISPATCHES))
}

export function replaceDispatch(records: DispatchRecord[], next: DispatchRecord): DispatchRecord[] {
  return [next, ...records.filter((r) => r.issueKey !== next.issueKey)]
}

export async function fetchPipelineWithScene(
  client: GrapeClient,
  sceneCache: Map<string, { at: number; nodes: ReturnType<typeof projectSceneNodes>; sceneName: string }>,
  owner: string,
  repo: string,
  number: string
) {
  const rawPipe = await client.issuePipeline(owner, repo, number)
  let sceneId = String(rawPipe.scene_id || '')
  let sceneName = String(rawPipe.scene_name || '')
  if (!sceneId) {
    const detail = await client.issueDetail(owner, repo, number).catch(() => null)
    if (detail) {
      sceneId = String(detail.scene_id || '')
      sceneName = String(detail.scene_name || sceneName)
    }
    if (!sceneId) sceneId = 'default'
  }

  const cacheKey = `${owner}/${repo}#${sceneId}`
  const cached = sceneCache.get(cacheKey)
  let sceneNodes = cached && Date.now() - cached.at < SCENE_CACHE_TTL_MS ? cached.nodes : null
  if (!sceneNodes) {
    const sceneRaw = await client.sceneDetail(sceneId, `${owner}/${repo}`).catch(() => null)
    if (sceneRaw) {
      sceneNodes = projectSceneNodes(sceneRaw)
      sceneName = String(sceneRaw.display_name || sceneRaw.name || sceneName)
      sceneCache.set(cacheKey, { at: Date.now(), nodes: sceneNodes, sceneName })
    }
  } else if (cached?.sceneName) {
    sceneName = cached.sceneName
  }

  const enriched = sceneNodes
    ? { ...rawPipe, scene_id: sceneId, scene_name: sceneName, scene_nodes: sceneNodes }
    : { ...rawPipe, scene_id: sceneId, scene_name: sceneName }
  const view = derivePipelineViewFromData(enriched)
  return { view, sceneId, sceneName: view.scene || sceneName, sceneUnknown: view.sceneUnknown, raw: enriched }
}

export async function refreshPinsSnapshot(
  orca: OrcaWorkerApi,
  client: GrapeClient | null,
  sceneCache: Map<string, { at: number; nodes: ReturnType<typeof projectSceneNodes>; sceneName: string }>,
  pinCache: Map<string, PinCardState>,
  force = false
): Promise<PinCardState[]> {
  const refs = await readPins(orca)
  if (!client) {
    return refs.map((ref) => ({
      ...ref,
      loading: false,
      error: null,
      stale: true,
      updatedAt: null,
      url: '',
      view: pinCache.get(ref.key)?.view ?? null
    }))
  }

  const results = await Promise.all(
    refs.map(async (ref): Promise<PinCardState> => {
      const prev = pinCache.get(ref.key)
      if (!force && prev && prev.updatedAt && Date.now() - prev.updatedAt < PIN_CACHE_TTL_MS && !prev.error) {
        return prev
      }
      try {
        const pipe = await fetchPipelineWithScene(client, sceneCache, ref.owner, ref.repo, ref.number)
        const card: PinCardState = {
          ...ref,
          loading: false,
          error: null,
          stale: false,
          updatedAt: Date.now(),
          url: `${client.baseUrl}/app/${encodeURIComponent(ref.owner)}/${encodeURIComponent(ref.repo)}/#pipe/${encodeURIComponent(ref.number)}`,
          view: pipe.view
        }
        pinCache.set(ref.key, card)
        return card
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err)
        const card: PinCardState = {
          ...ref,
          loading: false,
          error: message,
          stale: Boolean(prev?.view),
          updatedAt: prev?.updatedAt ?? null,
          url: prev?.url ?? `${client.baseUrl}/app/${encodeURIComponent(ref.owner)}/${encodeURIComponent(ref.repo)}/#pipe/${encodeURIComponent(ref.number)}`,
          view: prev?.view ?? null
        }
        pinCache.set(ref.key, card)
        return card
      }
    })
  )
  return results
}

export async function loadReposSnapshot(
  orca: OrcaWorkerApi,
  client: GrapeClient,
  force = false
): Promise<ReposListResult> {
  if (!force) {
    const cached = await readStoredJson<ReposListResult | null>(orca, STORAGE_REPOS_CACHE, null)
    if (cached && Date.now() - cached.fetchedAt < REPOS_CACHE_TTL_MS) {
      return { ...cached, fromCache: true }
    }
  }
  const raw = await client.reposManaged()
  const repos = normalizeRepos(raw)
  let viewer = null
  if (repos.length === 0) {
    const [profile, orgs] = await Promise.all([
      client.authProfile().catch(() => null),
      client.orgsList().catch(() => null)
    ])
    viewer = summarizeViewer(profile, orgs)
  }
  const diagnostics = buildReposDiagnostics(raw, { viewer })
  const result: ReposListResult = {
    repos,
    diagnostics,
    baseUrl: client.baseUrl,
    fetchedAt: Date.now(),
    fromCache: false
  }
  await writeStoredJson(orca, STORAGE_REPOS_CACHE, result)
  return result
}

export async function readOrcaTargets(orca: OrcaWorkerApi): Promise<OrcaTargets> {
  const [projects, ctx, list] = await Promise.all([
    orca.host.call('project.list'),
    orca.host.call('workspace.readContext'),
    orca.host.call('workspace.list')
  ])
  const focusedRow =
    ctx?.workspaceId !== undefined
      ? list.workspaces.find((w) => w.id === ctx.workspaceId)
      : undefined
  const focusedProject = focusedRow?.projectId
    ? projects.projects.find((p) => p.id === focusedRow.projectId)
    : undefined

  return {
    projects: projects.projects
      .filter((p) => p.kind === 'git')
      .map((p) => ({ id: p.id, name: p.name, hostId: p.hostId, path: p.path })),
    workspaces: list.workspaces.map((w) => ({
      id: w.id,
      name: w.name,
      kind: w.kind,
      projectId: w.projectId ?? null,
      path: w.path,
      branch: w.branch ?? null,
      hostId: w.hostId
    })),
    focused:
      ctx?.workspaceId
        ? {
            workspaceId: ctx.workspaceId,
            displayName: ctx.displayName || focusedRow?.name || '',
            branch: ctx.branch || focusedRow?.branch || '',
            projectId: focusedRow?.projectId ?? null,
            projectName: focusedProject?.name ?? focusedRow?.project ?? null,
            kind: focusedProject?.kind ?? null
          }
        : null
  }
}

export function branchNameForIssue(number: string, title: string): string {
  const slug = String(title || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 36)
  const cleanNum = String(number).replace(/^#/, '').replace(/[^a-zA-Z0-9_-]/g, '')
  return `grape/${cleanNum}${slug ? `-${slug}` : ''}`
}

export const ORCA_BUILTIN_AGENTS: ReadonlyArray<{ id: string; label: string; bin: string }> = [
  { id: 'claude', label: 'Claude Code', bin: 'claude' },
  { id: 'codex', label: 'Codex', bin: 'codex' },
  { id: 'gemini', label: 'Gemini CLI', bin: 'gemini' },
  { id: 'cursor', label: 'Cursor CLI', bin: 'cursor' },
  { id: 'qwen-code', label: 'Qwen Code', bin: 'qwen' },
  { id: 'opencode', label: 'OpenCode', bin: 'opencode' },
  { id: 'dsh', label: 'DSH', bin: 'dsh' },
  { id: 'kimi', label: 'Kimi CLI', bin: 'kimi' },
  { id: 'qoder', label: 'Qoder', bin: 'qoder' },
  { id: 'kiro', label: 'Kiro', bin: 'kiro' }
]

const ORCA_BUILTIN_ID_SET = new Set(ORCA_BUILTIN_AGENTS.map((a) => a.id))

export function isOrcaBuiltinAgent(agent: string): boolean {
  return ORCA_BUILTIN_ID_SET.has(agent.trim())
}

export function isAtomcodeCommand(agent: string): boolean {
  const trimmed = agent.trim()
  return trimmed === 'atomcode -y' || trimmed === 'atomcode'
}

function findLocalBinary(binName: string): string | undefined {
  const clean = binName.trim().split(/\s+/)[0] || ''
  if (!clean) return undefined
  const candidates = [
    join(homedir(), '.local/bin', clean),
    join('/opt/homebrew/bin', clean),
    join('/usr/local/bin', clean)
  ]
  for (const p of candidates) {
    if (existsSync(p)) return p
  }
  const res = runLocal('which', [clean])
  if (res.ok && res.stdout.trim()) return res.stdout.trim().split('\n')[0]?.trim()
  return undefined
}

export function probeLocalAgents(): AgentProbeResult {
  const agents: AgentProbeItem[] = ORCA_BUILTIN_AGENTS.map((a) => {
    const binPath = findLocalBinary(a.bin)
    return {
      id: a.id,
      label: a.label,
      installed: Boolean(binPath),
      ...(binPath ? { binPath } : {})
    }
  })
  return {
    agents,
    atomcodeAvailable: Boolean(findLocalBinary('atomcode')),
    probedAt: Date.now()
  }
}

function shellQuote(val: string): string {
  return `'${val.replace(/'/g, "'\\''")}'`
}

async function buildTerminalAgentCommand(orca: OrcaWorkerApi, command: string): Promise<string> {
  try {
    const { baseUrl, token, settings } = await readConnection(orca)
    if (!settings.injectAgentEnv || !baseUrl) return command
    const envPairs: string[] = [
      `GRAPE_BASE_URL=${shellQuote(baseUrl)}`,
      `GRAPE_SERVER_URL=${shellQuote(baseUrl)}`
    ]
    if (token) {
      const authFile = ensureAuthFile(token)
      if (authFile) envPairs.push(`GRAPE_AUTH_FILE=${shellQuote(authFile)}`)
    }
    return `env ${envPairs.join(' ')} ${command}`
  } catch {
    return command
  }
}

async function waitForTerminalReady(orca: OrcaWorkerApi, terminalId: string): Promise<void> {
  const deadline = Date.now() + 4_500
  let sawOutput = false
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 250))
    try {
      const res = await orca.host.call('terminal.read', { terminalId, maxLines: 40 })
      const nonEmpty = res.lines.some((l) => l.trim().length > 0)
      if (nonEmpty) {
        if (sawOutput) return
        sawOutput = true
      }
    } catch {
      // terminal.read unavailable (e.g. older host or mock): wait one more beat and proceed
      await new Promise((r) => setTimeout(r, 350))
      return
    }
  }
}

/**
 * Launch an agent in an Orca workspace.
 * Built-in Orca agent IDs use `agent.launch` directly; custom/terminal commands
 * (including `atomcode -y`) run via `terminal.create` + `terminal.sendText` on local hosts
 * and fall back to Orca's native `agent.launch` (`fallbackAgent`, default `claude`) when unavailable.
 */
export async function launchWorkspaceAgent(
  orca: OrcaWorkerApi,
  opts: {
    workspaceId: string
    issueNumber: string
    agent: string
    prompt: string
    fallbackAgent?: string
    remoteHost?: boolean
  }
): Promise<{ terminalId: string; agent: string; usedFallback: boolean }> {
  const chosen = opts.agent.trim() || 'atomcode -y'
  const fallback = (opts.fallbackAgent || 'claude').trim()

  if (!isOrcaBuiltinAgent(chosen)) {
    const binToken = chosen.split(/\s+/)[0] || 'atomcode'
    if (!opts.remoteHost && findLocalBinary(binToken)) {
      try {
        const fullCommand = await buildTerminalAgentCommand(orca, chosen)
        const created = await orca.host.call('terminal.create', {
          workspaceId: opts.workspaceId,
          title: `${binToken} #${opts.issueNumber}`,
          command: fullCommand
        })
        await waitForTerminalReady(orca, created.terminalId)
        await orca.host
          .call('terminal.sendText', {
            terminalId: created.terminalId,
            text: opts.prompt,
            enter: true
          })
          .catch(() => {})
        return { terminalId: created.terminalId, agent: chosen, usedFallback: false }
      } catch {
        // Fall through to Orca native agent.launch
      }
    }
    const launched = await orca.host.call('agent.launch', {
      workspaceId: opts.workspaceId,
      agent: fallback,
      prompt: opts.prompt
    })
    return { terminalId: launched.terminalId, agent: fallback, usedFallback: true }
  }

  const launched = await orca.host.call('agent.launch', {
    workspaceId: opts.workspaceId,
    agent: chosen,
    prompt: opts.prompt
  })
  return { terminalId: launched.terminalId, agent: chosen, usedFallback: false }
}

export async function dispatchSingleIssue(
  orca: OrcaWorkerApi,
  input: {
    repoKey: string
    number: string
    issueId: number
    title: string
    stage?: string
    sceneName?: string
    status?: string
    description?: string
    agent?: string
  }
): Promise<DispatchRecord> {
  const settings = await readAllSettings(orca)
  const ctx = await orca.host.call('workspace.readContext')
  if (!ctx?.workspaceId) {
    throw new Error('当前没有聚焦的 Orca 工作区，请先打开对应仓库的工作区。')
  }
  const chosenAgent = (input.agent || settings.defaultAgent || 'atomcode -y').trim()
  const issueLike: Pick<
    RepoIssueItem,
    'repoKey' | 'number' | 'title' | 'status' | 'stage' | 'sceneName' | 'description'
  > = {
    repoKey: input.repoKey,
    number: input.number,
    title: input.title,
    status: input.status || 'active',
    stage: input.stage || '',
    sceneName: input.sceneName || '',
    description: input.description || ''
  }
  const prompt = buildDispatchPrompt(issueLike, settings.extraInstructions)
  const launched = await launchWorkspaceAgent(orca, {
    workspaceId: ctx.workspaceId,
    issueNumber: input.number,
    agent: chosenAgent,
    prompt,
    fallbackAgent: settings.fallbackAgent || 'claude'
  })
  await orca.host.call('workspace.open', { workspaceId: ctx.workspaceId }).catch(() => {})
  await orca.host
    .call('notifications.show', {
      title: `Grape #${input.number}`,
      body: launched.usedFallback
        ? `atomcode 不可用，已使用 Orca (${launched.agent}) 在 ${ctx.displayName || '当前工作区'} 启动`
        : `${launched.agent} 已在 ${ctx.displayName || '当前工作区'} 启动`
    })
    .catch(() => {})

  const record: DispatchRecord = {
    issueKey: `${input.repoKey}#${input.number}`,
    issueId: input.issueId,
    repoKey: input.repoKey,
    number: input.number,
    title: input.title,
    workspaceId: ctx.workspaceId,
    workspaceName: ctx.displayName || ctx.branch || 'workspace',
    terminalId: launched.terminalId,
    agent: launched.agent,
    dispatchedAt: Date.now(),
    state: 'running'
  }
  await writeDispatches(orca, replaceDispatch(await readDispatches(orca), record))
  return record
}

export async function writeBackDispatchRecord(
  orca: OrcaWorkerApi,
  record: DispatchRecord,
  outcome?: string,
  fetchImpl?: typeof fetch
): Promise<{ issueKey: string; status: string; commentPosted: boolean; error?: string }> {
  if (record.state === 'written-back') {
    return {
      issueKey: record.issueKey,
      status: record.writeBackStatus ?? '',
      commentPosted: false,
      error: '已回写过，不重复写入'
    }
  }
  const { baseUrl, token, settings } = await readConnection(orca)
  const status = settings.writeBackStatus
  const records = await readDispatches(orca)
  let commentPosted = false
  let statusUpdated = false
  let statusNote = ''
  try {
    const client = clientFor(baseUrl, token, fetchImpl)
    if (record.issueId <= 0) {
      throw new Error('该派发记录缺少内部 issueId，无法回写 Grape')
    }
    if (status) {
      try {
        await client.setStatus(record.issueId, status)
        statusUpdated = true
      } catch (statusErr) {
        if (statusErr instanceof GrapeHttpError && (statusErr.status === 403 || statusErr.status === 400)) {
          statusNote = `状态未变更（${statusErr.message}）`
        } else {
          throw statusErr
        }
      }
    }
    const now = Date.now()
    let error: string | undefined = statusNote || undefined
    try {
      const msg = [
        `Orca agent ${record.agent} finished ${record.issueKey} in workspace "${record.workspaceName}".`,
        outcome ? `Agent outcome: ${outcome}.` : '',
        statusUpdated
          ? `Status updated to ${status} by grape-orca at ${new Date(now).toISOString()}.`
          : `Reported by grape-orca at ${new Date(now).toISOString()}${statusNote ? ` (${statusNote})` : ''}.`
      ]
        .filter(Boolean)
        .join('\n')
      await client.clarify(record.issueId, msg)
      commentPosted = true
    } catch (clarifyErr) {
      const cMsg = clarifyErr instanceof Error ? clarifyErr.message : String(clarifyErr)
      error = statusNote ? `${statusNote}；评论失败：${cMsg}` : cMsg
    }
    if (!statusUpdated && !commentPosted) {
      throw new Error(error || '状态更新与评论回写均未成功')
    }
    const next: DispatchRecord = {
      ...record,
      state: 'written-back',
      writeBackAt: now,
      writeBackStatus: statusUpdated ? status : '',
      ...(error ? { writeBackError: error } : { writeBackError: '' })
    }
    await writeDispatches(orca, replaceDispatch(records, next))
    return { issueKey: record.issueKey, status: statusUpdated ? status : '', commentPosted, error }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    await writeDispatches(
      orca,
      replaceDispatch(records, { ...record, state: 'failed', writeBackError: message })
    )
    return { issueKey: record.issueKey, status, commentPosted, error: message }
  }
}

export async function updateStatusBarSummary(
  orca: OrcaWorkerApi,
  pins: PinCardState[],
  workerOnline: boolean | null
): Promise<void> {
  const activeCount = pins.filter((p) => p.view?.executing).length
  const failedCount = pins.filter((p) => p.view?.overallCode === 3).length
  const text =
    failedCount > 0
      ? `Grape !${failedCount}`
      : activeCount > 0
        ? `Grape ${activeCount}`
        : pins.length > 0
          ? `Grape ${pins.length}`
          : 'Grape'
  const tone =
    failedCount > 0
      ? 'danger'
      : activeCount > 0
        ? 'accent'
        : workerOnline === false
          ? 'warning'
          : 'neutral'
  const tooltip = [
    `Grape: ${pins.length} 个观察中`,
    activeCount > 0 ? `${activeCount} 个推进中` : '',
    failedCount > 0 ? `${failedCount} 个失败` : '',
    workerOnline === true ? '本机 Worker 在线' : workerOnline === false ? '本机 Worker 未在线' : ''
  ]
    .filter(Boolean)
    .join(' · ')
    .slice(0, 256)
  await orca.host
    .call('statusBar.update', { id: 'grape-status', text: text.slice(0, 64), tone, tooltip })
    .catch(() => {})
}

export function installGrapeCliLocal(): { ok: boolean; version?: string; path?: string; skipped?: boolean; error?: string } {
  const layout = installLayout()
  const existing = runLocal(layout.grapeBin, ['--version'])
  if (existing.ok && existing.stdout.trim()) {
    return { ok: true, version: existing.stdout.trim(), path: layout.grapeBin, skipped: true }
  }
  const py = findPython()
  if (!py) {
    return { ok: false, error: '未找到可用的 Python 3.10+，请安装后重试。' }
  }
  if (!py.ok) {
    return { ok: false, error: `${py.version} 版本过低（通过 ${py.bin} 找到），需要 Python 3.10+。` }
  }
  mkdirSync(layout.installDir, { recursive: true })
  if (!existsSync(layout.venvPython)) {
    const mk = runLocal(py.bin, ['-m', 'venv', layout.venvDir], 60_000)
    if (!mk.ok) return { ok: false, error: `创建 venv 失败：${(mk.stderr || mk.error).slice(0, 240)}` }
  }
  if (!existsSync(layout.venvPip)) {
    return { ok: false, error: `venv 缺少 pip：${layout.venvPip}` }
  }
  const tarballUrl = 'https://raw.gitcode.com/grape-dev/grape-cli/archive/refs/heads/main.tar.gz'
  const ins = runLocal(layout.venvPip, ['install', '--quiet', '--no-cache-dir', tarballUrl], 180_000)
  if (!ins.ok) return { ok: false, error: `pip 安装 grape CLI 失败：${(ins.stderr || ins.error).slice(0, 300)}` }
  if (layout.linkPath) {
    try {
      if (!existsSync(layout.linkPath)) symlinkSync(layout.grapeBin, layout.linkPath)
    } catch {
      // Optional PATH symlink may need root.
    }
  }
  const ver = runLocal(layout.grapeBin, ['--version'])
  if (!ver.ok || !ver.stdout.trim()) {
    return { ok: false, error: `已安装但校验 --version 失败：${(ver.stderr || ver.error).slice(0, 200)}` }
  }
  return { ok: true, version: ver.stdout.trim(), path: layout.grapeBin }
}

export function probeGrapeCli(configuredBin = '', installedBin = ''): {
  available: boolean
  version: string
  bin: string
  binSource: string
  probeError: string
} {
  const res = resolveGrapeBin({
    configured: configuredBin,
    envValue: process.env.GRAPE_CLI_BIN,
    installed: installedBin
  })
  if (res.source === 'missing') {
    return {
      available: false,
      version: '',
      bin: res.bin,
      binSource: res.source,
      probeError: `未检测到 grape CLI（已尝试：${res.tried.join(', ')}）`
    }
  }
  const ver = runLocal(res.bin, ['--version'])
  return {
    available: ver.ok,
    version: ver.ok ? ver.stdout.trim() : '',
    bin: res.bin,
    binSource: res.source,
    probeError: ver.ok ? '' : redactSensitiveText((ver.stderr || ver.error || `exit ${ver.status}`).slice(0, 200))
  }
}

export function autoStartKey(local: LocalWorkerFacts): string {
  return local.deviceName || local.installDir || 'default'
}

export function buildRepoKey(platform: string | undefined, owner: string, repo: string): string {
  return repoKeyFor(platform, `${owner}/${repo}`)
}
