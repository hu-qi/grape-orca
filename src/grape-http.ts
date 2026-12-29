import { normalizeIssueNumber } from './issue-number'
import { projectSceneNodes } from './pipeline-model'
import type {
  IssueEventItem,
  RepoDashboard,
  RepoIssueItem,
  RepoSummary
} from './protocol'

export type GrapeHttpErrorCode =
  | 'invalid_base_url'
  | 'unauthorized'
  | 'forbidden'
  | 'not_found'
  | 'conflict'
  | 'http_error'
  | 'network'
  | 'timeout'
  | 'bad_payload'

export class GrapeHttpError extends Error {
  constructor(
    message: string,
    readonly code: GrapeHttpErrorCode,
    readonly status = 0,
    readonly requestId = '',
    readonly upstreamCode = ''
  ) {
    super(message)
    this.name = 'GrapeHttpError'
  }
}

export function normalizeBaseUrl(raw: string): string {
  const trimmed = String(raw || '').trim()
  if (!trimmed) throw new GrapeHttpError('Grape base URL is empty', 'invalid_base_url')
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`
  let url: URL
  try {
    url = new URL(withScheme)
  } catch {
    throw new GrapeHttpError(`Not a valid URL: ${trimmed}`, 'invalid_base_url')
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new GrapeHttpError(`Base URL must be http or https, got ${url.protocol}`, 'invalid_base_url')
  }
  if (!url.hostname) throw new GrapeHttpError('Base URL has no host', 'invalid_base_url')
  url.search = ''
  url.hash = ''
  return `${url.protocol}//${url.host}${url.pathname.replace(/\/+$/, '').replace(/\/app$/i, '')}`
}

const rec = (v: unknown): Record<string, unknown> | null =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
const str = (v: unknown): string =>
  typeof v === 'string' ? v : typeof v === 'number' && Number.isFinite(v) ? String(v) : ''
const num = (v: unknown, fb = 0): number =>
  typeof v === 'number' && Number.isFinite(v) ? v : fb

function splitRepoKey(key: string): { platform: string; full: string } {
  const i = key.indexOf(':')
  if (i <= 0) return { platform: 'gitcode', full: key }
  return { platform: key.slice(0, i).toLowerCase(), full: key.slice(i + 1) }
}

function splitOwnerRepo(full: string): { owner: string; repo: string } {
  const i = full.indexOf('/')
  if (i <= 0) return { owner: '', repo: full }
  return { owner: full.slice(0, i), repo: full.slice(i + 1) }
}

export function normalizeRepos(raw: unknown): RepoSummary[] {
  const root = rec(raw)
  const list = Array.isArray(raw) ? raw : arr(root?.repos)
  return list
    .map((item): RepoSummary | null => {
      const o = rec(item)
      if (!o) return null
      const rawKey = str(o.repo_key)
      const fullName = str(o.full_name) || (rawKey.includes(':') ? splitRepoKey(rawKey).full : rawKey)
      if (!fullName) return null
      const platform = rawKey.includes(':') ? splitRepoKey(rawKey).platform : 'gitcode'
      const { owner, repo } = splitOwnerRepo(fullName)
      return {
        fullName,
        repoKey: rawKey || `${platform}:${fullName}`,
        platform,
        owner,
        repo,
        role: str(o.role),
        status: str(o.status),
        branch: str(o.branch),
        webhookOk: o.webhook_ok === true,
        hasBotToken: o.has_bot_token === true
      }
    })
    .filter((r): r is RepoSummary => r !== null)
}

export function normalizeDashboard(raw: unknown): RepoDashboard {
  const o = rec(raw) ?? {}
  const m = rec(o.metrics) ?? {}
  const adv = rec(o.advanced_options) ?? {}
  return {
    repo: str(o.repo),
    role: str(o.role),
    devScene: str(o.dev_scene),
    workBranch: str(adv.work_branch),
    linkedRepos: arr(adv.linked_repos).map(str).filter(Boolean),
    metrics: {
      totalIssues: num(m.total_issues),
      totalEvents: num(m.total_events),
      eventsWeek: num(m.events_week),
      activeAgents: num(m.active_agents),
      pendingEvents: num(m.pending_events),
      failedEvents: num(m.failed_events),
      autoResolution: num(m.auto_resolution),
      avgResponse: num(m.avg_response)
    },
    scenes: arr(o._scenes).map((s) => {
      const so = rec(s) ?? {}
      return {
        id: str(so.id),
        name: str(so.display_name) || str(so.name),
        description: str(so.description),
        workBranch: str(so.work_branch),
        createdBy: str(so.created_by),
        nodes: arr(so.nodes).map((n) => {
          const no = rec(n) ?? {}
          return {
            tag: str(no.tag) || str(no.id),
            next: str(no.next),
            handoff: str(no.handoff),
            enabled: no.enabled !== false
          }
        })
      }
    }),
    agents: arr(o.agents).map((a) => {
      const ao = rec(a) ?? {}
      return {
        agentType: str(ao.agent_type),
        backend: str(ao.backend),
        status: str(ao.status),
        skillDisplayName: str(ao.skill_display_name),
        enabledInScene: ao.enabled_in_scene === true
      }
    })
  }
}

export function normalizeRepoIssue(
  raw: unknown,
  fallbackRepo?: { platform?: string; owner?: string; repo?: string }
): RepoIssueItem {
  const o = rec(raw) ?? {}
  const rawKey = str(o.repo_key)
  const parsedKey = rawKey
    ? splitRepoKey(rawKey)
    : {
        platform: fallbackRepo?.platform || 'gitcode',
        full: fallbackRepo?.owner && fallbackRepo?.repo ? `${fallbackRepo.owner}/${fallbackRepo.repo}` : ''
      }
  const { owner, repo } = splitOwnerRepo(parsedKey.full)
  const le = rec(o.latest_event)
  const number = normalizeIssueNumber(o.issue_number) || normalizeIssueNumber(o.number)
  return {
    id: num(o.id),
    number,
    repoKey: rawKey || (parsedKey.full ? `${parsedKey.platform}:${parsedKey.full}` : ''),
    platform: parsedKey.platform || 'gitcode',
    owner: owner || fallbackRepo?.owner || '',
    repo: repo || fallbackRepo?.repo || '',
    title: str(o.title) || (number ? `#${number}` : '(untitled)'),
    status: str(o.status) || 'unknown',
    stage: str(o.stage) || str(o.issue_stage),
    sceneName: str(o.scene_name),
    assignee: str(o.assignee),
    eventsCount: num(o.events_count),
    running: o.is_running === true,
    isPr: o.is_pr === true,
    description: str(o.task_description),
    createdAt: str(o.created_at),
    latestEvent: le
      ? {
          seq: num(le.seq),
          status: str(le.status),
          createdAt: str(le.created_at),
          title: str(le.title)
        }
      : null
  }
}

export function normalizeIssueEventItem(raw: unknown): IssueEventItem | null {
  const o = rec(raw)
  if (!o) return null
  const seq = num(o.seq)
  const eventType = str(o.event_type || o.type)
  const title = str(o.title)
  const status = str(o.status)
  if (!seq && !eventType && !title && !status) return null
  return {
    seq,
    eventType,
    agent: str(o.agent_type || o.agent),
    status,
    title,
    actor: str(o.actor),
    createdAt: str(o.created_at || o.timestamp || o.time),
    duration: typeof o.duration === 'number' && Number.isFinite(o.duration) ? o.duration : undefined
  }
}

export interface GrapeClientOptions {
  baseUrl: string
  token: string
  fetchImpl?: typeof fetch
  timeoutMs?: number
}

export interface RawHttpResult {
  ok: boolean
  status: number
  data: Record<string, unknown>
  requestId: string
}

export class GrapeClient {
  readonly baseUrl: string
  private readonly token: string
  private readonly fetchImpl: typeof fetch
  private readonly timeoutMs: number

  constructor(options: GrapeClientOptions) {
    this.baseUrl = normalizeBaseUrl(options.baseUrl)
    this.token = String(options.token || '').trim()
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch
    this.timeoutMs = options.timeoutMs ?? 20_000
  }

  /** Unified raw HTTP call returning `{ ok, status, data, requestId }` without throwing on 4xx/5xx. */
  async rawCall(
    method: 'GET' | 'POST' | 'PUT' | 'DELETE',
    path: string,
    options: { params?: URLSearchParams; body?: unknown; timeoutMs?: number } = {}
  ): Promise<RawHttpResult> {
    const suffix = options.params && options.params.toString() ? `?${options.params.toString()}` : ''
    const url = `${this.baseUrl}${path}${suffix}`
    const controller = new AbortController()
    const timeoutMs = options.timeoutMs ?? this.timeoutMs
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    const headers: Record<string, string> = {
      'PRIVATE-TOKEN': this.token,
      authorization: `Bearer ${this.token}`,
      accept: 'application/json'
    }
    if (options.body !== undefined) headers['content-type'] = 'application/json'
    let res: Response
    try {
      res = await this.fetchImpl(url, {
        method,
        headers,
        body: options.body === undefined ? undefined : JSON.stringify(options.body),
        signal: controller.signal
      })
    } catch (error) {
      clearTimeout(timer)
      const isAbort = error instanceof Error && error.name === 'AbortError'
      const reason = error instanceof Error ? error.message : String(error)
      throw new GrapeHttpError(
        isAbort
          ? `Grape 请求超时（${timeoutMs}ms，${method} ${path}）`
          : `无法连接 ${this.baseUrl}：${reason}`,
        isAbort ? 'timeout' : 'network'
      )
    } finally {
      clearTimeout(timer)
    }

    const requestId =
      res.headers.get('request-id') || res.headers.get('x-request-id') || ''
    const text = await res.text().catch(() => '')
    let parsed: unknown = {}
    if (text) {
      try {
        parsed = JSON.parse(text)
      } catch {
        if (res.ok && method === 'GET') {
          throw new GrapeHttpError(`Grape ${path} 返回了非 JSON 响应`, 'bad_payload', res.status, requestId)
        }
        parsed = { raw: text.slice(0, 400) }
      }
    }
    const data = rec(parsed) ?? (Array.isArray(parsed) ? { items: parsed } : {})
    const bodyRequestId = str(data.request_id) || requestId
    return { ok: res.ok, status: res.status, data, requestId: bodyRequestId }
  }

  /** Strict JSON request that throws typed GrapeHttpError on non-2xx responses. */
  async request(
    method: 'GET' | 'POST' | 'PUT' | 'DELETE',
    path: string,
    options: { params?: URLSearchParams; body?: unknown; timeoutMs?: number } = {}
  ): Promise<Record<string, unknown>> {
    const r = await this.rawCall(method, path, options)
    if (r.ok) return r.data
    const detail = extractDetailMessage(r.data)
    const upstreamCode = str(r.data.code || r.data.error_code)
    const suffix = detail ? `：${detail}` : ''
    const label = `${method} ${path}`
    if (r.status === 401) {
      throw new GrapeHttpError(
        `Grape 鉴权失败（401）${label}${suffix}`,
        'unauthorized',
        401,
        r.requestId,
        upstreamCode
      )
    }
    if (r.status === 403) {
      throw new GrapeHttpError(
        `Grape 拒绝访问（403）${label}${suffix}`,
        'forbidden',
        403,
        r.requestId,
        upstreamCode
      )
    }
    if (r.status === 404) {
      throw new GrapeHttpError(
        `Grape 接口不存在或目标未找到（404）${label}${suffix}`,
        'not_found',
        404,
        r.requestId,
        upstreamCode
      )
    }
    if (r.status === 409) {
      throw new GrapeHttpError(
        `状态冲突（409）${label}${suffix}`,
        'conflict',
        409,
        r.requestId,
        upstreamCode
      )
    }
    throw new GrapeHttpError(
      `Grape 返回 HTTP ${r.status}（${label}）${suffix}`,
      'http_error',
      r.status,
      r.requestId,
      upstreamCode
    )
  }

  async reposManaged(): Promise<Record<string, unknown>> {
    return this.request('GET', '/api/repos/managed')
  }

  async authProfile(): Promise<Record<string, unknown>> {
    return this.request('GET', '/api/auth/profile')
  }

  async orgsList(): Promise<Record<string, unknown>> {
    return this.request('GET', '/api/orgs')
  }

  async repoDashboard(owner: string, repo: string): Promise<Record<string, unknown>> {
    return this.request(
      'GET',
      `/api/dashboard/repo/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`
    )
  }

  async listIssues(q: {
    owner: string
    repo: string
    status?: string
    statuses?: string[]
    assignees?: string
    mode?: string
    q?: string
    page?: number
    perPage?: number
  }): Promise<Record<string, unknown>> {
    const params = new URLSearchParams()
    if (q.status) params.set('status', q.status)
    for (const s of q.statuses ?? []) if (s) params.append('statuses', s)
    if (q.assignees) params.set('assignees', q.assignees)
    if (q.mode) params.set('mode', q.mode)
    if (q.q) params.set('q', q.q)
    if (q.perPage) params.set('per_page', String(q.perPage))
    if (q.page && q.page > 1) params.set('page', String(q.page))
    return this.request(
      'GET',
      `/api/issues/${encodeURIComponent(q.owner)}/${encodeURIComponent(q.repo)}`,
      { params }
    )
  }

  async listMine(query: { status?: string; repoKey?: string; perPage?: number } = {}): Promise<Record<string, unknown>> {
    const params = new URLSearchParams()
    if (query.status) params.set('status', query.status)
    if (query.repoKey) params.set('repo_key', query.repoKey)
    if (query.perPage) params.set('per_page', String(query.perPage))
    return this.request('GET', '/api/issues/mine', { params })
  }

  async issueDetail(owner: string, repo: string, number: string | number): Promise<Record<string, unknown>> {
    return this.request(
      'GET',
      `/api/issues/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/${encodeURIComponent(String(number))}`
    )
  }

  async issuePipeline(owner: string, repo: string, number: string | number): Promise<Record<string, unknown>> {
    return this.request(
      'GET',
      `/api/issues/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/${encodeURIComponent(String(number))}/pipeline`
    )
  }

  async issueEvents(owner: string, repo: string, number: string | number): Promise<Record<string, unknown>> {
    return this.request(
      'GET',
      `/api/issues/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/${encodeURIComponent(String(number))}/events`
    )
  }

  async eventDetail(seq: number): Promise<Record<string, unknown>> {
    return this.request('GET', `/api/events/detail/${encodeURIComponent(String(seq))}`)
  }

  async sceneDetail(sceneId: string, repoFullName?: string): Promise<Record<string, unknown>> {
    const params = new URLSearchParams()
    if (repoFullName) params.set('repo', repoFullName)
    return this.request('GET', `/api/scenes/${encodeURIComponent(sceneId)}`, { params })
  }

  async scenesWithPipeline(owner: string, repo: string): Promise<Record<string, unknown>> {
    const params = new URLSearchParams({ repo: `${owner}/${repo}` })
    return this.request('GET', '/api/scenes/with-pipeline', { params })
  }

  async createIssue(owner: string, repo: string, payload: Record<string, unknown>): Promise<Record<string, unknown>> {
    return this.request(
      'POST',
      `/api/issues/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`,
      { body: payload, timeoutMs: 45_000 }
    )
  }

  async setStatus(issueId: number, status: string): Promise<void> {
    await this.request('PUT', `/api/issues/${encodeURIComponent(String(issueId))}/status`, {
      body: { status }
    })
  }

  async clarify(issueId: number, message: string): Promise<void> {
    await this.request('POST', `/api/issues/${encodeURIComponent(String(issueId))}/clarify`, {
      body: { message }
    })
  }

  async startIssue(issueId: number): Promise<RawHttpResult> {
    return this.rawCall('POST', `/api/issues/${encodeURIComponent(String(issueId))}/start`, { body: {} })
  }

  async confirmDone(issueId: number, confirmation = 'user_confirmed'): Promise<RawHttpResult> {
    return this.rawCall('POST', `/api/issues/${encodeURIComponent(String(issueId))}/confirm-done`, {
      body: { confirmation },
      timeoutMs: 45_000
    })
  }

  async handoffTargets(issueId: number): Promise<RawHttpResult> {
    return this.rawCall('GET', `/api/issues/${encodeURIComponent(String(issueId))}/handoff/targets`)
  }

  async handoffIssue(issueId: number, targetSceneId: string): Promise<RawHttpResult> {
    return this.rawCall('POST', `/api/issues/${encodeURIComponent(String(issueId))}/handoff`, {
      body: { target_scene_id: targetSceneId },
      timeoutMs: 45_000
    })
  }

  async redispatchEvent(seq: number): Promise<RawHttpResult> {
    return this.rawCall('POST', `/api/events/${encodeURIComponent(String(seq))}/redispatch`, { body: {} })
  }

  async listTakeovers(repoKey: string, issueNumber?: string): Promise<RawHttpResult> {
    const qs = new URLSearchParams({ repo_key: repoKey, status: 'active' })
    const bare = String(issueNumber ?? '').replace(/^#/, '').trim()
    if (bare) qs.set('issue_id', bare)
    return this.rawCall('GET', '/api/takeover/sessions', { params: qs })
  }

  async versionGate(): Promise<RawHttpResult> {
    return this.rawCall('GET', '/api/version-gate', { timeoutMs: 8000 })
  }
}

export function extractDetailMessage(data: Record<string, unknown>): string {
  const candidate = data.detail ?? data.message ?? data.error ?? data.msg
  if (typeof candidate === 'string') return candidate.slice(0, 240)
  const obj = rec(candidate)
  if (obj) {
    const nested = str(obj.message || obj.error || obj.detail)
    if (nested) return nested.slice(0, 240)
  }
  if (candidate !== undefined) return JSON.stringify(candidate).slice(0, 240)
  return ''
}

export function projectSceneNodesSafe(raw: unknown) {
  return projectSceneNodes(raw)
}
