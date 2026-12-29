// Panel <-> Worker typed RPC contract (`orca` module augmentation).
// Every call between src/panel.ts and src/worker.ts is declared here once.
export {}

export type GrapeStatusNum = 0 | 1 | 2 | 3 | 4 | 5 | 6

export interface ConnectionStatus {
  configured: boolean
  baseUrl: string
  hasToken: boolean
  reachable: boolean
  checkedAt: number | null
  error: string | null
  pluginVersion: string
  orcaVersion: string
}

export interface AgentProbeItem {
  id: string
  label: string
  installed: boolean
  binPath?: string
}

export interface AgentProbeResult {
  agents: AgentProbeItem[]
  atomcodeAvailable: boolean
  probedAt: number
}

export interface PluginSettingsSnapshot {
  baseUrl: string
  defaultAgent: string
  fallbackAgent: string
  deviceName: string
  statusFilter: string
  repoKeyFilter: string
  extraInstructions: string
  autoWriteBack: boolean
  writeBackStatus: string
  autoWatchOnCreate: boolean
  maxBatch: number
  vcsHost: string
  injectAgentEnv: boolean
  takeoverRoot: string
}

export interface VersionGateSnapshot {
  level: 'ok' | 'recommend' | 'required'
  installed: string
  recommendMin: string
  requiredMin: string
  stale: boolean
  upgradeHint: string
}

export interface GrapeFocusNode {
  tag: string
  status: GrapeStatusNum
  dur?: number
  seq?: number
  ev?: string
  actor?: string
  retries?: number
  outsideScene?: boolean
}

export interface PipelineView {
  nodes: GrapeFocusNode[]
  done: number
  total: number
  sceneUnknown: boolean
  overallCode: GrapeStatusNum
  overallLabel: string
  overallDetail: string
  executing: boolean
  reviewTag?: string
  stage?: string
  scene?: string
}

export interface PinRef {
  key: string
  platform: string
  owner: string
  repo: string
  number: string
  title?: string
  pinnedAt: number
}

export interface PinCardState extends PinRef {
  loading: boolean
  error: string | null
  stale: boolean
  updatedAt: number | null
  url: string
  view: PipelineView | null
  raw?: unknown
}

export interface RepoSummary {
  fullName: string
  repoKey: string
  platform: string
  owner: string
  repo: string
  role: string
  status: string
  branch: string
  webhookOk: boolean
  hasBotToken: boolean
}

export interface RepoDiagnostics {
  generatedAt: string
  endpoint: string
  cli: string
  rawCount: number
  total: number | null
  totalText: string
  roles: Record<string, number>
  rolesText: string
  orgId: string
  orgIdKnown: boolean
  orgIdText: string
  reasons: string[]
  viewerText: string
  viewerOrgsText: string
  viewerReposText: string
  rendered: string
}

export interface ReposListResult {
  repos: RepoSummary[]
  diagnostics: RepoDiagnostics
  baseUrl: string
  fetchedAt: number
  fromCache: boolean
}

export interface DashboardSceneNode {
  tag: string
  next: string
  handoff: string
  enabled: boolean
}

export interface DashboardScene {
  id: string
  name: string
  description: string
  workBranch: string
  createdBy: string
  nodes: DashboardSceneNode[]
}

export interface DashboardAgent {
  agentType: string
  backend: string
  status: string
  skillDisplayName: string
  enabledInScene: boolean
}

export interface RepoDashboard {
  repo: string
  role: string
  devScene: string
  workBranch: string
  linkedRepos: string[]
  metrics: {
    totalIssues: number
    totalEvents: number
    eventsWeek: number
    activeAgents: number
    pendingEvents: number
    failedEvents: number
    autoResolution: number
    avgResponse: number
  }
  scenes: DashboardScene[]
  agents: DashboardAgent[]
}

export interface RepoIssueItem {
  id: number
  number: string
  repoKey: string
  platform: string
  owner: string
  repo: string
  title: string
  status: string
  stage: string
  sceneName: string
  assignee: string
  eventsCount: number
  running: boolean
  isPr: boolean
  description: string
  createdAt: string
  latestEvent: { seq: number; status: string; createdAt: string; title?: string } | null
}

export interface RepoIssuesResult {
  issues: RepoIssueItem[]
  total: number | null
  hasMore: boolean | null
  page: number
  q: string
  baseUrl: string
}

export interface EventPageMeta {
  limit: number
  offset: number
  total: number
  hasMore: boolean
}

export interface IssueEventItem {
  seq: number
  eventType: string
  agent: string
  status: string
  title: string
  actor: string
  createdAt: string
  duration?: number
}

export interface IssueEventsResult {
  events: IssueEventItem[]
  page: EventPageMeta | null
  fetchedAt: number
}

export interface IssuePipelineResult {
  view: PipelineView
  sceneId: string
  sceneName: string
  sceneUnknown: boolean
  url: string
}

export interface TaskView {
  id: number
  issueNumber: string
  repoKey: string
  status: string
  sceneId: string
  taskDescription: string
  conversationId: string
  title: string
  stage: string
  isRunning: boolean
}

export interface SceneOption {
  id: string
  displayName: string
  workBranch: string
  degraded?: boolean
}

export interface HandoffTarget {
  id: string
  displayName: string
  workBranch: string
  isCurrent: boolean
}

export interface TakeoverSessionItem {
  id: string
  repoKey: string
  issueId: string
  agentType: string
  status: string
  username: string
  host: string
  clientSession: string
  workspaceCwd: string
  createdAt: string
  updatedAt: string
}

export interface TakeoverStartResult {
  ok: boolean
  takeoverId: string
  taskId: string
  agentType: string
  issueNumber: string
  repo: string
  workspaceCwd: string
  workspaceId: string
  workspaceName: string
  terminalId: string
  launchedAgent: string
  envFile: string
  prompt: string
  logLines: number
  skillMode: string
  degraded: boolean
  notice: string
  warnings: string[]
  cancelOk: boolean
  cancelError: string
  launchError?: string
}

export interface TakeoverFinishResult {
  ok: boolean
  status: number
  handoffOk: boolean
  handoffSeq: number
  message: string
}

export interface ChatConversationItem {
  id: string
  title: string
  repoKey: string
  issueNumber: string
  updatedAt: string
  convType: string
}

export interface ChatMessageItem {
  id: number
  role: string
  content: string
  createdAt: string
}

export interface ChatEngineOption {
  name: string
  displayName: string
  runtimeId: number
  engineUid: string
  status: string
  healthy: boolean
  disabled: boolean
  scope: string
}

export interface ChatConfigSnapshot {
  bound: boolean
  selected: ChatEngineOption | null
  backends: ChatEngineOption[]
}

export type WorkerStateId =
  | 'online'
  | 'not-installed'
  | 'installed-stopped'
  | 'started-waiting-heartbeat'
  | 'server-online-probe-failed'
  | 'server-online-no-local-process'
  | 'identity-mismatch'
  | 'credential-inactive'
  | 'autostart-throttled'
  | 'autostart-blocked'
  | 'probe-failed'
  | 'read-error'

export interface WorkerOnboardProgress {
  stage: string
  elapsedMs: number
  lines: string[]
}

export interface WorkerCheckSnapshot {
  ok: boolean
  found: boolean
  installed: boolean
  processAlive: boolean
  source: string
  deviceName: string
  serverUrl: string
  configuredDeviceName: string
  configuredServerUrl: string
  serverMismatch: boolean
  deviceNameMismatch: boolean
  configError: string
  workerVersion: string
  tokenPresent: boolean
  installDir: string
  envFile: string
  readError: string
  onboard: WorkerOnboardProgress | null
  grapeAvailable: boolean
  grapeVersion: string
  bin: string
  binSource: string
  probeError: string
  credential: {
    id: number
    name: string
    status: string
    deviceName: string
    lastSeenAt: string | null
    createdAt: string
  } | null
  device: {
    credentialId: number
    deviceName: string
    name: string
    credentialStatus: string
    health: string
    lastSeenAt: string | null
    workerVersion: string
  } | null
  heartbeatIntervalSec: number
  classification: {
    state: WorkerStateId
    basis: string[]
    advice: string
    canAutoStart: boolean
  }
  probe: {
    method: string
    command: string
    timeoutMs: number
    ok: boolean
    status: number | null
    error: string
    stderrLines: string[]
    matched: Array<{ pid: number; command: string }>
  }
  processes: Array<{ pid: number; command: string }>
  lastStart: {
    at: string
    pid: number
    exitCode: number | null
    error: string
    stderrLines: string[]
    deviceName: string
    tokenPresent: boolean
    verifyState: string
    verifyDetail: string
  } | null
}

export interface OrcaProjectTarget {
  id: string
  name: string
  hostId: string | null
  path: string
}

export interface OrcaWorkspaceTarget {
  id: string
  name: string
  kind: 'worktree' | 'folder'
  projectId: string | null
  path: string
  branch: string | null
  hostId: string | null
}

export interface OrcaTargets {
  projects: OrcaProjectTarget[]
  workspaces: OrcaWorkspaceTarget[]
  focused: {
    workspaceId: string
    displayName: string
    branch: string
    projectId: string | null
    projectName: string | null
    kind: 'git' | 'folder' | null
  } | null
}

export interface DispatchRecord {
  issueKey: string
  issueId: number
  repoKey: string
  number: string
  title: string
  workspaceId: string
  workspaceName: string
  terminalId: string
  agent: string
  dispatchedAt: number
  state: 'running' | 'written-back' | 'failed'
  writeBackAt?: number
  writeBackStatus?: string
  writeBackError?: string
}

export interface FeedbackEnv {
  pluginVersion: string
  orcaVersion: string
  os: string
  time: string
  channel: string
}

export interface FeedbackMineItem {
  id: string
  category: string
  title: string
  status: string
  source: string
  issueNumber: string
  issueUrl: string
  createdAt: string
}

declare module 'orca' {
  interface PluginRequests {
    'grape.connection.get': { output: ConnectionStatus }
    'grape.connection.save': { input: { baseUrl: string; token?: string }; output: ConnectionStatus }
    'grape.connection.clear': { output: ConnectionStatus }
    'grape.settings.get': { output: PluginSettingsSnapshot }
    'grape.settings.set': { input: Partial<PluginSettingsSnapshot>; output: PluginSettingsSnapshot }
    'grape.agents.probe': { output: AgentProbeResult }
    'grape.versionGate.get': { input: { force?: boolean }; output: VersionGateSnapshot }

    'grape.pins.list': { output: { pins: PinCardState[] } }
    'grape.pins.add': {
      input: { platform?: string; owner: string; repo: string; number: string; title?: string }
      output: { pins: PinCardState[]; added: boolean; notice?: string }
    }
    'grape.pins.remove': { input: { key: string }; output: { pins: PinCardState[] } }
    'grape.pins.move': { input: { key: string; delta: -1 | 1 }; output: { pins: PinCardState[] } }
    'grape.pins.refresh': { input: { force?: boolean }; output: { pins: PinCardState[] } }
    'grape.pins.refreshOne': { input: { key: string; force?: boolean }; output: { card: PinCardState } }

    'grape.repos.list': { input: { force?: boolean }; output: ReposListResult }
    'grape.repo.dashboard': { input: { owner: string; repo: string; force?: boolean }; output: RepoDashboard }
    'grape.repo.issues': {
      input: {
        owner: string
        repo: string
        platform?: string
        status?: string
        statuses?: string[]
        assignees?: string
        mode?: string
        q?: string
        page?: number
        force?: boolean
      }
      output: RepoIssuesResult
    }
    'grape.repo.scenes': { input: { owner: string; repo: string }; output: { scenes: SceneOption[]; degraded: boolean } }
    'grape.issues.mine': { input: { status?: string; repoKey?: string }; output: { issues: RepoIssueItem[] } }

    'grape.issue.pipeline': { input: { owner: string; repo: string; number: string; force?: boolean }; output: IssuePipelineResult }
    'grape.issue.events': {
      input: { owner: string; repo: string; number: string; limit?: number; offset?: number; force?: boolean }
      output: IssueEventsResult
    }
    'grape.issue.task': { input: { platform?: string; owner: string; repo: string; number: string }; output: TaskView }
    'grape.issue.links': { input: { repoKey: string; number: string }; output: { grape: string; issue: string; repo: string } }
    'grape.issue.create': {
      input: { owner: string; repo: string; platform?: string; title: string; description?: string; assignee?: string; sceneId?: string }
      output: { ok: boolean; number: string; warning?: string; message?: string; pinned?: boolean }
    }
    'grape.issue.start': { input: { id: number }; output: { ok: boolean; alreadyStarted?: boolean } }
    'grape.issue.confirmDone': { input: { id: number; confirmation?: string }; output: { ok: boolean } }
    'grape.issue.handoffTargets': { input: { id: number }; output: { targets: HandoffTarget[] } }
    'grape.issue.handoff': {
      input: { id: number; targetSceneId: string }
      output: { ok: boolean; seq?: number; skipped?: string; message?: string }
    }
    'grape.event.redispatch': {
      input: { seq: number }
      output: { ok: boolean; status: string; taskId?: string; message?: string }
    }

    'grape.takeover.list': { input: { platform?: string; repo: string; issue?: string }; output: { sessions: TakeoverSessionItem[] } }
    'grape.takeover.start': {
      input: {
        platform?: string
        owner: string
        repo: string
        issueNumber: string
        agentType: string
        launchAgent?: string
        projectId?: string
        useFocusedWorkspace?: boolean
      }
      output: TakeoverStartResult
    }
    'grape.takeover.progress': { input: { takeoverId: string; summary: string }; output: { ok: boolean } }
    'grape.takeover.requestFinish': {
      input: { takeoverId: string; summary?: string; evidence?: string; filesWritten?: string[] }
      output: { ok: boolean }
    }
    'grape.takeover.finish': {
      input: {
        takeoverId: string
        workspaceCwd?: string
        outcome?: string
        summary?: string
        evidence?: string
        handoff?: string
        nextAgent?: string
      }
      output: TakeoverFinishResult
    }
    'grape.takeover.abort': {
      input: { takeoverId: string; workspaceCwd?: string; reason?: string; redispatch?: boolean }
      output: { ok: boolean; message?: string }
    }
    'grape.takeover.release': {
      input: { takeoverId: string; workspaceCwd?: string }
      output: { ok: boolean; removed: boolean }
    }
    'grape.takeover.focusSession': {
      input: { workspaceId?: string; terminalId?: string }
      output: { focused: boolean }
    }

    'grape.orca.targets': { output: OrcaTargets }
    'grape.dispatch.list': { output: { records: DispatchRecord[] } }
    'grape.dispatch.one': {
      input: { repoKey: string; number: string; issueId: number; title: string; stage?: string; sceneName?: string; status?: string; description?: string; agent?: string }
      output: { record: DispatchRecord }
    }
    'grape.dispatch.batch': {
      input: { issues: Array<{ repoKey: string; number: string; issueId: number; title: string; stage?: string; sceneName?: string; status?: string; description?: string }>; projectId?: string; agent?: string }
      output: { dispatched: DispatchRecord[]; failed: Array<{ issueKey: string; error: string }> }
    }
    'grape.dispatch.writeBack': { input: { issueKey: string }; output: { issueKey: string; status: string; commentPosted: boolean; error?: string } }

    'grape.chat.conversations': { input: { repoKey?: string }; output: { conversations: ChatConversationItem[] } }
    'grape.chat.config': { output: ChatConfigSnapshot }
    'grape.chat.setEngine': { input: { runtimeId: number; engineUid?: string }; output: ChatConfigSnapshot }
    'grape.chat.create': { input: { repoKey?: string }; output: { conversationId: string } }
    'grape.chat.ensureIssue': { input: { repoKey: string; issueNumber: string }; output: { conversationId: string } }
    'grape.chat.messages': { input: { conversationId: string; before?: number }; output: { messages: ChatMessageItem[]; baseUrl: string } }
    'grape.chat.send': { input: { conversationId: string; text: string; imageData?: string; repoKey?: string }; output: { reply: string } }
    'grape.chat.cancel': { input: { taskId: string }; output: { ok: boolean } }
    'grape.chat.recall': { input: { messageId: string | number }; output: { ok: boolean } }
    'grape.chat.delete': { input: { conversationId: string }; output: { ok: boolean } }

    'grape.worker.check': { output: WorkerCheckSnapshot }
    'grape.worker.installCli': { output: { ok: boolean; version?: string; path?: string; skipped?: boolean; error?: string } }
    'grape.worker.onboard': { output: { ok: boolean; action?: string; deviceName?: string; credentialId?: number; online?: boolean; pending?: boolean; message?: string; error?: string } }
    'grape.worker.ensure': { output: { ok: boolean; started: boolean; reason: string; pid?: number; error?: string } }
    'grape.worker.control': { input: { action: 'start' | 'restart' }; output: { ok: boolean; started?: boolean; restarted?: boolean; alreadyRunning?: boolean; error?: string } }
    'grape.worker.revoke': { input: { cid: number }; output: { ok: boolean; tokenCleared?: boolean; workerStopped?: boolean; error?: string } }

    'grape.feedback.env': { output: FeedbackEnv }
    'grape.feedback.mine': { input: { page?: number; size?: number }; output: { items: FeedbackMineItem[]; total: number; page: number; totalPages: number } }
    'grape.feedback.submit': {
      input: { type: 'bug' | 'feature' | 'ux' | 'other'; title: string; description: string; steps?: string; expected?: string }
      output: { ok: boolean; id: string; status: string; message: string }
    }
  }

  interface PluginPanelEvents {
    'grape.connection.changed': ConnectionStatus
    'grape.pins.changed': { pins: PinCardState[] }
    'grape.dispatches.changed': { records: DispatchRecord[] }
    'grape.worker.progress': WorkerOnboardProgress | null
    'grape.chat.stream': {
      conversationId: string
      taskId: string
      phase: 'submitted' | 'step' | 'text' | 'done' | 'cancelled' | 'error'
      stepText?: string
      text?: string
    }
  }
}
