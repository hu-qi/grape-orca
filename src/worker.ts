import { readFileSync, writeFileSync } from 'node:fs'
import { homedir, hostname } from 'node:os'
import path from 'node:path'
import type { OrcaWorkerApi } from 'orca/worker'
import { cleanupStaleAuthDirs, disposeAuthFiles, ensureAuthFile } from './auth-file'
import { WorkerCredentialBridge } from './bridge'
import {
  cancelChatTask,
  createChatConversation,
  deleteChatConversation,
  ensureIssueConversation,
  getChatConfig,
  listChatConversations,
  listChatMessages,
  recallChatMessage,
  sendChatMessage,
  setChatEngine
} from './chat-api'
import { mergeEventPages, sliceEvents, EVENTS_MAX_LIMIT, EVENTS_PAGE_SIZE } from './event-page'
import { buildFeedbackRequest, normalizeFeedbackEnv, pageUserFeedback, validateFeedbackInput } from './feedback'
import { issueLinks, repoKeyFor } from './focus'
import {
  GrapeClient,
  GrapeHttpError,
  normalizeDashboard,
  normalizeIssueEventItem,
  normalizeRepoIssue
} from './grape-http'
import { detectHostInfo } from './host-os'
import { isValidIssueNumber, isValidIssueSearchQ, normalizeIssueNumber, normalizeIssueSearchQ } from './issue-number'
import {
  autoStartStatus,
  blockAutoStart,
  buildWorkerStartRecord,
  classifyWorkerState,
  clearAutoStartBlock,
  readLocalWorker,
  recordAutoStart,
  serverUrlMismatch,
  shouldAutoStartWorker,
  startLocalWorker,
  stopRuntimeAgent,
  workerLayout
} from './local-runtime'
import { projectSceneNodes } from './pipeline-model'
import type {
  DispatchRecord,
  IssueEventItem,
  PinCardState,
  PinRef,
  TakeoverStartResult,
  VersionGateSnapshot,
  WorkerCheckSnapshot,
  WorkerOnboardProgress
} from './protocol'
import { redactSensitiveText } from './repo-diagnostics'
import {
  collectGitArtifacts,
  evaluateRedispatchGuard,
  fetchTakeoverBundle,
  isLegacyTakeoverId,
  localizeTakeoverCwd,
  materializeBundleAssets,
  normalizeTakeoverSessions,
  prepareTakeoverWorkspace,
  removeTakeoverToken,
  resolveTakeoverRoot
} from './takeover'
import {
  buildCreateIssuePayload,
  buildDispatchPrompt,
  classifyHandoffResult,
  extractCreatedIssueNumber,
  findMineIssue,
  parseIssueActionId,
  projectHandoffTargets,
  projectScenesView,
  projectTaskView,
  validateCreateIssueInput,
  validateHandoffInput
} from './task-view'
import { buildVersionGateSnapshot } from './version-gate'
import {
  autoStartKey,
  branchNameForIssue,
  buildConnectionStatus,
  clientFor,
  dispatchSingleIssue,
  fetchPipelineWithScene,
  installGrapeCliLocal,
  isOrcaBuiltinAgent,
  launchWorkspaceAgent,
  loadReposSnapshot,
  MAX_PINS,
  PIN_CACHE_TTL_MS,
  pinKeyOf,
  probeGrapeCli,
  probeLocalAgents,
  readAllSettings,
  readConnection,
  readDispatches,
  readOrcaTargets,
  readPins,
  refreshPinsSnapshot,
  replaceDispatch,
  SECRET_TOKEN,
  STORAGE_CHECKED_AT,
  updateStatusBarSummary,
  writeBackDispatchRecord,
  writeDispatches,
  writePins
} from './worker-helpers'
import {
  decideOnboard,
  listCredentials,
  listServerDevices,
  matchCredential,
  mintCredential,
  readServerState,
  resolveOnboardDeviceName,
  revokeCredential,
  runOnboardTransaction,
  runWorkerInstall,
  sanitizeDeviceName,
  verifyDeviceOnline
} from './worker-onboard'

const VERSION_GATE_TTL_MS = 5 * 60 * 1000
const TAKEOVER_EVENT_MAP_LIMIT = 64

function readManifestVersion(): string {
  try {
    const raw = readFileSync(new URL('../orca-plugin.json', import.meta.url), 'utf8')
    const parsed = JSON.parse(raw) as { version?: string }
    return String(parsed.version || '0.1.0')
  } catch {
    return '0.1.0'
  }
}

let customFetchForTests: typeof fetch | undefined
export function useFetchForTests(fetchImpl: typeof fetch | undefined): void {
  customFetchForTests = fetchImpl
}

let activeBridge: WorkerCredentialBridge | null = null

export async function deactivate(): Promise<void> {
  if (activeBridge) {
    await activeBridge.stop().catch(() => {})
    activeBridge = null
  }
  disposeAuthFiles()
}

function sanitizeJson(v: unknown): unknown {
  if (v === undefined) return undefined
  if (v === null || typeof v === 'string' || typeof v === 'boolean') return v
  if (typeof v === 'number') return Number.isFinite(v) ? v : null
  if (Array.isArray(v)) return v.map((x) => sanitizeJson(x)).filter((x) => x !== undefined)
  if (typeof v === 'object') {
    const out: Record<string, unknown> = {}
    for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
      const cleaned = sanitizeJson(val)
      if (cleaned !== undefined) out[k] = cleaned
    }
    return out
  }
  return undefined
}

function extractApiErrorMsg(data: Record<string, unknown>, fallback: string): string {
  const msg = data.message
  if (typeof msg === 'string' && msg.trim()) return msg.trim()
  const err = data.error
  if (typeof err === 'string' && err.trim()) return err.trim()
  const detail = data.detail
  if (typeof detail === 'string' && detail.trim()) return detail.trim()
  if (detail && typeof detail === 'object') {
    const d = detail as Record<string, unknown>
    if (typeof d.message === 'string' && d.message.trim()) return d.message.trim()
    if (typeof d.error === 'string' && d.error.trim()) return d.error.trim()
  }
  return fallback
}

export default function activate(orca: OrcaWorkerApi): void {
  const handlePanel: typeof orca.panels.handle = ((name: string, fn: (i: unknown, c: unknown) => unknown) =>
    (orca.panels.handle as (n: string, f: (i: unknown, c: unknown) => Promise<unknown>) => ReturnType<typeof orca.panels.handle>)(
      name,
      async (input, ctx) => sanitizeJson(await fn(input, ctx))
    )) as typeof orca.panels.handle
  const pluginVersion = readManifestVersion()
  const sceneCache = new Map<
    string,
    { at: number; nodes: ReturnType<typeof projectSceneNodes>; sceneName: string }
  >()
  const pinCache = new Map<string, PinCardState>()
  const takeoverCwds = new Map<string, string>()
  const takeoverWorkspaces = new Map<string, { workspaceId: string; terminalId: string }>()
  let installedGrapeBin = ''
  let versionGateCache: { at: number; snap: VersionGateSnapshot } | null = null
  let onboardProgress: WorkerOnboardProgress | null = null
  let onboardStartedAt = 0
  let onboardInFlight = false
  let lastStartRecord: WorkerCheckSnapshot['lastStart'] = null

  // Warm synchronous cache for the 2s agent.launch.before hook.
  let warmCreds = { baseUrl: '', token: '', injectAgentEnv: true }
  const localWorkspaceIds = new Set<string>()
  const isLocalWorkspace = (w: { hostId: string | null; path: string }): boolean => {
    if (w.hostId !== null && w.hostId !== 'local') return false
    const lower = String(w.path || '').toLowerCase()
    return (
      !lower.startsWith('\\\\wsl.localhost\\') &&
      !lower.startsWith('\\\\wsl$\\') &&
      !lower.startsWith('//wsl.localhost/')
    )
  }

  const refreshWarmState = async (): Promise<void> => {
    try {
      const { baseUrl, token, settings } = await readConnection(orca)
      warmCreds = { baseUrl, token, injectAgentEnv: settings.injectAgentEnv }
      const ws = await orca.host.call('workspace.list').catch(() => null)
      if (ws) {
        localWorkspaceIds.clear()
        for (const item of ws.workspaces) {
          if (isLocalWorkspace(item)) localWorkspaceIds.add(item.id)
        }
      }
    } catch {
      // Ignore startup warm errors (e.g. unit test mocks without workspace.list).
    }
  }

  cleanupStaleAuthDirs()
  void refreshWarmState()

  activeBridge = new WorkerCredentialBridge(() => ({
    baseUrl: warmCreds.baseUrl,
    token: warmCreds.token
  }))
  void activeBridge.start().catch((err) => {
    orca.log(`bridge start skipped: ${err instanceof Error ? err.message : String(err)}`)
  })

  orca.settings.onDidChange(() => {
    void refreshWarmState()
  })

  const getClient = async (): Promise<{ client: GrapeClient; baseUrl: string; token: string }> => {
    const { baseUrl, token } = await readConnection(orca)
    warmCreds.baseUrl = baseUrl
    warmCreds.token = token
    return { client: clientFor(baseUrl, token, customFetchForTests), baseUrl, token }
  }

  // --- Hook: inject GRAPE_BASE_URL + 0600 GRAPE_AUTH_FILE into local Orca agent launches ---
  orca.hooks.on('agent.launch.before', (event, next) => {
    if (!warmCreds.injectAgentEnv || !warmCreds.baseUrl || !warmCreds.token) return
    if (!event.workspaceId || !localWorkspaceIds.has(event.workspaceId)) return
    const nextEnv = { ...event.env }
    if (!nextEnv.GRAPE_BASE_URL) nextEnv.GRAPE_BASE_URL = warmCreds.baseUrl
    if (!nextEnv.GRAPE_SERVER_URL) nextEnv.GRAPE_SERVER_URL = warmCreds.baseUrl
    // Never overwrite task-scoped session credentials.
    if (!nextEnv.GRAPE_AUTH_FILE && !nextEnv.GRAPE_SESSION_TOKEN) {
      const authFile = ensureAuthFile(warmCreds.token)
      if (authFile) nextEnv.GRAPE_AUTH_FILE = authFile
    }
    return next({ ...event, env: nextEnv })
  })

  // --- Connection & Settings ---
  handlePanel('grape.connection.get', async () => buildConnectionStatus(orca, pluginVersion))

  handlePanel('grape.connection.save', async ({ baseUrl, token }) => {
    const client = clientFor(baseUrl, token ?? (await orca.secrets.get(SECRET_TOKEN)) ?? '', customFetchForTests)
    await orca.settings.set('baseUrl', client.baseUrl)
    if (token !== undefined && token.trim() !== '') {
      await orca.secrets.set(SECRET_TOKEN, token.trim())
    }
    await refreshWarmState()
    try {
      await client.reposManaged()
      const now = Date.now()
      await orca.storage.set(STORAGE_CHECKED_AT, now)
      const status = await buildConnectionStatus(orca, pluginVersion, { reachable: true, checkedAt: now, error: null })
      orca.panels.post('grape.connection.changed', status)
      return status
    } catch (err) {
      const status = await buildConnectionStatus(orca, pluginVersion, {
        reachable: false,
        error: err instanceof Error ? err.message : String(err)
      })
      orca.panels.post('grape.connection.changed', status)
      return status
    }
  })

  handlePanel('grape.connection.clear', async () => {
    await orca.secrets.delete(SECRET_TOKEN)
    await orca.settings.set('baseUrl', '')
    await orca.storage.delete(STORAGE_CHECKED_AT)
    await refreshWarmState()
    const status = await buildConnectionStatus(orca, pluginVersion, {
      reachable: false,
      checkedAt: null,
      error: null
    })
    orca.panels.post('grape.connection.changed', status)
    return status
  })

  handlePanel('grape.settings.get', async () => readAllSettings(orca))

  handlePanel('grape.settings.set', async (patch) => {
    for (const [key, value] of Object.entries(patch ?? {})) {
      if (value !== undefined) await orca.settings.set(key, value)
    }
    await refreshWarmState()
    return readAllSettings(orca)
  })

  handlePanel('grape.agents.probe', async () => probeLocalAgents())

  handlePanel('grape.versionGate.get', async (input) => {
    const { force } = input ?? {}
    if (!force && versionGateCache && Date.now() - versionGateCache.at < VERSION_GATE_TTL_MS) {
      return versionGateCache.snap
    }
    const { baseUrl, token } = await readConnection(orca)
    if (!baseUrl || !token) return buildVersionGateSnapshot({ installed: pluginVersion })
    try {
      const client = clientFor(baseUrl, token, customFetchForTests)
      const res = await client.versionGate()
      if (!res.ok) {
        return versionGateCache
          ? { ...versionGateCache.snap, stale: true }
          : buildVersionGateSnapshot({ installed: pluginVersion })
      }
      const snap = buildVersionGateSnapshot({ installed: pluginVersion, data: res.data })
      versionGateCache = { at: Date.now(), snap }
      return snap
    } catch {
      return versionGateCache
        ? { ...versionGateCache.snap, stale: true }
        : buildVersionGateSnapshot({ installed: pluginVersion })
    }
  })

  // --- Live Focus / Pins ---
  const postPinsAndBar = async (pins: PinCardState[]): Promise<void> => {
    orca.panels.post('grape.pins.changed', { pins })
    await updateStatusBarSummary(orca, pins, null)
  }

  handlePanel('grape.pins.list', async () => {
    const { baseUrl, token } = await readConnection(orca)
    const client = baseUrl && token ? clientFor(baseUrl, token, customFetchForTests) : null
    const pins = await refreshPinsSnapshot(orca, client, sceneCache, pinCache, false)
    await updateStatusBarSummary(orca, pins, null)
    return { pins }
  })

  handlePanel('grape.pins.add', async ({ platform, owner, repo, number, title }) => {
    const cleanNum = normalizeIssueNumber(number)
    if (!cleanNum) throw new Error(`无效的 issue 编号：${number}`)
    const key = pinKeyOf({ platform, owner, repo, number: cleanNum })
    const refs = await readPins(orca)
    if (refs.some((r) => r.key === key)) {
      const client = await getClient().then((x) => x.client).catch(() => null)
      const pins = await refreshPinsSnapshot(orca, client, sceneCache, pinCache, false)
      return { pins, added: false, notice: `#${cleanNum} 已在实时观察列表` }
    }
    if (refs.length >= MAX_PINS) {
      const client = await getClient().then((x) => x.client).catch(() => null)
      const pins = await refreshPinsSnapshot(orca, client, sceneCache, pinCache, false)
      return { pins, added: false, notice: `观察列表已达上限（${MAX_PINS} 条），请先移除一条` }
    }
    const nextRef: PinRef = {
      key,
      platform: (platform || 'gitcode').toLowerCase(),
      owner,
      repo,
      number: cleanNum,
      title,
      pinnedAt: Date.now()
    }
    await writePins(orca, [nextRef, ...refs])
    const client = await getClient().then((x) => x.client).catch(() => null)
    const pins = await refreshPinsSnapshot(orca, client, sceneCache, pinCache, true)
    await postPinsAndBar(pins)
    return { pins, added: true }
  })

  handlePanel('grape.pins.remove', async ({ key }) => {
    const refs = (await readPins(orca)).filter((r) => r.key !== key)
    await writePins(orca, refs)
    pinCache.delete(key)
    const client = await getClient().then((x) => x.client).catch(() => null)
    const pins = await refreshPinsSnapshot(orca, client, sceneCache, pinCache, false)
    await postPinsAndBar(pins)
    return { pins }
  })

  handlePanel('grape.pins.move', async ({ key, delta }) => {
    const refs = await readPins(orca)
    const idx = refs.findIndex((r) => r.key === key)
    const target = idx + delta
    if (idx >= 0 && target >= 0 && target < refs.length) {
      const copy = [...refs]
      const [item] = copy.splice(idx, 1)
      copy.splice(target, 0, item)
      await writePins(orca, copy)
    }
    const client = await getClient().then((x) => x.client).catch(() => null)
    const pins = await refreshPinsSnapshot(orca, client, sceneCache, pinCache, false)
    await postPinsAndBar(pins)
    return { pins }
  })

  handlePanel('grape.pins.refresh', async (input) => {
    const { force } = input ?? {}
    const { baseUrl, token } = await readConnection(orca)
    const client = baseUrl && token ? clientFor(baseUrl, token, customFetchForTests) : null
    const pins = await refreshPinsSnapshot(orca, client, sceneCache, pinCache, force !== false)
    await postPinsAndBar(pins)
    return { pins }
  })

  handlePanel('grape.pins.refreshOne', async ({ key, force }) => {
    const { client } = await getClient()
    const refs = await readPins(orca)
    const ref = refs.find((r) => r.key === key)
    if (!ref) throw new Error(`观察列表中不存在 ${key}`)
    const prev = pinCache.get(key)
    if (!force && prev && prev.updatedAt && Date.now() - prev.updatedAt < PIN_CACHE_TTL_MS && !prev.error) {
      return { card: prev }
    }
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
    pinCache.set(key, card)
    return { card }
  })

  // --- Browse & Issues ---
  handlePanel('grape.repos.list', async (input) => {
    const { force } = input ?? {}
    const { client } = await getClient()
    return loadReposSnapshot(orca, client, force === true)
  })

  handlePanel('grape.repo.dashboard', async ({ owner, repo }) => {
    const { client } = await getClient()
    return normalizeDashboard(await client.repoDashboard(owner, repo))
  })

  handlePanel('grape.repo.issues', async (q) => {
    const cleanQ = normalizeIssueSearchQ(q.q)
    if (!isValidIssueSearchQ(cleanQ)) {
      throw new GrapeHttpError('搜索词不合法（≤64 字，不可含控制字符或以 - 开头）', 'http_error', 400)
    }
    const { client } = await getClient()
    const effectiveMode = !q.mode && !cleanQ ? 'time' : q.mode
    const raw = await client.listIssues({
      owner: q.owner,
      repo: q.repo,
      status: q.status,
      statuses: q.statuses,
      assignees: q.assignees,
      mode: effectiveMode,
      q: cleanQ || undefined,
      page: cleanQ && q.page && q.page > 1 ? q.page : undefined,
      perPage: cleanQ ? 50 : undefined
    })
    const list = Array.isArray(raw.issues) ? raw.issues : []
    return {
      issues: list.map((item) =>
        normalizeRepoIssue(item, { platform: q.platform, owner: q.owner, repo: q.repo })
      ),
      total: typeof raw.total === 'number' && Number.isFinite(raw.total) ? raw.total : null,
      hasMore: typeof raw.has_more === 'boolean' ? raw.has_more : null,
      page: q.page ?? 1,
      q: cleanQ,
      baseUrl: client.baseUrl
    }
  })

  handlePanel('grape.repo.scenes', async ({ owner, repo }) => {
    const { client } = await getClient()
    try {
      const raw = await client.scenesWithPipeline(owner, repo)
      return { scenes: projectScenesView(raw), degraded: false }
    } catch {
      const dash = await client.repoDashboard(owner, repo).catch(() => null)
      const scenes = projectScenesView(Array.isArray(dash?._scenes) ? { scenes: dash._scenes } : [], {
        degraded: true
      })
      return { scenes, degraded: true }
    }
  })

  handlePanel('grape.issues.mine', async (input) => {
    const { status, repoKey } = input ?? {}
    const { client } = await getClient()
    const settings = await readAllSettings(orca)
    const raw = await client.listMine({
      status: status ?? settings.statusFilter,
      repoKey: repoKey ?? settings.repoKeyFilter,
      perPage: 100
    })
    const list = Array.isArray(raw.issues) ? raw.issues : []
    return { issues: list.map((item) => normalizeRepoIssue(item)) }
  })

  handlePanel('grape.issue.pipeline', async ({ owner, repo, number }) => {
    const { client } = await getClient()
    const pipe = await fetchPipelineWithScene(client, sceneCache, owner, repo, number)
    return {
      view: pipe.view,
      sceneId: pipe.sceneId,
      sceneName: pipe.sceneName,
      sceneUnknown: pipe.sceneUnknown,
      url: `${client.baseUrl}/app/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/#pipe/${encodeURIComponent(number)}`
    }
  })

  handlePanel('grape.issue.events', async ({ owner, repo, number, limit, offset }) => {
    const { client } = await getClient()
    const raw = await client.issueEvents(owner, repo, number)
    const rawList = Array.isArray(raw.events) ? raw.events : []
    const items = rawList
      .map((item) => normalizeIssueEventItem(item))
      .filter((item): item is IssueEventItem => item !== null)
    const pageLimit = Math.min(Math.max(limit ?? EVENTS_PAGE_SIZE, 1), EVENTS_MAX_LIMIT)
    const pageOffset = Math.max(offset ?? 0, 0)
    const sliced = sliceEvents(mergeEventPages([], items), { limit: pageLimit, offset: pageOffset })
    return { events: sliced.items, page: sliced.meta, fetchedAt: Date.now() }
  })

  handlePanel('grape.issue.task', async ({ platform, owner, repo, number }) => {
    const { client } = await getClient()
    const repoKey = repoKeyFor(platform, `${owner}/${repo}`)
    const [mineRes, detailRes] = await Promise.all([
      client.listMine({ repoKey, perPage: 100 }).catch(() => null),
      client.issueDetail(owner, repo, number).catch(() => null)
    ])
    const row = mineRes ? findMineIssue(mineRes, { repoKey, number }) : null
    let firstEvent: unknown = null
    if (!String(row?.task_description || '').trim() && Array.isArray(detailRes?.events)) {
      const opened = (detailRes.events as Array<Record<string, unknown>>).find(
        (e) => e.event_type === 'issue_opened' && typeof e.seq === 'number'
      )
      if (opened && typeof opened.seq === 'number') {
        firstEvent = await client.eventDetail(opened.seq).catch(() => null)
      }
    }
    return projectTaskView({ row, detail: detailRes, firstEvent, repoKey })
  })

  handlePanel('grape.issue.links', async ({ repoKey, number }) => {
    const { baseUrl, settings } = await readConnection(orca)
    return issueLinks(repoKey, number, {
      grapeBaseUrl: baseUrl,
      vcsHostOverride: settings.vcsHost
    })
  })

  handlePanel('grape.issue.create', async (input) => {
    const validated = validateCreateIssueInput(input)
    if (!validated.ok) throw new GrapeHttpError(validated.message, 'http_error', 400)
    const { client } = await getClient()
    const settings = await readAllSettings(orca)
    const payload = buildCreateIssuePayload(validated.value)
    const data = await client.createIssue(validated.value.owner, validated.value.repo, payload)
    const number = extractCreatedIssueNumber(data)
    if (!number) {
      return { ok: true, number: '', warning: 'no_issue_number', message: '已创建但未拿到编号，请刷新列表' }
    }
    let pinned = false
    if (settings.autoWatchOnCreate) {
      const key = pinKeyOf({
        platform: validated.value.platform,
        owner: validated.value.owner,
        repo: validated.value.repo,
        number
      })
      const refs = await readPins(orca)
      if (!refs.some((r) => r.key === key) && refs.length < MAX_PINS) {
        await writePins(orca, [
          {
            key,
            platform: (validated.value.platform || 'gitcode').toLowerCase(),
            owner: validated.value.owner,
            repo: validated.value.repo,
            number,
            title: validated.value.title,
            pinnedAt: Date.now()
          },
          ...refs
        ])
        pinned = true
        const pins = await refreshPinsSnapshot(orca, client, sceneCache, pinCache, true)
        await postPinsAndBar(pins)
      }
    }
    return { ok: true, number, pinned }
  })

  handlePanel('grape.issue.start', async ({ id }) => {
    const parsed = parseIssueActionId({ id })
    if (!parsed.ok) throw new GrapeHttpError(parsed.message, 'http_error', 400)
    const { client } = await getClient()
    const res = await client.startIssue(parsed.id)
    if (res.status === 409) return { ok: true, alreadyStarted: true }
    if (!res.ok) {
      throw new GrapeHttpError(
        String(res.data.message || res.data.detail || `启动会话失败 HTTP ${res.status}`),
        'http_error',
        res.status
      )
    }
    return { ok: true }
  })

  handlePanel('grape.issue.confirmDone', async ({ id, confirmation }) => {
    const parsed = parseIssueActionId({ id })
    if (!parsed.ok) throw new GrapeHttpError(parsed.message, 'http_error', 400)
    const { client } = await getClient()
    const res = await client.confirmDone(parsed.id, confirmation || 'user_confirmed')
    if (!res.ok) {
      throw new GrapeHttpError(
        String(res.data.message || res.data.detail || `确认完成失败 HTTP ${res.status}`),
        'http_error',
        res.status
      )
    }
    return { ok: true }
  })

  handlePanel('grape.issue.handoffTargets', async ({ id }) => {
    const parsed = parseIssueActionId({ id })
    if (!parsed.ok) throw new GrapeHttpError(parsed.message, 'http_error', 400)
    const { client } = await getClient()
    const res = await client.handoffTargets(parsed.id)
    if (!res.ok) {
      throw new GrapeHttpError(
        String(res.data.message || res.data.detail || `移交目标加载失败 HTTP ${res.status}`),
        'http_error',
        res.status
      )
    }
    return { targets: projectHandoffTargets(res.data) }
  })

  handlePanel('grape.issue.handoff', async ({ id, targetSceneId }) => {
    const validated = validateHandoffInput({ id, targetSceneId })
    if (!validated.ok) throw new GrapeHttpError(validated.message, 'http_error', 400)
    const { client } = await getClient()
    const res = await client.handoffIssue(validated.value.id, validated.value.target_scene_id)
    if (!res.ok) {
      throw new GrapeHttpError(
        String(res.data.message || res.data.detail || `移交失败 HTTP ${res.status}`),
        'http_error',
        res.status
      )
    }
    const outcome = classifyHandoffResult(res.data)
    if (outcome.ok) return { ok: true, seq: outcome.seq }
    return { ok: false, skipped: outcome.skipped, message: outcome.message }
  })

  handlePanel('grape.event.redispatch', async ({ seq }) => {
    const { client } = await getClient()
    const ev = await client.eventDetail(seq).catch(() => null)
    if (ev && ev.repo_key && ev.issue_id) {
      const active = await client
        .listTakeovers(String(ev.repo_key), String(ev.issue_id))
        .catch(() => null)
      const sessions = active?.ok
        ? (Array.isArray(active.data.sessions) ? active.data.sessions : [])
        : []
      const guard = evaluateRedispatchGuard({
        event: { repo_key: String(ev.repo_key), issue_id: String(ev.issue_id) },
        sessions: sessions as Array<{ id?: string; username?: string; agent_type?: string; issue_id?: string }>
      })
      if (guard.blocked) return { ok: false, status: 'takeover_active', message: guard.message }
    }
    const res = await client.redispatchEvent(seq)
    if (!res.ok) {
      if (res.status === 409 && /already_taken_over|正被.{0,12}接管/.test(JSON.stringify(res.data))) {
        return {
          ok: false,
          status: 'takeover_active',
          message: '该 issue 正被接管，请先「确认完成」或「放弃接管」再重新派发。'
        }
      }
      throw new GrapeHttpError(
        String(res.data.message || res.data.detail || `重新派发失败 HTTP ${res.status}`),
        'http_error',
        res.status
      )
    }
    return {
      ok: String(res.data.status || '') === 'redispatched',
      status: String(res.data.status || 'redispatched'),
      taskId: String(res.data.task_id || ''),
      message: String(res.data.message || '')
    }
  })

  // --- Takeover (Cloud-Local Collaboration) ---
  handlePanel('grape.takeover.list', async ({ platform, repo, issue }) => {
    const { client } = await getClient()
    const repoKey = repoKeyFor(platform, repo)
    const res = await client.listTakeovers(repoKey, issue)
    if (!res.ok) return { sessions: [] }
    return { sessions: normalizeTakeoverSessions(res.data) }
  })

  handlePanel(
    'grape.takeover.start',
    async ({ platform, owner, repo, issueNumber, agentType, launchAgent, projectId, useFocusedWorkspace }): Promise<TakeoverStartResult> => {
      const { client } = await getClient()
      const settings = await readAllSettings(orca)
      const hostInfo = detectHostInfo()
      const cleanIssue = String(issueNumber).replace(/^#/, '').trim()
      const fetched = await fetchTakeoverBundle(client, {
        platform,
        owner,
        repo,
        issueNumber: cleanIssue,
        agentType: agentType || 'coding',
        host: hostname(),
        hostInfo
      })
      if (!fetched.ok) {
        throw new GrapeHttpError(
          `${fetched.message}${fetched.requestId ? ` (request_id=${fetched.requestId})` : ''}`,
          'http_error',
          fetched.status,
          fetched.requestId,
          fetched.code
        )
      }

      const bundle = fetched.bundle
      const takeoverId = fetched.takeoverId
      const taskObj = (bundle.task || {}) as Record<string, unknown>
      const taskAgent = String(taskObj.agent_type || agentType || 'coding')
      const wsObj = (bundle.workspace || {}) as Record<string, unknown>
      const remoteCwd = String(wsObj.cwd_hint || taskObj.cwd || '')
      const instrObj = (bundle.instructions || {}) as Record<string, unknown>
      const prompt = String(instrObj.prompt || '')
      if (!takeoverId || !prompt) {
        throw new Error('服务端返回的接管 bundle 缺少 takeover_id 或 instructions.prompt')
      }

      let workspaceId = ''
      let workspaceName = ''
      let targetCwd = ''
      let terminalId = ''
      let launchError = ''
      let chosenLaunchAgent = (launchAgent || settings.defaultAgent || 'atomcode -y').trim()

      // Prefer launching directly inside an Orca worktree/workspace when requested or project matched.
      const targets = await readOrcaTargets(orca).catch(() => null)
      if (projectId && targets) {
        const proj = targets.projects.find((p) => p.id === projectId)
        if (proj) {
          const created = await orca.host.call('workspace.create', {
            projectId: proj.id,
            ...(proj.hostId ? { hostId: proj.hostId } : {}),
            name: `takeover/${cleanIssue}-${taskAgent}`
          })
          workspaceId = created.workspaceId
          workspaceName = `takeover/${cleanIssue}-${taskAgent}`
          const refreshed = await orca.host.call('workspace.list')
          const wsRow = refreshed.workspaces.find((w) => w.id === workspaceId)
          if (wsRow?.path) targetCwd = wsRow.path
        }
      } else if (useFocusedWorkspace && targets?.focused) {
        const wsList = await orca.host.call('workspace.list')
        const focusedRow = wsList.workspaces.find((w) => w.id === targets.focused!.workspaceId)
        if (focusedRow?.path) {
          workspaceId = focusedRow.id
          workspaceName = focusedRow.name
          targetCwd = focusedRow.path
        }
      }

      if (!targetCwd) {
        const localized = localizeTakeoverCwd({
          remoteCwd,
          repo: `${owner}/${repo}`,
          issueNumber: cleanIssue,
          agentType: taskAgent,
          root: resolveTakeoverRoot({ configured: settings.takeoverRoot, home: homedir(), platform: hostInfo.platform as 'win32' | 'darwin' | 'linux' }),
          platform: hostInfo.platform as 'win32' | 'darwin' | 'linux'
        })
        if (!localized.cwd) throw new Error(localized.note)
        targetCwd = localized.cwd
      }

      const env = (bundle.env || {}) as Record<string, string>
      const wsPrep = await prepareTakeoverWorkspace(targetCwd, env)
      const assets = await materializeBundleAssets(targetCwd, bundle, hostInfo)
      if (takeoverCwds.size >= TAKEOVER_EVENT_MAP_LIMIT) {
        const oldest = takeoverCwds.keys().next().value
        if (oldest) takeoverCwds.delete(oldest)
      }
      takeoverCwds.set(takeoverId, targetCwd)

      if (workspaceId) {
        try {
          const launched = await launchWorkspaceAgent(orca, {
            workspaceId,
            issueNumber: cleanIssue,
            agent: chosenLaunchAgent,
            prompt,
            fallbackAgent: settings.fallbackAgent || 'claude'
          })
          terminalId = launched.terminalId
          chosenLaunchAgent = launched.agent
          takeoverWorkspaces.set(takeoverId, { workspaceId, terminalId })
          await orca.host.call('workspace.open', { workspaceId }).catch(() => {})
          if (!isLegacyTakeoverId(takeoverId)) {
            await client
              .rawCall('POST', `/api/takeover/sessions/${encodeURIComponent(takeoverId)}/attach`, {
                body: { client_session: terminalId, host: hostname(), client_version: pluginVersion }
              })
              .catch(() => {})
          }
        } catch (err) {
          launchError = err instanceof Error ? err.message : String(err)
        }
      }

      const histObj = (bundle.history || {}) as Record<string, unknown>
      const logLines = Array.isArray(histObj.messages) ? histObj.messages.length : 0
      return {
        ok: true,
        takeoverId,
        taskId: String(taskObj.id || ''),
        agentType: taskAgent,
        issueNumber: cleanIssue,
        repo: `${owner}/${repo}`,
        workspaceCwd: targetCwd,
        workspaceId,
        workspaceName,
        terminalId,
        launchedAgent: workspaceId ? chosenLaunchAgent : '',
        envFile: wsPrep.envFile,
        prompt,
        logLines,
        skillMode: assets.skillMode,
        degraded: fetched.degraded,
        notice: fetched.notice,
        warnings: Array.isArray(bundle.warnings) ? bundle.warnings.map(String) : [],
        cancelOk: fetched.cancelOk,
        cancelError: fetched.cancelError,
        launchError: launchError || undefined
      }
    }
  )

  handlePanel('grape.takeover.progress', async ({ takeoverId, summary }) => {
    if (isLegacyTakeoverId(takeoverId)) return { ok: true }
    const { client } = await getClient()
    const res = await client.rawCall('POST', `/api/takeover/sessions/${encodeURIComponent(takeoverId)}/progress`, {
      body: { messages: [], summary }
    })
    return { ok: res.ok }
  })

  handlePanel('grape.takeover.requestFinish', async ({ takeoverId, summary, evidence, filesWritten }) => {
    if (isLegacyTakeoverId(takeoverId)) return { ok: true }
    const { client } = await getClient()
    const res = await client.rawCall(
      'POST',
      `/api/takeover/sessions/${encodeURIComponent(takeoverId)}/request-finish`,
      { body: { summary: summary || '', evidence: evidence || '', files_written: filesWritten || [] }, timeoutMs: 20_000 }
    )
    if (!res.ok) {
      throw new GrapeHttpError(
        String(res.data.message || res.data.detail || `提交完成申请失败 HTTP ${res.status}`),
        'http_error',
        res.status
      )
    }
    return { ok: true }
  })

  handlePanel('grape.takeover.finish', async ({ takeoverId, workspaceCwd, outcome, summary, evidence, handoff, nextAgent }) => {
    if (isLegacyTakeoverId(takeoverId)) {
      takeoverCwds.delete(takeoverId)
      return { ok: true, status: 200, handoffOk: false, handoffSeq: 0, message: '旧协议接管已本地结束，请到 Grape Web 完成流转' }
    }
    const { client } = await getClient()
    const cwd = workspaceCwd || takeoverCwds.get(takeoverId) || ''
    const collected = collectGitArtifacts(cwd)
    const finalSummary = summary?.trim() || collected.summary
    const finalEvidence = evidence?.trim() || collected.evidence
    const res = await client.rawCall('POST', `/api/takeover/sessions/${encodeURIComponent(takeoverId)}/finish`, {
      body: {
        outcome: outcome || 'completed',
        summary: finalSummary,
        evidence: finalEvidence,
        files_written: collected.files,
        handoff: handoff || 'a2a',
        next_agent: nextAgent || '',
        actions: collected.actions,
        artifacts: collected.artifacts,
        issue_summary: collected.issueSummary
      },
      timeoutMs: 45_000
    })
    if (!res.ok) {
      throw new GrapeHttpError(
        String(res.data.message || res.data.detail || `结束接管失败 HTTP ${res.status}`),
        'http_error',
        res.status
      )
    }
    const h = (res.data.handoff || {}) as Record<string, unknown>
    takeoverCwds.delete(takeoverId)
    takeoverWorkspaces.delete(takeoverId)
    return {
      ok: true,
      status: res.status,
      handoffOk: h.ok === true,
      handoffSeq: Number(h.seq || 0),
      message: String(res.data.message || (h.ok ? '接管已完成并派发下一节点' : '接管已完成'))
    }
  })

  handlePanel('grape.takeover.abort', async ({ takeoverId, workspaceCwd, reason, redispatch }) => {
    if (isLegacyTakeoverId(takeoverId)) {
      takeoverCwds.delete(takeoverId)
      return { ok: true, message: '旧协议接管已清理本地状态' }
    }
    const { client } = await getClient()
    const res = await client.rawCall('POST', `/api/takeover/sessions/${encodeURIComponent(takeoverId)}/abort`, {
      body: { reason: reason || '', redispatch: redispatch !== false }
    })
    if (!res.ok) {
      throw new GrapeHttpError(
        String(res.data.message || res.data.detail || `放弃接管失败 HTTP ${res.status}`),
        'http_error',
        res.status
      )
    }
    const cwd = workspaceCwd || takeoverCwds.get(takeoverId) || ''
    if (cwd) removeTakeoverToken(cwd)
    takeoverCwds.delete(takeoverId)
    takeoverWorkspaces.delete(takeoverId)
    return { ok: true, message: '已放弃接管并交回平台' }
  })

  handlePanel('grape.takeover.release', async ({ takeoverId, workspaceCwd }) => {
    const cwd = workspaceCwd || takeoverCwds.get(takeoverId) || ''
    const rm = removeTakeoverToken(cwd)
    takeoverCwds.delete(takeoverId)
    takeoverWorkspaces.delete(takeoverId)
    return { ok: true, removed: rm.removed }
  })

  handlePanel('grape.takeover.focusSession', async ({ workspaceId, terminalId }) => {
    if (terminalId) {
      const res = await orca.host.call('terminal.focus', { terminalId }).catch(() => ({ focused: false }))
      if (res.focused) return { focused: true }
    }
    if (workspaceId) {
      await orca.host.call('workspace.open', { workspaceId })
      return { focused: true }
    }
    return { focused: false }
  })

  // --- Orca Native Workspace Dispatch & Closed Loop ---
  handlePanel('grape.orca.targets', async () => readOrcaTargets(orca))

  handlePanel('grape.dispatch.list', async () => ({
    records: await readDispatches(orca)
  }))

  handlePanel('grape.dispatch.one', async (input) => {
    const record = await dispatchSingleIssue(orca, input)
    orca.panels.post('grape.dispatches.changed', { records: await readDispatches(orca) })
    return { record }
  })

  handlePanel('grape.dispatch.batch', async ({ issues, projectId, agent }) => {
    if (!issues?.length) throw new Error('未选择任何需求')
    const repos = new Set(issues.map((i) => i.repoKey).filter(Boolean))
    if (repos.size > 1) {
      throw new Error(`单次批量派发只能针对同一个仓库（当前包含：${[...repos].join(', ')}）`)
    }
    const settings = await readAllSettings(orca)
    const targets = await readOrcaTargets(orca)
    const targetProject =
      (projectId ? targets.projects.find((p) => p.id === projectId) : undefined) ??
      (targets.focused?.projectId
        ? targets.projects.find((p) => p.id === targets.focused!.projectId)
        : undefined)
    if (!targetProject) {
      throw new Error('请选择一个 Git 项目作为批量派发的目标仓库')
    }
    const chosenAgent = (agent || settings.defaultAgent || 'atomcode -y').trim()
    const limit = settings.maxBatch
    const dispatched: DispatchRecord[] = []
    const failed: Array<{ issueKey: string; error: string }> = issues.slice(limit).map((i) => ({
      issueKey: `${i.repoKey}#${i.number}`,
      error: `超出批量上限（${limit}）`
    }))
    let records = await readDispatches(orca)

    for (const item of issues.slice(0, limit)) {
      const key = `${item.repoKey}#${item.number}`
      try {
        const wsName = branchNameForIssue(item.number, item.title)
        const itemPrompt = buildDispatchPrompt(
          {
            repoKey: item.repoKey,
            number: item.number,
            title: item.title,
            status: item.status || 'active',
            stage: item.stage || '',
            sceneName: item.sceneName || '',
            description: item.description || ''
          },
          settings.extraInstructions
        )
        let workspaceId = ''
        let terminalId = ''
        let finalAgent = chosenAgent
        if (!isOrcaBuiltinAgent(chosenAgent)) {
          const created = await orca.host.call('workspace.create', {
            projectId: targetProject.id,
            ...(targetProject.hostId ? { hostId: targetProject.hostId } : {}),
            name: wsName
          })
          workspaceId = created.workspaceId
          const launched = await launchWorkspaceAgent(orca, {
            workspaceId,
            issueNumber: item.number,
            agent: chosenAgent,
            prompt: itemPrompt,
            fallbackAgent: settings.fallbackAgent || 'claude',
            remoteHost: Boolean(targetProject.hostId && targetProject.hostId !== 'local')
          })
          terminalId = launched.terminalId
          finalAgent = launched.agent
        } else {
          const created = await orca.host.call('workspace.create', {
            projectId: targetProject.id,
            ...(targetProject.hostId ? { hostId: targetProject.hostId } : {}),
            name: wsName,
            agent: chosenAgent,
            prompt: itemPrompt
          })
          workspaceId = created.workspaceId
          terminalId = created.terminalId ?? ''
        }
        const rec: DispatchRecord = {
          issueKey: key,
          issueId: item.issueId,
          repoKey: item.repoKey,
          number: item.number,
          title: item.title,
          workspaceId,
          workspaceName: wsName,
          terminalId,
          agent: finalAgent,
          dispatchedAt: Date.now(),
          state: 'running'
        }
        records = replaceDispatch(records, rec)
        dispatched.push(rec)
      } catch (err) {
        failed.push({ issueKey: key, error: err instanceof Error ? err.message : String(err) })
      }
    }

    await writeDispatches(orca, records)
    orca.panels.post('grape.dispatches.changed', { records: await readDispatches(orca) })
    return { dispatched, failed }
  })

  handlePanel('grape.dispatch.writeBack', async ({ issueKey }) => {
    const record = (await readDispatches(orca)).find((r) => r.issueKey === issueKey)
    if (!record) throw new Error(`${issueKey} 没有本地派发记录`)
    const res = await writeBackDispatchRecord(orca, record, undefined, customFetchForTests)
    orca.panels.post('grape.dispatches.changed', { records: await readDispatches(orca) })
    return res
  })

  // --- Grape Issue Chat ---
  handlePanel('grape.chat.conversations', async (input) => {
    const { repoKey } = input ?? {}
    const { baseUrl, token } = await readConnection(orca)
    return {
      conversations: await listChatConversations({ baseUrl, token }, repoKey || '', {
        fetchImpl: customFetchForTests
      })
    }
  })

  handlePanel('grape.chat.create', async (input) => {
    const { repoKey } = input ?? {}
    const { baseUrl, token } = await readConnection(orca)
    return {
      conversationId: await createChatConversation({ baseUrl, token }, repoKey || '', {
        fetchImpl: customFetchForTests
      })
    }
  })

  handlePanel('grape.chat.config', async () => {
    const { baseUrl, token } = await readConnection(orca)
    return getChatConfig({ baseUrl, token }, { fetchImpl: customFetchForTests })
  })

  handlePanel('grape.chat.setEngine', async ({ runtimeId, engineUid }) => {
    const { baseUrl, token } = await readConnection(orca)
    return setChatEngine({ baseUrl, token }, { runtimeId, engineUid }, { fetchImpl: customFetchForTests })
  })

  handlePanel('grape.chat.ensureIssue', async ({ repoKey, issueNumber }) => {
    const { baseUrl, token } = await readConnection(orca)
    return {
      conversationId: await ensureIssueConversation({ baseUrl, token }, repoKey, issueNumber, {
        fetchImpl: customFetchForTests
      })
    }
  })

  handlePanel('grape.chat.messages', async ({ conversationId, before }) => {
    const { baseUrl, token } = await readConnection(orca)
    return {
      messages: await listChatMessages({ baseUrl, token }, conversationId, before ?? 0, {
        fetchImpl: customFetchForTests
      }),
      baseUrl
    }
  })

  handlePanel('grape.chat.send', async ({ conversationId, text, imageData, repoKey }) => {
    const { baseUrl, token } = await readConnection(orca)
    let lastEmitAt = 0
    return {
      reply: await sendChatMessage({ baseUrl, token }, conversationId, text, {
        imageData,
        repoKey,
        fetchImpl: customFetchForTests,
        onProgress: (evt) => {
          const now = Date.now()
          if (evt.phase === 'text' && now - lastEmitAt < 80) return
          lastEmitAt = now
          orca.panels.post('grape.chat.stream', {
            conversationId,
            taskId: evt.taskId,
            phase: evt.phase,
            ...(evt.stepText ? { stepText: evt.stepText } : {}),
            ...(evt.text ? { text: evt.text } : {})
          })
        }
      })
    }
  })

  handlePanel('grape.chat.cancel', async ({ taskId }) => {
    const { baseUrl, token } = await readConnection(orca)
    await cancelChatTask({ baseUrl, token }, taskId, { fetchImpl: customFetchForTests })
    return { ok: true }
  })

  handlePanel('grape.chat.recall', async ({ messageId }) => {
    const { baseUrl, token } = await readConnection(orca)
    await recallChatMessage({ baseUrl, token }, messageId, { fetchImpl: customFetchForTests })
    return { ok: true }
  })

  handlePanel('grape.chat.delete', async ({ conversationId }) => {
    const { baseUrl, token } = await readConnection(orca)
    await deleteChatConversation({ baseUrl, token }, conversationId, { fetchImpl: customFetchForTests })
    return { ok: true }
  })

  // --- Local Worker Onboarding & Control ---
  const buildWorkerCheck = async (): Promise<WorkerCheckSnapshot> => {
    const { baseUrl, token, settings } = await readConnection(orca)
    const local = readLocalWorker()
    const cli = probeGrapeCli('', installedGrapeBin)
    const configuredDeviceName = sanitizeDeviceName(settings.deviceName)
    const serverMismatch = Boolean(local.installed && baseUrl && serverUrlMismatch(local.serverUrl, baseUrl))
    const targetName = resolveOnboardDeviceName(configuredDeviceName, local.deviceName)
    const deviceNameMismatch = Boolean(local.deviceName && local.deviceName !== targetName)
    const configError = !baseUrl ? '未配置 Grape baseUrl' : !token ? '未配置 Grape API Key' : ''

    let matchedCred = null as Awaited<ReturnType<typeof listCredentials>>[number] | null
    let matchedDevice = null as Awaited<ReturnType<typeof listServerDevices>>[number] | null
    if (baseUrl && token) {
      const lookupName = serverMismatch ? configuredDeviceName || targetName : local.deviceName || targetName
      const [creds, devices] = await Promise.all([
        listCredentials({ baseUrl, token }).catch(() => []),
        listServerDevices({ baseUrl, token }).catch(() => [])
      ])
      matchedCred = matchCredential(creds, lookupName)
      matchedDevice = devices.find((d) => d.device_name === lookupName) ?? null
    }

    const key = autoStartKey(local)
    const classification = classifyWorkerState({
      local,
      server: matchedDevice,
      cred: matchedCred,
      throttle: autoStartStatus(key),
      expected: { serverUrl: baseUrl }
    })

    const found = serverMismatch
      ? false
      : Boolean(local.installed || matchedDevice || matchedCred)

    return {
      ok: true,
      found,
      installed: serverMismatch ? false : local.installed,
      processAlive: local.running,
      source: local.source,
      deviceName: local.deviceName,
      serverUrl: local.serverUrl,
      configuredDeviceName,
      configuredServerUrl: baseUrl,
      serverMismatch,
      deviceNameMismatch,
      configError,
      workerVersion: local.version,
      tokenPresent: local.tokenPresent,
      installDir: local.installDir,
      envFile: local.envFile,
      readError: local.readError,
      onboard: onboardProgress
        ? { ...onboardProgress, elapsedMs: Date.now() - onboardStartedAt }
        : null,
      grapeAvailable: cli.available,
      grapeVersion: cli.version,
      bin: cli.bin,
      binSource: cli.binSource,
      probeError: cli.probeError,
      credential: matchedCred
        ? {
            id: matchedCred.id,
            name: matchedCred.name,
            status: matchedCred.status,
            deviceName: matchedCred.device_name,
            lastSeenAt: matchedCred.last_seen_at,
            createdAt: matchedCred.created_at
          }
        : null,
      device: matchedDevice
        ? {
            credentialId: matchedDevice.credential_id,
            deviceName: matchedDevice.device_name,
            name: matchedDevice.name,
            credentialStatus: matchedDevice.credential_status,
            health: matchedDevice.health,
            lastSeenAt: matchedDevice.last_seen_at,
            workerVersion: matchedDevice.worker_version
          }
        : null,
      heartbeatIntervalSec: local.heartbeatIntervalSec,
      classification,
      probe: {
        ...local.probe,
        error: redactSensitiveText(local.probe.error),
        stderrLines: local.probe.stderrLines.map(redactSensitiveText),
        matched: local.probe.matched.map((p) => ({ pid: p.pid, command: redactSensitiveText(p.command) }))
      },
      processes: local.processes.map((p) => ({ pid: p.pid, command: redactSensitiveText(p.command) })),
      lastStart: lastStartRecord
    }
  }

  handlePanel('grape.worker.check', async () => buildWorkerCheck())

  handlePanel('grape.worker.installCli', async () => {
    const res = installGrapeCliLocal()
    if (res.ok && res.path) installedGrapeBin = res.path
    return res
  })

  handlePanel('grape.worker.onboard', async () => {
    if (onboardInFlight) {
      return { ok: false, error: '接入请求正在进行中，请稍候' }
    }
    onboardInFlight = true
    try {
      const { baseUrl, token, settings } = await readConnection(orca)
      if (!baseUrl || !token) {
        return { ok: false, error: '请先配置 Grape baseUrl 与 API Key' }
      }
      const local = readLocalWorker()
      const configuredName = sanitizeDeviceName(settings.deviceName)
      const targetName = resolveOnboardDeviceName(configuredName, local.deviceName)
      const server = await readServerState({ baseUrl, token }, targetName)
      const decision = decideOnboard(local, server, { baseUrl })
      if (decision.action === 'read-error' || decision.action === 'conflict') {
        return { ok: false, action: decision.action, error: decision.message }
      }
      if (decision.action === 'already-connected') {
        if (local.deviceName && local.deviceName !== targetName) {
          return {
            ok: false,
            action: 'rename-blocked',
            error: `服务端已登记 ${targetName}，但本机 runtime.env 是 ${local.deviceName}，请先注销本机再接入。`
          }
        }
        return { ok: true, action: 'already-connected', deviceName: targetName, message: decision.message }
      }
      if (decision.action === 'initialize' && local.running && local.deviceName && local.deviceName !== targetName) {
        return {
          ok: false,
          action: 'rename-blocked',
          error: `本机正在以 ${local.deviceName} 运行，请先注销本机再按 ${targetName} 接入。`
        }
      }

      if (decision.action === 'server-mismatch' && server.credential?.id) {
        await revokeCredential({ baseUrl, token }, server.credential.id).catch(() => {})
      }

      onboardStartedAt = Date.now()
      onboardProgress = { stage: 'mint', elapsedMs: 0, lines: [] }
      orca.panels.post('grape.worker.progress', onboardProgress)

      const pushLine = (line: string) => {
        if (!onboardProgress) return
        onboardProgress.lines = [...onboardProgress.lines.slice(-24), redactSensitiveText(line)]
        onboardProgress.elapsedMs = Date.now() - onboardStartedAt
        orca.panels.post('grape.worker.progress', onboardProgress)
      }

      const result = await runOnboardTransaction({
        deviceName: targetName,
        mint: (name) => mintCredential({ baseUrl, token }, name),
        install: async (rtaToken, device) => {
          onboardProgress = { stage: 'install', elapsedMs: Date.now() - onboardStartedAt, lines: onboardProgress?.lines ?? [] }
          orca.panels.post('grape.worker.progress', onboardProgress)
          clearAutoStartBlock(device)
          await runWorkerInstall({ baseUrl, token: rtaToken, device, host: detectHostInfo(), onLine: pushLine })
        },
        verify: async (cid, device) => {
          onboardProgress = { stage: 'verify', elapsedMs: Date.now() - onboardStartedAt, lines: onboardProgress?.lines ?? [] }
          orca.panels.post('grape.worker.progress', onboardProgress)
          return verifyDeviceOnline({ baseUrl, token }, cid, device)
        },
        revoke: (cid) => revokeCredential({ baseUrl, token }, cid),
        lookup: async (name) => (await listCredentials({ baseUrl, token })).find((c) => c.name === name) ?? null
      })

      onboardProgress = null
      orca.panels.post('grape.worker.progress', null)
      return {
        ok: true,
        action: decision.action,
        deviceName: targetName,
        credentialId: result.credentialId,
        online: result.online,
        pending: result.pending,
        message: result.online ? 'Worker 已接入并上线' : 'Worker 已接入，等待首次心跳'
      }
    } catch (err) {
      onboardProgress = null
      orca.panels.post('grape.worker.progress', null)
      return { ok: false, error: redactSensitiveText(err instanceof Error ? err.message : String(err)) }
    } finally {
      onboardInFlight = false
    }
  })

  handlePanel('grape.worker.ensure', async () => {
    const { baseUrl, token, settings } = await readConnection(orca)
    const local = readLocalWorker()
    if (local.installed && baseUrl && serverUrlMismatch(local.serverUrl, baseUrl)) {
      return { ok: true, started: false, reason: 'server-mismatch' }
    }
    const targetName = resolveOnboardDeviceName(sanitizeDeviceName(settings.deviceName), local.deviceName)
    if (local.deviceName && local.deviceName !== targetName) {
      return { ok: true, started: false, reason: 'rename-pending' }
    }
    const key = autoStartKey(local)
    const devices = baseUrl && token ? await listServerDevices({ baseUrl, token }).catch(() => []) : []
    const serverDev = local.deviceName ? (devices.find((d) => d.device_name === local.deviceName) ?? null) : null
    const classification = classifyWorkerState({
      local,
      server: serverDev,
      throttle: autoStartStatus(key),
      expected: { serverUrl: baseUrl }
    })
    if (!classification.canAutoStart) {
      return { ok: true, started: false, reason: `state:${classification.state}` }
    }
    const decision = shouldAutoStartWorker({
      key,
      installed: local.installed,
      running: local.running,
      readError: local.readError,
      probeFailed: local.probeFailed,
      survivingProcesses: local.processes.length
    })
    if (!decision.start) return { ok: true, started: false, reason: decision.reason }

    const started = startLocalWorker(workerLayout(), undefined, (code) => {
      if (code === 42) blockAutoStart(key, 'credential-revoked')
    })
    lastStartRecord = buildWorkerStartRecord({
      started,
      expected: { deviceName: local.deviceName, serverUrl: local.serverUrl || baseUrl },
      actual: readLocalWorker()
    })
    return { ok: started.started, started: started.started, reason: decision.reason, pid: started.pid, error: started.error }
  })

  handlePanel('grape.worker.control', async ({ action }) => {
    const { baseUrl, settings } = await readConnection(orca)
    const local = readLocalWorker()
    if (local.installed && baseUrl && serverUrlMismatch(local.serverUrl, baseUrl)) {
      return { ok: false, error: '本机 Worker 属于其他环境，请先重新接入本机。' }
    }
    const targetName = resolveOnboardDeviceName(sanitizeDeviceName(settings.deviceName), local.deviceName)
    if (local.deviceName && local.deviceName !== targetName) {
      return { ok: false, error: `配置设备名为 ${targetName}，本机为 ${local.deviceName}，请先注销再接入。` }
    }
    const key = autoStartKey(local)
    clearAutoStartBlock(key)
    if (action === 'restart' && local.processes.length) {
      for (const proc of local.processes) {
        try {
          process.kill(proc.pid, 'SIGTERM')
        } catch {
          // Already exited.
        }
      }
      const deadline = Date.now() + 10_000
      while (Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 1000))
        if (readLocalWorker().processes.length > 0) {
          return { ok: true, restarted: true }
        }
      }
    }
    if (action === 'start' && local.processes.length) {
      return { ok: true, alreadyRunning: true }
    }
    const started = startLocalWorker(workerLayout(), undefined, (code) => {
      if (code === 42) blockAutoStart(key, 'credential-revoked')
    })
    recordAutoStart(key)
    lastStartRecord = buildWorkerStartRecord({
      started,
      expected: { deviceName: local.deviceName, serverUrl: local.serverUrl || baseUrl },
      actual: readLocalWorker()
    })
    return { ok: started.started, started: started.started, error: started.error || undefined }
  })

  handlePanel('grape.worker.revoke', async ({ cid }) => {
    const { baseUrl, token } = await readConnection(orca)
    if (!baseUrl || !token) return { ok: false, error: '未配置 Grape baseUrl 或 API Key' }
    await revokeCredential({ baseUrl, token }, cid)
    const facts = readLocalWorker()
    blockAutoStart(autoStartKey(facts), 'user-stopped')
    stopRuntimeAgent()
    for (const proc of facts.processes) {
      try {
        process.kill(proc.pid, 'SIGTERM')
      } catch {
        // Ignore already-stopped processes.
      }
    }
    let stopped = facts.processes.length === 0
    const deadline = Date.now() + 10_000
    while (!stopped && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 800))
      stopped = readLocalWorker().processes.length === 0
    }
    let tokenCleared = false
    try {
      const envPath = facts.envFile || workerLayout().envFile
      const raw = readFileSync(envPath, 'utf8')
      const next = raw
        .split(/\r?\n/)
        .filter((line) => !/^\s*RUNTIME_TOKEN\s*=/.test(line))
        .join('\n')
      if (next !== raw) {
        writeFileSync(envPath, next.endsWith('\n') ? next : `${next}\n`, { encoding: 'utf8', mode: 0o600 })
        tokenCleared = true
      }
    } catch {
      // Ignore if envFile is absent or unwritable.
    }
    return { ok: true, tokenCleared, workerStopped: stopped }
  })

  // --- Feedback ---
  handlePanel('grape.feedback.env', async () =>
    normalizeFeedbackEnv({
      pluginVersion,
      orcaVersion: String(process.env.ORCA_APP_VERSION || `${orca.api.major}.${orca.api.minor}`),
      os: detectHostInfo().os
    })
  )

  handlePanel('grape.feedback.mine', async (input) => {
    const { page, size } = input ?? {}
    const { client } = await getClient()
    const res = await client.rawCall('GET', '/api/feedback/mine?page=1&size=100', { timeoutMs: 30_000 })
    if (!res.ok) {
      throw new GrapeHttpError(
        extractApiErrorMsg(res.data, `读取反馈历史失败 HTTP ${res.status}`),
        'http_error',
        res.status
      )
    }
    const items = Array.isArray(res.data.items) ? res.data.items : []
    return pageUserFeedback(items, page ?? 0, size ?? 10)
  })

  handlePanel('grape.feedback.submit', async (input) => {
    const validated = validateFeedbackInput(input)
    if (!validated.ok) throw new GrapeHttpError(validated.message, 'http_error', 400)
    const { client } = await getClient()
    const env = normalizeFeedbackEnv({
      pluginVersion,
      orcaVersion: String(process.env.ORCA_APP_VERSION || `${orca.api.major}.${orca.api.minor}`),
      os: detectHostInfo().os
    })
    const payload = buildFeedbackRequest(validated.value, env)
    const res = await client.rawCall('POST', '/api/feedback', { body: payload, timeoutMs: 45_000 })
    if (!res.ok) {
      throw new GrapeHttpError(
        extractApiErrorMsg(res.data, `提交反馈失败 HTTP ${res.status}`),
        'http_error',
        res.status
      )
    }
    const id = String(res.data.id ?? '')
    return {
      ok: true,
      id,
      status: String(res.data.status || 'open'),
      message: String(res.data.message || '反馈已提交，平台机器人将在数分钟内自动建单')
    }
  })

  // --- Commands ---
  orca.commands.register('grape.refresh', async () => {
    const { baseUrl, token } = await readConnection(orca)
    let client: GrapeClient | null = null
    let configErr = ''
    if (baseUrl && token) {
      try {
        client = clientFor(baseUrl, token, customFetchForTests)
      } catch (err) {
        configErr = err instanceof Error ? err.message : String(err)
      }
    }
    const [pins, workerCheck] = await Promise.all([
      refreshPinsSnapshot(orca, client, sceneCache, pinCache, true),
      buildWorkerCheck().catch(() => null)
    ])
    const workerOnline = workerCheck ? workerCheck.classification.state === 'online' : null
    orca.panels.post('grape.pins.changed', { pins })
    await updateStatusBarSummary(orca, pins, workerOnline)
    const workerPart = workerCheck ? `Worker: ${workerCheck.classification.state}` : ''
    const msg = configErr
      ? `配置异常：${configErr}${workerPart ? ` · ${workerPart}` : ''}`
      : client
        ? `已刷新 ${pins.length} 个观察中需求${workerPart ? ` · ${workerPart}` : ''}`
        : `未配置连接${workerPart ? ` · ${workerPart}` : ''}`
    await orca.host
      .call('notifications.show', { title: 'Grape', body: msg })
      .catch(() => {})
    return `Grape refreshed (${pins.length} pinned${workerCheck ? `, worker=${workerCheck.classification.state}` : ''})`
  })

  orca.commands.register('grape.worker.check', async () => {
    const check = await buildWorkerCheck()
    await orca.host
      .call('notifications.show', {
        title: `Grape Worker: ${check.classification.state}`,
        body: check.classification.advice
      })
      .catch(() => {})
    return `${check.classification.state}: ${check.classification.advice}`
  })

  // --- Orca Events ---
  orca.events.on('workspace.created', () => {
    void refreshWarmState()
  })
  orca.events.on('workspace.changed', () => {
    void refreshWarmState()
  })

  orca.events.on('agent.status.changed', async (event) => {
    if (event.state !== 'done') return

    // Notify if a takeover agent finished so user can review & finish the takeover node.
    for (const [tid, target] of takeoverWorkspaces.entries()) {
      if ((target.terminalId && event.terminalId === target.terminalId) || (!event.terminalId && event.workspaceId === target.workspaceId)) {
        await orca.host
          .call('notifications.show', {
            title: 'Grape 接管会话已完成',
            body: `接管 ${tid} 的本地 Agent 已结束，请在 Grape 面板点击「确认完成」推进下一节点。`
          })
          .catch(() => {})
        break
      }
    }

    // Closed loop write-back for dispatched issues.
    const records = await readDispatches(orca)
    const match = records.find((r) => {
      if (r.state !== 'running') return false
      if (r.terminalId && event.terminalId) return r.terminalId === event.terminalId
      return (
        r.terminalId === '' &&
        event.terminalId === undefined &&
        event.workspaceId !== null &&
        r.workspaceId === event.workspaceId
      )
    })
    if (!match) return
    const settings = await readAllSettings(orca)
    if (!settings.autoWriteBack) {
      orca.log(`${match.issueKey} finished; autoWriteBack is off`)
      return
    }
    await writeBackDispatchRecord(orca, match, event.mainAgent?.outcome, customFetchForTests)
    orca.panels.post('grape.dispatches.changed', { records: await readDispatches(orca) })
  })
}
