import type {
  JsonValue,
  PluginRequestArgs,
  PluginRequestOptions,
  PluginRequestOutput,
  PluginRequests
} from 'orca'
import { normalizeIssueNumber } from './issue-number'
import { createInitialPanelState, type PanelNotice, type PanelState, type PanelTab } from './panel-state'
import { PANEL_CSS } from './panel-styles'
import { renderPanelHtml } from './panel-views'
import type { RepoIssueItem } from './protocol'

const orca = window.orca
const state: PanelState = createInitialPanelState()
const PIN_POLL_MS = 20_000
const WORKER_POLL_MS = 20_000
const LONG_RPC_MS = 120_000

/** Strip `undefined` fields recursively because Orca IPC validates `input` against strict JSON. */
function cleanJsonValue(value: unknown): JsonValue | undefined {
  if (value === undefined) return undefined
  if (
    value === null ||
    typeof value === 'string' ||
    typeof value === 'number' ||
    typeof value === 'boolean'
  ) {
    return value
  }
  if (Array.isArray(value)) {
    return value
      .map((item) => cleanJsonValue(item))
      .filter((item): item is JsonValue => item !== undefined)
  }
  if (typeof value === 'object') {
    const out: Record<string, JsonValue> = {}
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      const cleaned = cleanJsonValue(v)
      if (cleaned !== undefined) out[k] = cleaned
    }
    return out
  }
  return undefined
}

function rpc<K extends keyof PluginRequests>(
  name: K,
  ...args: PluginRequestArgs<K>
): Promise<PluginRequestOutput<K>> {
  const [rawInput, opts] = args as [unknown?, PluginRequestOptions?]
  const cleaned = cleanJsonValue(rawInput)
  const rawReq = orca.plugin.request.bind(orca.plugin) as unknown as (
    n: string,
    input?: JsonValue,
    options?: PluginRequestOptions
  ) => Promise<PluginRequestOutput<K>>
  if (cleaned === undefined && !opts) return rawReq(String(name))
  if (!opts) return rawReq(String(name), cleaned)
  return rawReq(String(name), cleaned ?? {}, opts)
}

let noticeTimer: ReturnType<typeof setTimeout> | null = null

function clearNotice(): void {
  if (noticeTimer) {
    clearTimeout(noticeTimer)
    noticeTimer = null
  }
  if (state.notice) {
    state.notice = null
    render()
  }
}

function setNotice(tone: PanelNotice['tone'], text: string): void {
  if (noticeTimer) {
    clearTimeout(noticeTimer)
    noticeTimer = null
  }
  state.notice = { tone, text }
  render()
  const ttlMs = tone === 'ok' ? 2800 : tone === 'info' ? 3500 : tone === 'warn' ? 5500 : 8000
  noticeTimer = setTimeout(() => {
    noticeTimer = null
    if (state.notice?.text === text) {
      state.notice = null
      render()
    }
  }, ttlMs)
}

function injectStyles(): void {
  if (document.getElementById('grape-orca-styles')) return
  const style = document.createElement('style')
  style.id = 'grape-orca-styles'
  style.textContent = PANEL_CSS
  document.head.appendChild(style)
}

function render(): void {
  injectStyles()
  const active = document.activeElement as
    | (HTMLElement & { selectionStart?: number | null; selectionEnd?: number | null })
    | null
  const activeBind = active?.dataset?.bind || ''
  const activeId = active?.id || ''
  const selStart = typeof active?.selectionStart === 'number' ? active.selectionStart : null
  const selEnd = typeof active?.selectionEnd === 'number' ? active.selectionEnd : null

  const prevBody = document.getElementById('g-body')
  const scrollTop = prevBody ? prevBody.scrollTop : 0
  const root = document.getElementById('app') || ensureRoot()
  root.innerHTML = renderPanelHtml(state)
  const nextBody = document.getElementById('g-body')
  if (nextBody) nextBody.scrollTop = scrollTop
  autoSizeChatInput()

  const selector = activeId
    ? `#${CSS.escape(activeId)}`
    : activeBind
      ? `[data-bind="${CSS.escape(activeBind)}"]`
      : ''
  if (selector) {
    const nextEl = root.querySelector(selector) as
      | (HTMLElement & { setSelectionRange?: (a: number, b: number) => void })
      | null
    if (nextEl) {
      nextEl.focus({ preventScroll: true })
      if (selStart !== null && selEnd !== null && typeof nextEl.setSelectionRange === 'function') {
        try {
          nextEl.setSelectionRange(selStart, selEnd)
        } catch {
          // Non-text inputs ignore setSelectionRange.
        }
      }
    }
  }
}

function autoSizeChatInput(): void {
  const ta = document.getElementById('g-chat-input') as HTMLTextAreaElement | null
  if (!ta) return
  ta.style.height = 'auto'
  ta.style.height = `${Math.min(Math.max(ta.scrollHeight, 36), 144)}px`
}

function ensureRoot(): HTMLElement {
  const el = document.createElement('div')
  el.id = 'app'
  document.body.innerHTML = ''
  document.body.appendChild(el)
  return el
}

async function copyText(text: string, okMsg: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text)
    setNotice('ok', okMsg)
  } catch {
    setNotice('warn', '剪贴板写入失败，请手动复制。')
  }
}

async function refreshConnection(): Promise<void> {
  const [conn, settings, probe] = await Promise.all([
    rpc('grape.connection.get'),
    rpc('grape.settings.get').catch(() => null),
    rpc('grape.agents.probe').catch(() => null)
  ])
  state.connection = conn
  state.baseUrlDraft = conn.baseUrl
  if (settings) {
    state.defaultAgentDraft = settings.defaultAgent || 'atomcode -y'
    state.fallbackAgentDraft = settings.fallbackAgent || 'claude'
    state.batchAgent = settings.defaultAgent || 'atomcode -y'
  }
  if (probe) state.agentProbe = probe
  if (!conn.configured) state.settingsOpen = true
  render()
}

async function refreshPins(force = false): Promise<void> {
  state.pinsLoading = true
  render()
  try {
    const res = await rpc('grape.pins.refresh', { force })
    state.pins = res.pins
    const takeovers: typeof state.activeTakeovers = {}
    await Promise.all(
      res.pins.map(async (p) => {
        const t = await orca.plugin
          .request('grape.takeover.list', {
            platform: p.platform,
            repo: `${p.owner}/${p.repo}`,
            issue: p.number
          })
          .catch(() => ({ sessions: [] }))
        if (t.sessions.length) takeovers[p.key] = t.sessions
      })
    )
    state.activeTakeovers = takeovers
  } catch (err) {
    setNotice('err', err instanceof Error ? err.message : String(err))
  } finally {
    state.pinsLoading = false
    render()
  }
}

async function loadTargetsAndDispatches(): Promise<void> {
  const [targets, dispatches] = await Promise.all([
    rpc('grape.orca.targets').catch(() => null),
    rpc('grape.dispatch.list').catch(() => ({ records: [] }))
  ])
  if (targets) {
    state.targets = targets
    if (!state.batchProjectId) {
      state.batchProjectId =
        (targets.focused?.kind === 'git' ? targets.focused.projectId : '') ||
        targets.projects[0]?.id ||
        ''
    }
  }
  state.dispatches = dispatches.records
  render()
}

async function loadRepos(force = false): Promise<void> {
  state.reposLoading = true
  render()
  try {
    state.reposResult = await rpc('grape.repos.list', { force })
  } catch (err) {
    setNotice('err', err instanceof Error ? err.message : String(err))
  } finally {
    state.reposLoading = false
    render()
  }
}

async function loadRepoIssues(page = 1): Promise<void> {
  if (!state.selectedRepo) return
  state.repoIssuesLoading = true
  render()
  try {
    const r = state.selectedRepo
    const res = await rpc('grape.repo.issues', {
      owner: r.owner,
      repo: r.repo,
      platform: r.platform,
      status: state.issueStatusFilter || undefined,
      q: state.issueQ.trim() || undefined,
      page
    })
    state.repoIssues = page > 1 ? [...state.repoIssues, ...res.issues] : res.issues
    state.issuePage = res.page
    state.issueHasMore = res.hasMore === true
  } catch (err) {
    setNotice('err', err instanceof Error ? err.message : String(err))
  } finally {
    state.repoIssuesLoading = false
    render()
  }
}

async function openBrowseIssueDetail(issue: RepoIssueItem): Promise<void> {
  state.tab = 'browse'
  state.browseDetail = {
    issue,
    pipeline: null,
    pipelineUrl: '',
    sceneUnknown: false,
    task: null,
    events: [],
    eventsTotal: 0,
    eventsHasMore: false,
    eventsLoading: true,
    eventsFetchedAt: null,
    links: null,
    takeovers: []
  }
  render()
  const [pipeRes, evRes, taskRes, linksRes, tkRes] = await Promise.allSettled([
    rpc('grape.issue.pipeline', {
      owner: issue.owner,
      repo: issue.repo,
      number: issue.number,
      force: true
    }),
    rpc('grape.issue.events', {
      owner: issue.owner,
      repo: issue.repo,
      number: issue.number,
      limit: 50,
      offset: 0
    }),
    rpc('grape.issue.task', {
      platform: issue.platform,
      owner: issue.owner,
      repo: issue.repo,
      number: issue.number
    }),
    rpc('grape.issue.links', { repoKey: issue.repoKey, number: issue.number }),
    rpc('grape.takeover.list', {
      platform: issue.platform,
      repo: `${issue.owner}/${issue.repo}`,
      issue: issue.number
    })
  ])
  if (!state.browseDetail) return
  if (pipeRes.status === 'fulfilled') {
    state.browseDetail.pipeline = pipeRes.value.view
    state.browseDetail.pipelineUrl = pipeRes.value.url
    state.browseDetail.sceneUnknown = pipeRes.value.sceneUnknown
  }
  if (evRes.status === 'fulfilled') {
    state.browseDetail.events = evRes.value.events
    state.browseDetail.eventsTotal = evRes.value.page?.total ?? evRes.value.events.length
    state.browseDetail.eventsHasMore = evRes.value.page?.hasMore === true
    state.browseDetail.eventsFetchedAt = evRes.value.fetchedAt
  }
  if (taskRes.status === 'fulfilled') state.browseDetail.task = taskRes.value
  if (linksRes.status === 'fulfilled') state.browseDetail.links = linksRes.value
  if (tkRes.status === 'fulfilled') state.browseDetail.takeovers = tkRes.value.sessions
  state.browseDetail.eventsLoading = false
  render()
}

async function loadChatConfig(): Promise<void> {
  try {
    state.chatConfig = await rpc('grape.chat.config')
    render()
  } catch {
    // Ignore transient config read errors; message list still loads.
  }
}

async function openIssueChat(repoKey: string, issueNumber: string): Promise<void> {
  state.tab = 'chat'
  state.chatRepoKey = repoKey
  render()
  try {
    void loadChatConfig()
    const ensured = await rpc('grape.chat.ensureIssue', { repoKey, issueNumber })
    await loadChatConversations()
    await selectChatConversation(ensured.conversationId, `Issue #${issueNumber}`)
  } catch (err) {
    setNotice('err', err instanceof Error ? err.message : String(err))
  }
}

async function loadChatConversations(): Promise<void> {
  state.chatLoading = true
  render()
  try {
    const res = await rpc('grape.chat.conversations', { repoKey: state.chatRepoKey })
    state.chatConversations = res.conversations
  } catch (err) {
    setNotice('err', err instanceof Error ? err.message : String(err))
  } finally {
    state.chatLoading = false
    render()
  }
}

async function selectChatConversation(id: string, label?: string): Promise<void> {
  state.chatActiveId = id
  state.chatListOpen = false
  const hit = state.chatConversations.find((c) => c.id === id)
  state.chatActiveLabel = label || hit?.title || id
  render()
  try {
    const res = await rpc('grape.chat.messages', { conversationId: id })
    state.chatMessages = res.messages
    render()
    const box = document.getElementById('g-chat-msgs')
    if (box) box.scrollTop = box.scrollHeight
  } catch (err) {
    setNotice('err', err instanceof Error ? err.message : String(err))
  }
}

async function checkWorker(): Promise<void> {
  state.workerLoading = true
  render()
  try {
    state.workerCheck = await rpc('grape.worker.check')
  } catch (err) {
    setNotice('err', err instanceof Error ? err.message : String(err))
  } finally {
    state.workerLoading = false
    render()
  }
}

async function startTakeover(opts: {
  platform: string
  owner: string
  repo: string
  issueNumber: string
  agentType: string
}): Promise<void> {
  try {
    setNotice('info', `正在接管 ${opts.owner}/${opts.repo} #${opts.issueNumber} (${opts.agentType})…`)
    await loadTargetsAndDispatches()
    const focused = state.targets?.focused
    const matchingProj = state.targets?.projects.find((p) =>
      p.name.toLowerCase().includes(opts.repo.toLowerCase())
    )
    const res = await rpc(
      'grape.takeover.start',
      {
        ...opts,
        projectId: matchingProj?.id,
        useFocusedWorkspace: !matchingProj && Boolean(focused?.workspaceId)
      },
      { timeoutMs: LONG_RPC_MS }
    )
    state.localTakeover = res
    setNotice(
      'ok',
      res.terminalId
        ? `已接管并在 Orca 启动 ${res.launchedAgent} 会话（${res.workspaceName}）`
        : `已接管到本地目录 ${res.workspaceCwd}（可复制 Prompt 到工作区执行）`
    )
    await refreshPins(true)
  } catch (err) {
    setNotice('err', err instanceof Error ? err.message : String(err))
  }
}

async function handleAction(el: HTMLElement): Promise<void> {
  const act = el.dataset.act
  if (!act) return

  if (act === 'tab') {
    const next = el.dataset.tab as PanelTab
    state.tab = next
    render()
    if (next === 'browse' && !state.reposResult) void loadRepos(false)
    if (next === 'chat') {
      if (!state.reposResult) void loadRepos(false)
      if (!state.chatConfig) void loadChatConfig()
      if (state.chatConversations.length === 0) void loadChatConversations()
    }
    if (next === 'machine') void checkWorker()
    return
  }

  if (act === 'toggle-settings') {
    state.settingsOpen = !state.settingsOpen
    render()
    return
  }
  if (act === 'notice-dismiss') {
    clearNotice()
    return
  }
  if (act === 'gate-dismiss') {
    state.gateDismissed = true
    render()
    return
  }
  if (act === 'agents-probe') {
    try {
      const probe = await rpc('grape.agents.probe')
      state.agentProbe = probe
      render()
      const installedCount = probe.agents.filter((a) => a.installed).length + (probe.atomcodeAvailable ? 1 : 0)
      setNotice('ok', `已探测本机可用 Agent（共 ${installedCount} 个已安装）`)
    } catch (err) {
      setNotice('err', err instanceof Error ? err.message : String(err))
    }
    return
  }
  if (act === 'default-agent-save') {
    const val = state.defaultAgentDraft.trim() || 'atomcode -y'
    state.defaultAgentDraft = val
    state.batchAgent = val
    try {
      await rpc('grape.settings.set', { defaultAgent: val })
      render()
      setNotice('ok', `已将默认 Agent 设为 ${val}`)
    } catch (err) {
      setNotice('err', err instanceof Error ? err.message : String(err))
    }
    return
  }
  if (act === 'conn-save') {
    try {
      await rpc('grape.settings.set', {
        defaultAgent: state.defaultAgentDraft,
        fallbackAgent: state.fallbackAgentDraft
      }).catch(() => {})
      const next = await rpc('grape.connection.save', {
        baseUrl: state.baseUrlDraft,
        token: state.tokenDraft || undefined
      })
      state.connection = next
      state.tokenDraft = ''
      if (next.error) setNotice('err', next.error)
      else {
        state.settingsOpen = false
        setNotice('ok', '已连接到 Grape 服务')
        void refreshPins(true)
        void loadRepos(true)
      }
    } catch (err) {
      setNotice('err', err instanceof Error ? err.message : String(err))
    }
    return
  }
  if (act === 'conn-clear') {
    state.connection = await rpc('grape.connection.clear')
    state.tokenDraft = ''
    setNotice('warn', '已清除 Grape 凭据')
    return
  }

  if (act === 'pin-add-input') {
    const m = /^(?:([a-z]+):)?([^/\s]+)\/([^#\s]+)#([A-Za-z0-9]+)$/.exec(state.pinInput.trim())
    if (!m) {
      setNotice('warn', '格式示例：owner/repo#123 或 gitcode:owner/repo#123')
      return
    }
    const res = await rpc('grape.pins.add', {
      platform: m[1] || 'gitcode',
      owner: m[2],
      repo: m[3],
      number: m[4]
    })
    state.pins = res.pins
    if (res.added) state.pinInput = ''
    if (res.notice) setNotice('warn', res.notice)
    render()
    return
  }
  if (act === 'pins-refresh') {
    await refreshPins(true)
    return
  }
  if (act === 'pin-refresh-one') {
    const key = el.dataset.key || ''
    const res = await rpc('grape.pins.refreshOne', { key, force: true })
    state.pins = state.pins.map((p) => (p.key === key ? res.card : p))
    render()
    return
  }
  if (act === 'pin-remove') {
    const res = await rpc('grape.pins.remove', { key: el.dataset.key || '' })
    state.pins = res.pins
    render()
    return
  }
  if (act === 'pin-move') {
    const delta = Number(el.dataset.delta) === -1 ? -1 : 1
    const res = await rpc('grape.pins.move', { key: el.dataset.key || '', delta })
    state.pins = res.pins
    render()
    return
  }
  if (act === 'pin-open-detail') {
    const platform = el.dataset.platform || 'gitcode'
    const owner = el.dataset.owner || ''
    const repo = el.dataset.repo || ''
    const number = el.dataset.issue || ''
    const task = await orca.plugin
      .request('grape.issue.task', { platform, owner, repo, number })
      .catch(() => null)
    await openBrowseIssueDetail({
      id: task?.id ?? 0,
      number,
      repoKey: `${platform}:${owner}/${repo}`,
      platform,
      owner,
      repo,
      title: task?.title || `#${number}`,
      status: task?.status || 'active',
      stage: task?.stage || '',
      sceneName: '',
      assignee: '',
      eventsCount: 0,
      running: task?.isRunning ?? false,
      isPr: false,
      description: task?.taskDescription || '',
      createdAt: '',
      latestEvent: null
    })
    return
  }
  if (act === 'pin-confirm-done' || act === 'detail-confirm-done') {
    try {
      let id = Number(el.dataset.id || 0)
      if (!id) {
        const task = await rpc('grape.issue.task', {
          platform: el.dataset.platform || 'gitcode',
          owner: el.dataset.owner || '',
          repo: el.dataset.repo || '',
          number: el.dataset.issue || ''
        })
        id = task.id
      }
      if (!id) {
        setNotice('warn', '缺少内部 issue id，无法确认完成')
        return
      }
      await rpc('grape.issue.confirmDone', { id })
      setNotice('ok', '已确认需求完成')
      void refreshPins(true)
    } catch (err) {
      setNotice('err', err instanceof Error ? err.message : String(err))
    }
    return
  }
  if (act === 'pin-handoff-open') {
    const key = el.dataset.key || ''
    state.handoffTargetByIssue[key] = { loading: true, targets: [], selected: '' }
    render()
    try {
      const task = await rpc('grape.issue.task', {
        platform: el.dataset.platform || 'gitcode',
        owner: el.dataset.owner || '',
        repo: el.dataset.repo || '',
        number: el.dataset.issue || ''
      })
      if (!task.id) throw new Error('缺少内部 issue id')
      const res = await rpc('grape.issue.handoffTargets', { id: task.id })
      const firstAvail = res.targets.find((t) => !t.isCurrent)?.id || ''
      state.handoffTargetByIssue[key] = { loading: false, targets: res.targets, selected: firstAvail }
    } catch (err) {
      delete state.handoffTargetByIssue[key]
      setNotice('err', err instanceof Error ? err.message : String(err))
    }
    render()
    return
  }
  if (act === 'pin-handoff-close') {
    delete state.handoffTargetByIssue[el.dataset.key || '']
    render()
    return
  }
  if (act === 'pin-handoff-submit') {
    const key = el.dataset.key || ''
    const sel = state.handoffTargetByIssue[key]?.selected
    if (!sel) {
      setNotice('warn', '请先选择目标流水线')
      return
    }
    try {
      const task = await rpc('grape.issue.task', {
        platform: el.dataset.platform || 'gitcode',
        owner: el.dataset.owner || '',
        repo: el.dataset.repo || '',
        number: el.dataset.issue || ''
      })
      const res = await rpc('grape.issue.handoff', { id: task.id, targetSceneId: sel })
      delete state.handoffTargetByIssue[key]
      setNotice(res.ok ? 'ok' : 'warn', res.ok ? `已移交（seq ${res.seq}）` : res.message || '未执行移交')
      void refreshPins(true)
    } catch (err) {
      setNotice('err', err instanceof Error ? err.message : String(err))
    }
    return
  }
  if (act === 'pin-copy-open') {
    const platform = el.dataset.platform || 'gitcode'
    const owner = el.dataset.owner || ''
    const repo = el.dataset.repo || ''
    const number = el.dataset.issue || ''
    try {
      const [task, scenesRes] = await Promise.all([
        rpc('grape.issue.task', { platform, owner, repo, number }),
        rpc('grape.repo.scenes', { owner, repo })
      ])
      state.copyModal = {
        open: true,
        owner,
        repo,
        platform,
        title: task.title ? `[复制] ${task.title}`.slice(0, 200) : `复制 #${number}`,
        description: task.taskDescription || `源需求：${owner}/${repo}#${number}`,
        sceneId: task.sceneId || scenesRes.scenes[0]?.id || '',
        scenes: scenesRes.scenes,
        submitting: false,
        error: ''
      }
      render()
    } catch (err) {
      setNotice('err', err instanceof Error ? err.message : String(err))
    }
    return
  }
  if (act === 'copy-modal-close') {
    state.copyModal = null
    render()
    return
  }
  if (act === 'copy-modal-submit' && state.copyModal) {
    state.copyModal.submitting = true
    state.copyModal.error = ''
    render()
    try {
      const res = await rpc('grape.issue.create', {
        owner: state.copyModal.owner,
        repo: state.copyModal.repo,
        platform: state.copyModal.platform,
        title: state.copyModal.title,
        description: state.copyModal.description,
        sceneId: state.copyModal.sceneId || undefined
      })
      state.copyModal = null
      setNotice('ok', res.number ? `已创建 #${res.number}` : res.message || '已创建')
      await refreshPins(true)
    } catch (err) {
      if (state.copyModal) {
        state.copyModal.submitting = false
        state.copyModal.error = err instanceof Error ? err.message : String(err)
        render()
      }
    }
    return
  }
  if (act === 'pin-dispatch-here' || act === 'browse-detail-dispatch') {
    try {
      let payload
      if (act === 'browse-detail-dispatch' && state.browseDetail) {
        const it = state.browseDetail.issue
        payload = {
          repoKey: it.repoKey,
          number: it.number,
          issueId: it.id,
          title: it.title,
          stage: it.stage,
          sceneName: it.sceneName,
          status: it.status,
          description: it.description
        }
      } else {
        const platform = el.dataset.platform || 'gitcode'
        const owner = el.dataset.owner || ''
        const repo = el.dataset.repo || ''
        const number = el.dataset.issue || ''
        const task = await rpc('grape.issue.task', { platform, owner, repo, number })
        payload = {
          repoKey: task.repoKey || `${platform}:${owner}/${repo}`,
          number,
          issueId: task.id,
          title: task.title || `#${number}`,
          stage: task.stage,
          status: task.status,
          description: task.taskDescription
        }
      }
      const res = await rpc('grape.dispatch.one', payload)
      setNotice('ok', `${res.record.agent} 已在 ${res.record.workspaceName} 启动`)
      await loadTargetsAndDispatches()
    } catch (err) {
      setNotice('err', err instanceof Error ? err.message : String(err))
    }
    return
  }

  // Takeover & Redispatch
  if (act === 'takeover-start') {
    await startTakeover({
      platform: el.dataset.platform || 'gitcode',
      owner: el.dataset.owner || '',
      repo: el.dataset.repo || '',
      issueNumber: el.dataset.issue || '',
      agentType: el.dataset.agent || 'coding'
    })
    return
  }
  if (act === 'takeover-focus') {
    await rpc('grape.takeover.focusSession', {
      workspaceId: el.dataset.ws || undefined,
      terminalId: el.dataset.term || undefined
    })
    return
  }
  if (act === 'takeover-copy-prompt' && state.localTakeover) {
    await copyText(state.localTakeover.prompt, '已复制接管 Prompt')
    return
  }
  if (act === 'takeover-req-finish') {
    try {
      await rpc('grape.takeover.requestFinish', { takeoverId: el.dataset.tid || '' })
      setNotice('ok', '已提交完成申请（request-finish）')
    } catch (err) {
      setNotice('err', err instanceof Error ? err.message : String(err))
    }
    return
  }
  if (act === 'takeover-finish') {
    try {
      const tid = el.dataset.tid || ''
      const cwd = el.dataset.cwd || ''
      const res = await rpc('grape.takeover.finish', { takeoverId: tid, workspaceCwd: cwd })
      await rpc('grape.takeover.release', { takeoverId: tid, workspaceCwd: cwd }).catch(() => {})
      state.localTakeover = null
      setNotice('ok', res.message)
      await refreshPins(true)
    } catch (err) {
      setNotice('err', err instanceof Error ? err.message : String(err))
    }
    return
  }
  if (act === 'takeover-abort') {
    try {
      await rpc('grape.takeover.abort', {
        takeoverId: el.dataset.tid || '',
        workspaceCwd: el.dataset.cwd || ''
      })
      state.localTakeover = null
      setNotice('warn', '已放弃接管并交回平台')
      await refreshPins(true)
    } catch (err) {
      setNotice('err', err instanceof Error ? err.message : String(err))
    }
    return
  }
  if (act === 'redispatch') {
    try {
      const seq = Number(el.dataset.seq || 0)
      const res = await rpc('grape.event.redispatch', { seq })
      setNotice(res.ok ? 'ok' : 'warn', res.ok ? `已重新派发（task ${res.taskId || ''}）` : res.message || '未派发')
      void refreshPins(true)
    } catch (err) {
      setNotice('err', err instanceof Error ? err.message : String(err))
    }
    return
  }

  // Batch & Dispatches
  if (act === 'dispatches-toggle') {
    state.dispatchesOpen = !state.dispatchesOpen
    render()
    return
  }
  if (act === 'batch-clear') {
    state.batchQueue = []
    render()
    return
  }
  if (act === 'batch-run') {
    try {
      const res = await rpc('grape.dispatch.batch', {
        issues: state.batchQueue.map((i) => ({
          repoKey: i.repoKey,
          number: i.number,
          issueId: i.id,
          title: i.title,
          stage: i.stage,
          sceneName: i.sceneName,
          status: i.status,
          description: i.description
        })),
        projectId: state.batchProjectId || undefined,
        agent: state.batchAgent || undefined
      })
      state.batchQueue = []
      setNotice(
        res.failed.length ? 'warn' : 'ok',
        `批量启动 ${res.dispatched.length} 个 Worktree${res.failed.length ? `，失败 ${res.failed.length} 个：${res.failed[0].error}` : ''}`
      )
      await loadTargetsAndDispatches()
    } catch (err) {
      setNotice('err', err instanceof Error ? err.message : String(err))
    }
    return
  }
  if (act === 'dispatch-writeback') {
    try {
      const res = await rpc('grape.dispatch.writeBack', { issueKey: el.dataset.key || '' })
      setNotice(res.error ? 'warn' : 'ok', res.error ? res.error : `已回写 ${res.issueKey}`)
      await loadTargetsAndDispatches()
    } catch (err) {
      setNotice('err', err instanceof Error ? err.message : String(err))
    }
    return
  }

  // Browse
  if (act === 'repos-refresh') {
    await loadRepos(true)
    return
  }
  if (act === 'copy-repos-diag' && state.reposResult) {
    await copyText(state.reposResult.diagnostics.rendered, '已复制诊断信息')
    return
  }
  if (act === 'platform-toggle') {
    const p = el.dataset.platform || ''
    state.collapsedPlatforms[p] = !state.collapsedPlatforms[p]
    render()
    return
  }
  if (act === 'repo-open') {
    const key = el.dataset.key || ''
    const repo = state.reposResult?.repos.find((r) => r.repoKey === key) || null
    if (!repo) return
    state.selectedRepo = repo
    state.browseDetail = null
    state.issuePage = 1
    state.repoIssues = []
    render()
    void loadRepoIssues(1)
    return
  }
  if (act === 'browse-back') {
    state.selectedRepo = null
    state.browseDetail = null
    state.createFormOpen = false
    render()
    return
  }
  if (act === 'dash-toggle' && state.selectedRepo) {
    state.dashboardOpen = !state.dashboardOpen
    render()
    if (state.dashboardOpen && !state.dashboard) {
      try {
        state.dashboard = await rpc('grape.repo.dashboard', {
          owner: state.selectedRepo.owner,
          repo: state.selectedRepo.repo
        })
      } catch (err) {
        state.dashboardOpen = false
        setNotice('warn', err instanceof Error ? err.message : String(err))
      }
      render()
    }
    return
  }
  if (act === 'create-open' && state.selectedRepo) {
    state.createFormOpen = true
    state.createError = ''
    render()
    const scenesRes = await orca.plugin
      .request('grape.repo.scenes', { owner: state.selectedRepo.owner, repo: state.selectedRepo.repo })
      .catch(() => ({ scenes: [], degraded: true }))
    state.createScenes = scenesRes.scenes
    render()
    return
  }
  if (act === 'create-close') {
    state.createFormOpen = false
    render()
    return
  }
  if (act === 'create-submit' && state.selectedRepo) {
    state.createSubmitting = true
    state.createError = ''
    render()
    const mode = el.dataset.mode === 'takeover' ? 'takeover' : 'create'
    try {
      const res = await rpc('grape.issue.create', {
        owner: state.selectedRepo.owner,
        repo: state.selectedRepo.repo,
        platform: state.selectedRepo.platform,
        title: state.createTitle,
        description: state.createDesc,
        sceneId: state.createSceneId || undefined
      })
      state.createFormOpen = false
      state.createTitle = ''
      state.createDesc = ''
      setNotice('ok', res.number ? `已创建 #${res.number}` : res.message || '已创建')
      await loadRepoIssues(1)
      if (mode === 'takeover' && res.number) {
        await startTakeover({
          platform: state.selectedRepo.platform,
          owner: state.selectedRepo.owner,
          repo: state.selectedRepo.repo,
          issueNumber: res.number,
          agentType: 'coding'
        })
      }
    } catch (err) {
      state.createError = err instanceof Error ? err.message : String(err)
    } finally {
      state.createSubmitting = false
      render()
    }
    return
  }
  if (act === 'repo-issues-refresh' || act === 'issue-search') {
    await loadRepoIssues(1)
    return
  }
  if (act === 'issue-status-chip') {
    state.issueStatusFilter = el.dataset.status || ''
    await loadRepoIssues(1)
    return
  }
  if (act === 'issue-next-page') {
    await loadRepoIssues(state.issuePage + 1)
    return
  }
  if (act === 'issue-pin-quick') {
    const num = el.dataset.number || ''
    const repo =
      el.dataset.owner && el.dataset.repo
        ? {
            platform: el.dataset.platform || 'gitcode',
            owner: el.dataset.owner,
            repo: el.dataset.repo
          }
        : state.selectedRepo || state.browseDetail?.issue
    if (!repo || !num) return
    const res = await rpc('grape.pins.add', {
      platform: repo.platform,
      owner: repo.owner,
      repo: repo.repo,
      number: normalizeIssueNumber(num) || num
    })
    state.pins = res.pins
    setNotice(res.added ? 'ok' : 'warn', res.notice || `已 Pin #${num}`)
    render()
    return
  }
  if (act === 'issue-batch-toggle') {
    const num = el.dataset.number || ''
    const item = state.repoIssues.find((i) => i.number === num)
    if (!item) return
    const exists = state.batchQueue.some((b) => b.repoKey === item.repoKey && b.number === item.number)
    if (exists) {
      state.batchQueue = state.batchQueue.filter((b) => !(b.repoKey === item.repoKey && b.number === item.number))
    } else {
      if (state.batchQueue.length && state.batchQueue[0].repoKey !== item.repoKey) {
        setNotice('warn', '批量队列只能包含同一个仓库的需求')
        return
      }
      state.batchQueue = [...state.batchQueue, item]
    }
    render()
    return
  }
  if (act === 'issue-open') {
    const num = el.dataset.number || ''
    const item = state.repoIssues.find((i) => i.number === num)
    if (item) await openBrowseIssueDetail(item)
    return
  }
  if (act === 'browse-detail-back') {
    state.browseDetail = null
    render()
    return
  }
  if (act === 'browse-detail-refresh' && state.browseDetail) {
    await openBrowseIssueDetail(state.browseDetail.issue)
    return
  }
  if (act === 'browse-events-more' && state.browseDetail) {
    const d = state.browseDetail
    const res = await rpc('grape.issue.events', {
      owner: d.issue.owner,
      repo: d.issue.repo,
      number: d.issue.number,
      limit: 50,
      offset: d.events.length
    })
    d.events = [...d.events, ...res.events]
    d.eventsHasMore = res.page?.hasMore === true
    render()
    return
  }

  // Chat
  if (act === 'issue-chat') {
    await openIssueChat(el.dataset.repoKey || '', el.dataset.issue || '')
    return
  }
  if (act === 'chat-toggle-list') {
    state.chatListOpen = !state.chatListOpen
    render()
    return
  }
  if (act === 'chat-quick-prompt' && state.chatActiveId) {
    state.chatInput = el.dataset.prompt || ''
    const btn = document.querySelector('[data-act="chat-send"]') as HTMLElement | null
    if (btn) await handleAction(btn)
    return
  }
  if (act === 'chat-copy-msg') {
    const id = Number(el.dataset.id || 0)
    const hit = state.chatMessages.find((m) => m.id === id)
    if (hit) await copyText(hit.content, '已复制回复内容')
    return
  }
  if (act === 'copy-code') {
    const code = el.closest('.g-code-wrap')?.querySelector('code')?.textContent || ''
    if (code) await copyText(code, '已复制代码')
    return
  }
  if (act === 'chat-stop' && state.chatActiveTaskId) {
    try {
      await rpc('grape.chat.cancel', { taskId: state.chatActiveTaskId })
      setNotice('info', '正在停止生成…')
    } catch (err) {
      setNotice('err', err instanceof Error ? err.message : String(err))
    }
    return
  }
  if (act === 'chat-switch-healthy') {
    const rid = Number(el.dataset.rid || 0)
    if (!rid) return
    try {
      state.chatConfig = await rpc('grape.chat.setEngine', {
        runtimeId: rid,
        engineUid: el.dataset.uid || undefined
      })
      setNotice('ok', `已切换 Chat 引擎为 ${state.chatConfig.selected?.displayName || rid}`)
    } catch (err) {
      setNotice('err', err instanceof Error ? err.message : String(err))
    }
    return
  }
  if (act === 'chat-create') {
    try {
      const created = await rpc(
        'grape.chat.create',
        state.chatRepoKey ? { repoKey: state.chatRepoKey } : {}
      )
      await loadChatConversations()
      const repoShort = state.chatRepoKey
        ? state.chatRepoKey.includes(':')
          ? state.chatRepoKey.split(':').slice(1).join(':')
          : state.chatRepoKey
        : ''
      await selectChatConversation(created.conversationId, repoShort ? `新对话 · ${repoShort}` : '新对话')
      document.getElementById('g-chat-input')?.focus()
    } catch (err) {
      setNotice('err', err instanceof Error ? err.message : String(err))
    }
    return
  }
  if (act === 'chat-refresh') {
    await Promise.all([loadChatConversations(), loadChatConfig()])
    return
  }
  if (act === 'chat-refresh-engine') {
    await loadChatConfig()
    setNotice('ok', '已刷新 Chat 引擎状态')
    return
  }
  if (act === 'targets-refresh') {
    try {
      const targets = await rpc('grape.targets.list')
      state.targets = targets
      if (!state.batchProjectId && targets.projects[0]) {
        state.batchProjectId = targets.projects[0].id
      }
      render()
      setNotice('ok', '已刷新 Orca 项目列表')
    } catch (err) {
      setNotice('err', err instanceof Error ? err.message : String(err))
    }
    return
  }
  if (act === 'chat-select') {
    await selectChatConversation(el.dataset.id || '')
    return
  }
  if (act === 'chat-reload-msgs' && state.chatActiveId) {
    await selectChatConversation(state.chatActiveId, state.chatActiveLabel)
    return
  }
  if (act === 'chat-rm-img') {
    const idx = Number(el.dataset.idx)
    state.chatImages = state.chatImages.filter((_, i) => i !== idx)
    render()
    return
  }
  if (act === 'chat-send' && state.chatActiveId) {
    if (state.chatSending) return
    const text = state.chatInput.trim()
    if (!text && state.chatImages.length === 0) return
    state.chatSending = true
    state.chatActiveTaskId = ''
    state.chatOptimisticUser = text || '[图片]'
    state.chatStreamStep = '正在提交…'
    state.chatStreamText = ''
    const savedInput = state.chatInput
    const savedImages = state.chatImages
    const img = savedImages[0]?.dataUrl
    state.chatInput = ''
    state.chatImages = []
    render()
    const box = document.getElementById('g-chat-msgs')
    if (box) box.scrollTop = box.scrollHeight
    const activeConv = state.chatConversations.find((c) => c.id === state.chatActiveId)
    const repoKey = activeConv?.repoKey || state.chatRepoKey || undefined
    try {
      await rpc(
        'grape.chat.send',
        {
          conversationId: state.chatActiveId,
          text,
          imageData: img,
          repoKey
        },
        { timeoutMs: LONG_RPC_MS }
      )
      await selectChatConversation(state.chatActiveId, state.chatActiveLabel)
    } catch (err) {
      if (!state.chatInput) state.chatInput = savedInput
      if (state.chatImages.length === 0 && savedImages.length) state.chatImages = savedImages
      setNotice('err', err instanceof Error ? err.message : String(err))
      if (state.chatActiveId) {
        await selectChatConversation(state.chatActiveId, state.chatActiveLabel).catch(() => {})
      }
    } finally {
      state.chatSending = false
      state.chatActiveTaskId = ''
      state.chatOptimisticUser = ''
      state.chatStreamStep = ''
      state.chatStreamText = ''
      render()
    }
    return
  }
  if (act === 'chat-recall') {
    try {
      await rpc('grape.chat.recall', { messageId: el.dataset.id || '' })
      if (state.chatActiveId) await selectChatConversation(state.chatActiveId, state.chatActiveLabel)
    } catch (err) {
      setNotice('err', err instanceof Error ? err.message : String(err))
    }
    return
  }
  if (act === 'chat-delete') {
    try {
      const id = el.dataset.id || ''
      await rpc('grape.chat.delete', { conversationId: id })
      if (state.chatActiveId === id) {
        state.chatActiveId = ''
        state.chatMessages = []
      }
      await loadChatConversations()
    } catch (err) {
      setNotice('err', err instanceof Error ? err.message : String(err))
    }
    return
  }

  // Machine
  if (act === 'worker-check') {
    await checkWorker()
    return
  }
  if (act === 'worker-install-cli') {
    state.workerBusy = 'cli'
    render()
    try {
      const res = await rpc('grape.worker.installCli', undefined, { timeoutMs: LONG_RPC_MS })
      setNotice(res.ok ? 'ok' : 'err', res.ok ? `grape CLI 已就绪 (${res.version || res.path})` : res.error || '安装失败')
      await checkWorker()
    } finally {
      state.workerBusy = ''
      render()
    }
    return
  }
  if (act === 'worker-onboard') {
    state.workerBusy = 'onboard'
    render()
    try {
      const res = await rpc('grape.worker.onboard', undefined, { timeoutMs: LONG_RPC_MS })
      setNotice(res.ok ? 'ok' : 'err', res.ok ? res.message || '接入成功' : res.error || '接入失败')
      await checkWorker()
    } finally {
      state.workerBusy = ''
      render()
    }
    return
  }
  if (act === 'worker-start' || act === 'worker-restart') {
    const action = act === 'worker-restart' ? 'restart' : 'start'
    state.workerBusy = action
    render()
    try {
      const res = await rpc('grape.worker.control', { action })
      setNotice(res.ok ? 'ok' : 'err', res.ok ? 'Worker 操作完成' : res.error || '操作失败')
      await checkWorker()
    } finally {
      state.workerBusy = ''
      render()
    }
    return
  }
  if (act === 'worker-revoke') {
    state.workerBusy = 'revoke'
    render()
    try {
      const res = await rpc('grape.worker.revoke', { cid: Number(el.dataset.cid) })
      setNotice(res.ok ? 'ok' : 'err', res.ok ? '已吊销凭据并停止本机 Worker' : res.error || '注销失败')
      await checkWorker()
    } finally {
      state.workerBusy = ''
      render()
    }
    return
  }
  if (act === 'worker-copy-diag' && state.workerCheck) {
    const wc = state.workerCheck
    const text = [
      `state=${wc.classification.state}`,
      `deviceName=${wc.deviceName || '-'}`,
      `serverUrl=${wc.serverUrl || '-'}`,
      `probe=${wc.probe.command} ok=${wc.probe.ok}`,
      ...wc.classification.basis
    ].join('\n')
    await copyText(text, '已复制本机 Worker 诊断信息')
    return
  }

  // Feedback
  if (act === 'feedback-open') {
    state.feedbackOpen = true
    state.feedbackError = ''
    state.feedbackSuccessId = ''
    render()
    const [envRes, mineRes] = await Promise.allSettled([
      rpc('grape.feedback.env'),
      rpc('grape.feedback.mine', { page: 0, size: 10 })
    ])
    if (envRes.status === 'fulfilled') state.feedbackEnv = envRes.value
    if (mineRes.status === 'fulfilled') state.feedbackMine = mineRes.value.items
    render()
    return
  }
  if (act === 'feedback-close') {
    state.feedbackOpen = false
    render()
    return
  }
  if (act === 'feedback-tab') {
    state.feedbackTab = el.dataset.tab === 'mine' ? 'mine' : 'submit'
    render()
    return
  }
  if (act === 'feedback-submit') {
    state.feedbackSubmitting = true
    state.feedbackError = ''
    state.feedbackSuccessId = ''
    render()
    try {
      const res = await rpc('grape.feedback.submit', {
        type: state.feedbackType,
        title: state.feedbackTitle,
        description: state.feedbackDesc,
        steps: state.feedbackSteps || undefined,
        expected: state.feedbackExpected || undefined
      })
      state.feedbackSuccessId = res.id
      state.feedbackTitle = ''
      state.feedbackDesc = ''
      state.feedbackSteps = ''
      state.feedbackExpected = ''
      const mine = await rpc('grape.feedback.mine', { page: 0, size: 10 }).catch(() => null)
      if (mine) state.feedbackMine = mine.items
    } catch (err) {
      state.feedbackError = err instanceof Error ? err.message : String(err)
    } finally {
      state.feedbackSubmitting = false
      render()
    }
  }
}

document.addEventListener('click', (e) => {
  const target = e.target as HTMLElement | null
  if (!target) return
  if (target.dataset.modalClose === 'feedback') {
    state.feedbackOpen = false
    render()
    return
  }
  if (target.dataset.modalClose === 'copy') {
    state.copyModal = null
    render()
    return
  }
  const link = target.closest('[data-open-url]') as HTMLElement | null
  if (link?.dataset.openUrl) {
    e.preventDefault()
    void orca.shell?.openExternal(link.dataset.openUrl)
    return
  }
  const actEl = target.closest('[data-act]') as HTMLElement | null
  if (actEl) {
    // Prevent row-click bubbling when pressing nested Pin/+Batch buttons inside issue rows.
    if (actEl !== target && target.closest('[data-act]') !== actEl) return
    if (actEl.dataset.act === 'dispatches-toggle') e.preventDefault()
    e.stopPropagation()
    void handleAction(actEl)
  }
})

document.addEventListener('input', (e) => {
  const el = e.target as HTMLInputElement | HTMLTextAreaElement | null
  const bind = el?.dataset.bind
  if (!el || !bind) return
  if (bind === 'baseUrlDraft') state.baseUrlDraft = el.value
  else if (bind === 'tokenDraft') state.tokenDraft = el.value
  else if (bind === 'pinInput') state.pinInput = el.value
  else if (bind === 'repoFilter') {
    state.repoFilter = el.value
    render()
  } else if (bind === 'issueQ') state.issueQ = el.value
  else if (bind === 'createTitle') state.createTitle = el.value
  else if (bind === 'createDesc') state.createDesc = el.value
  else if (bind === 'chatInput') {
    const hadContent = Boolean(state.chatInput.trim() || state.chatImages.length)
    state.chatInput = el.value
    autoSizeChatInput()
    const hasContent = Boolean(state.chatInput.trim() || state.chatImages.length)
    if (hadContent !== hasContent) {
      const btn = document.querySelector('[data-act="chat-send"]') as HTMLButtonElement | null
      if (btn && !state.chatSending) btn.disabled = !hasContent
    }
  }
  else if (bind === 'feedbackTitle') state.feedbackTitle = el.value
  else if (bind === 'feedbackDesc') state.feedbackDesc = el.value
  else if (bind === 'feedbackSteps') state.feedbackSteps = el.value
  else if (bind === 'feedbackExpected') state.feedbackExpected = el.value
  else if (bind === 'copyTitle' && state.copyModal) state.copyModal.title = el.value
  else if (bind === 'copyDesc' && state.copyModal) state.copyModal.description = el.value
})

document.addEventListener('change', (e) => {
  const el = e.target as HTMLInputElement | HTMLSelectElement | null
  if (!el) return
  if (el.dataset.act === 'chat-pick-img') {
    const file = (el as HTMLInputElement).files?.[0]
    if (!file) return
    if (file.size > 2 * 1024 * 1024) {
      setNotice('warn', '单张图片不能超过 2MB')
      return
    }
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string' && state.chatImages.length < 3) {
        state.chatImages = [...state.chatImages, { name: file.name, dataUrl: reader.result }]
        render()
      }
    }
    reader.readAsDataURL(file)
    return
  }
  if (el.dataset.act === 'handoff-select') {
    const key = el.dataset.key || ''
    if (state.handoffTargetByIssue[key]) {
      state.handoffTargetByIssue[key].selected = el.value
    }
    return
  }
  const bind = el.dataset.bind
  if (!bind) return
  if (bind === 'batchProjectId') state.batchProjectId = el.value
  else if (bind === 'batchAgent') state.batchAgent = el.value
  else if (bind === 'defaultAgentSelect') {
    if (el.value === '__custom__') {
      state.defaultAgentCustomMode = true
      render()
      return
    }
    state.defaultAgentCustomMode = false
    state.defaultAgentDraft = el.value
    state.batchAgent = el.value
    void rpc('grape.settings.set', { defaultAgent: el.value })
      .then(() => {
        render()
        setNotice('ok', `已将默认 Agent 设为 ${el.value}`)
      })
      .catch((err) => setNotice('err', err instanceof Error ? err.message : String(err)))
  } else if (bind === 'fallbackAgentDraft') {
    state.fallbackAgentDraft = el.value
    void rpc('grape.settings.set', { fallbackAgent: el.value })
      .then(() => setNotice('ok', `已将 Orca 兜底 Agent 设为 ${el.value}`))
      .catch((err) => setNotice('err', err instanceof Error ? err.message : String(err)))
  } else if (bind === 'createSceneId') state.createSceneId = el.value
  else if (bind === 'chatRepoKey') {
    state.chatRepoKey = el.value
    void loadChatConversations()
  } else if (bind === 'chatEngineSelect') {
    const rid = Number(el.value || 0)
    const uid = (el as HTMLSelectElement).selectedOptions?.[0]?.dataset?.uid || undefined
    if (rid) {
      void rpc('grape.chat.setEngine', { runtimeId: rid, engineUid: uid })
        .then((cfg) => {
          state.chatConfig = cfg
          setNotice('ok', `已切换 Chat 引擎为 ${cfg.selected?.displayName || rid}`)
        })
        .catch((err) => setNotice('err', err instanceof Error ? err.message : String(err)))
    }
  } else if (bind === 'feedbackType') {
    state.feedbackType = el.value as PanelState['feedbackType']
  } else if (bind === 'copySceneId' && state.copyModal) {
    state.copyModal.sceneId = el.value
  }
})

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (state.feedbackOpen) {
      state.feedbackOpen = false
      render()
      return
    }
    if (state.copyModal) {
      state.copyModal = null
      render()
      return
    }
  }
  const el = e.target as HTMLElement | null
  if (!el) return
  if (e.key === 'Enter' && el.dataset.enterAct === 'issue-search') {
    e.preventDefault()
    void loadRepoIssues(1)
  } else if (e.key === 'Enter' && el.dataset.enterAct === 'pin-add-input') {
    e.preventDefault()
    const btn = document.querySelector('[data-act="pin-add-input"]') as HTMLElement | null
    if (btn) void handleAction(btn)
  } else if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && el.dataset.submitAct === 'chat-send') {
    e.preventDefault()
    const btn = document.querySelector('[data-act="chat-send"]') as HTMLElement | null
    if (btn) void handleAction(btn)
  }
})

document.addEventListener('paste', (e) => {
  if (state.tab !== 'chat' || !state.chatActiveId) return
  const items = e.clipboardData?.items
  if (!items) return
  for (const item of Array.from(items)) {
    if (!item.type.startsWith('image/')) continue
    const file = item.getAsFile()
    if (!file) continue
    if (file.size > 2 * 1024 * 1024) {
      setNotice('warn', '粘贴图片不能超过 2MB')
      return
    }
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string' && state.chatImages.length < 3) {
        state.chatImages = [...state.chatImages, { name: file.name || 'pasted.png', dataUrl: reader.result }]
        render()
      }
    }
    reader.readAsDataURL(file)
    break
  }
})

orca.plugin.on('grape.connection.changed', (conn) => {
  state.connection = conn
  render()
})
orca.plugin.on('grape.pins.changed', ({ pins }) => {
  state.pins = pins
  render()
})
orca.plugin.on('grape.dispatches.changed', ({ records }) => {
  state.dispatches = records
  render()
})
orca.plugin.on('grape.worker.progress', (progress) => {
  state.workerProgress = progress
  if (state.tab === 'machine') render()
})
orca.plugin.on('grape.chat.stream', (evt) => {
  if (!state.chatSending || evt.conversationId !== state.chatActiveId) return
  state.chatActiveTaskId = evt.taskId
  if (evt.phase === 'step' || evt.phase === 'submitted') {
    state.chatStreamStep = evt.stepText || '正在思考…'
  }
  if (evt.phase === 'text' && evt.text !== undefined) {
    state.chatStreamText = evt.text
  }
  if (state.tab === 'chat') {
    render()
    const box = document.getElementById('g-chat-msgs')
    if (box) box.scrollTop = box.scrollHeight
  }
})
orca.on('workspace.changed', () => {
  void loadTargetsAndDispatches()
})

async function boot(): Promise<void> {
  render()
  await refreshConnection()
  const [gateRes] = await Promise.allSettled([
    rpc('grape.versionGate.get', {}),
    loadTargetsAndDispatches(),
    state.connection?.configured ? refreshPins(false) : Promise.resolve()
  ])
  if (gateRes.status === 'fulfilled') state.gate = gateRes.value
  render()

  setInterval(() => {
    if (state.tab === 'live' && state.connection?.configured && !document.hidden) {
      void refreshPins(true)
    } else if (state.tab === 'machine' && !document.hidden) {
      void checkWorker()
    }
  }, Math.min(PIN_POLL_MS, WORKER_POLL_MS))
}

void boot()
