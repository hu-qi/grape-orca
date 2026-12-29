import type {
  AgentProbeResult,
  ChatConfigSnapshot,
  ChatConversationItem,
  ChatMessageItem,
  ConnectionStatus,
  DispatchRecord,
  FeedbackEnv,
  FeedbackMineItem,
  HandoffTarget,
  IssueEventItem,
  OrcaTargets,
  PinCardState,
  PipelineView,
  PluginSettingsSnapshot,
  RepoDashboard,
  RepoIssueItem,
  RepoSummary,
  ReposListResult,
  SceneOption,
  TakeoverSessionItem,
  TakeoverStartResult,
  TaskView,
  VersionGateSnapshot,
  WorkerCheckSnapshot,
  WorkerOnboardProgress
} from './protocol'

export type PanelTab = 'live' | 'browse' | 'chat' | 'machine'

export interface PanelNotice {
  tone: 'ok' | 'warn' | 'err' | 'info'
  text: string
}

export interface BrowseDetailState {
  issue: RepoIssueItem
  pipeline: PipelineView | null
  pipelineUrl: string
  sceneUnknown: boolean
  task: TaskView | null
  events: IssueEventItem[]
  eventsTotal: number
  eventsHasMore: boolean
  eventsLoading: boolean
  eventsFetchedAt: number | null
  links: { grape: string; issue: string; repo: string } | null
  takeovers: TakeoverSessionItem[]
}

export interface PanelState {
  tab: PanelTab
  notice: PanelNotice | null
  connection: ConnectionStatus | null
  settings: PluginSettingsSnapshot | null
  gate: VersionGateSnapshot | null
  gateDismissed: boolean
  settingsOpen: boolean
  baseUrlDraft: string
  tokenDraft: string
  defaultAgentDraft: string
  defaultAgentCustomMode: boolean
  fallbackAgentDraft: string
  agentProbe: AgentProbeResult | null

  // Live Focus & Pins
  pins: PinCardState[]
  pinsLoading: boolean
  pinInput: string
  activeTakeovers: Record<string, TakeoverSessionItem[]>
  localTakeover: TakeoverStartResult | null
  handoffTargetByIssue: Record<string, { loading: boolean; targets: HandoffTarget[]; selected: string }>
  copyModal: {
    open: boolean
    owner: string
    repo: string
    platform: string
    title: string
    description: string
    sceneId: string
    scenes: SceneOption[]
    submitting: boolean
    error: string
  } | null

  // Orca Dispatch & Batch
  targets: OrcaTargets | null
  batchQueue: RepoIssueItem[]
  batchProjectId: string
  batchAgent: string
  dispatches: DispatchRecord[]
  dispatchesOpen: boolean

  // Browse
  reposResult: ReposListResult | null
  reposLoading: boolean
  repoFilter: string
  collapsedPlatforms: Record<string, boolean>
  selectedRepo: RepoSummary | null
  dashboard: RepoDashboard | null
  dashboardOpen: boolean
  repoIssues: RepoIssueItem[]
  repoIssuesLoading: boolean
  issueQ: string
  issueStatusFilter: string
  issuePage: number
  issueHasMore: boolean
  createFormOpen: boolean
  createFormMode: 'create' | 'takeover'
  createTitle: string
  createDesc: string
  createSceneId: string
  createScenes: SceneOption[]
  createSubmitting: boolean
  createError: string
  browseDetail: BrowseDetailState | null

  // Chat
  chatConfig: ChatConfigSnapshot | null
  chatListOpen: boolean
  chatRepoKey: string
  chatConversations: ChatConversationItem[]
  chatLoading: boolean
  chatActiveId: string
  chatActiveLabel: string
  chatMessages: ChatMessageItem[]
  chatSending: boolean
  chatActiveTaskId: string
  chatOptimisticUser: string
  chatStreamStep: string
  chatStreamText: string
  chatInput: string
  chatImages: Array<{ name: string; dataUrl: string }>

  // Machine / Worker
  workerCheck: WorkerCheckSnapshot | null
  workerLoading: boolean
  workerProgress: WorkerOnboardProgress | null
  workerBusy: string

  // Feedback Modal
  feedbackOpen: boolean
  feedbackTab: 'submit' | 'mine'
  feedbackType: 'bug' | 'feature' | 'ux' | 'other'
  feedbackTitle: string
  feedbackDesc: string
  feedbackSteps: string
  feedbackExpected: string
  feedbackEnv: FeedbackEnv | null
  feedbackMine: FeedbackMineItem[]
  feedbackSubmitting: boolean
  feedbackSuccessId: string
  feedbackError: string
}

export function createInitialPanelState(): PanelState {
  return {
    tab: 'live',
    notice: null,
    connection: null,
    settings: null,
    gate: null,
    gateDismissed: false,
    settingsOpen: false,
    baseUrlDraft: '',
    tokenDraft: '',
    defaultAgentDraft: 'atomcode -y',
    defaultAgentCustomMode: false,
    fallbackAgentDraft: 'claude',
    agentProbe: null,

    pins: [],
    pinsLoading: false,
    pinInput: '',
    activeTakeovers: {},
    localTakeover: null,
    handoffTargetByIssue: {},
    copyModal: null,

    targets: null,
    batchQueue: [],
    batchProjectId: '',
    batchAgent: 'atomcode -y',
    dispatches: [],
    dispatchesOpen: false,

    reposResult: null,
    reposLoading: false,
    repoFilter: '',
    collapsedPlatforms: {},
    selectedRepo: null,
    dashboard: null,
    dashboardOpen: false,
    repoIssues: [],
    repoIssuesLoading: false,
    issueQ: '',
    issueStatusFilter: '',
    issuePage: 1,
    issueHasMore: false,
    createFormOpen: false,
    createFormMode: 'create',
    createTitle: '',
    createDesc: '',
    createSceneId: '',
    createScenes: [],
    createSubmitting: false,
    createError: '',
    browseDetail: null,

    chatConfig: null,
    chatListOpen: true,
    chatRepoKey: '',
    chatConversations: [],
    chatLoading: false,
    chatActiveId: '',
    chatActiveLabel: '',
    chatMessages: [],
    chatSending: false,
    chatActiveTaskId: '',
    chatOptimisticUser: '',
    chatStreamStep: '',
    chatStreamText: '',
    chatInput: '',
    chatImages: [],

    workerCheck: null,
    workerLoading: false,
    workerProgress: null,
    workerBusy: '',

    feedbackOpen: false,
    feedbackTab: 'submit',
    feedbackType: 'bug',
    feedbackTitle: '',
    feedbackDesc: '',
    feedbackSteps: '',
    feedbackExpected: '',
    feedbackEnv: null,
    feedbackMine: [],
    feedbackSubmitting: false,
    feedbackSuccessId: '',
    feedbackError: ''
  }
}
