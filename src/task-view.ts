import { fromRepoKey, normalizePlatform, repoKeyFor } from './focus'
import { normalizeIssueNumber } from './issue-number'
import { projectSceneNodes } from './pipeline-model'
import type { HandoffTarget, RepoIssueItem, SceneOption, TaskView } from './protocol'

const rec = (v: unknown): Record<string, unknown> | null =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
const str = (v: unknown): string =>
  typeof v === 'string' ? v : typeof v === 'number' && Number.isFinite(v) ? String(v) : ''

function positiveInt(v: unknown): number {
  const n =
    typeof v === 'number'
      ? v
      : typeof v === 'string' && /^\d{1,20}$/.test(v.trim())
        ? Number(v.trim())
        : Number.NaN
  return Number.isSafeInteger(n) && n > 0 ? n : 0
}

const REPO_SEGMENT_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/
const SCENE_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/

function validRepoSegment(v: string): boolean {
  return REPO_SEGMENT_RE.test(v) && !v.includes('..')
}

export interface CreateIssueValue {
  owner: string
  repo: string
  title: string
  description?: string
  assignee?: string
  platform?: string
  scene_id?: string
}

export type CreateIssueValidation =
  | { ok: true; value: CreateIssueValue }
  | { ok: false; code: string; message: string }

export function validateCreateIssueInput(raw: unknown): CreateIssueValidation {
  const input = rec(raw) ?? {}
  const owner = typeof input.owner === 'string' ? input.owner.trim() : ''
  if (!validRepoSegment(owner)) {
    return { ok: false, code: 'invalid_owner', message: '仓库 owner 格式不合法（字母数字开头，允许 . _ -）' }
  }
  const repo = typeof input.repo === 'string' ? input.repo.trim() : ''
  if (!validRepoSegment(repo)) {
    return { ok: false, code: 'invalid_repo', message: '仓库名格式不合法（字母数字开头，允许 . _ -，≤100 字）' }
  }
  const title = typeof input.title === 'string' ? input.title.trim() : ''
  if (!title) return { ok: false, code: 'invalid_title', message: '标题不能为空' }
  if ([...title].length > 200) {
    return { ok: false, code: 'invalid_title', message: '标题不能超过 200 字' }
  }
  const assignee = typeof input.assignee === 'string' ? input.assignee.trim() : ''
  if (assignee && !validRepoSegment(assignee)) {
    return { ok: false, code: 'invalid_assignee', message: '指派账号格式不合法（字母数字开头，允许 . _ -）' }
  }
  const description = typeof input.description === 'string' ? input.description.trim() : ''
  if (description && [...description].length > 10_000) {
    return { ok: false, code: 'invalid_description', message: '描述不能超过 10000 字' }
  }
  const platform = normalizePlatform(input.platform)
  const sceneId = typeof input.sceneId === 'string'
    ? input.sceneId.trim()
    : typeof input.scene_id === 'string'
      ? input.scene_id.trim()
      : ''
  if (sceneId && !SCENE_ID_RE.test(sceneId)) {
    return { ok: false, code: 'invalid_scene_id', message: '目标流水线 id 不合法' }
  }
  const value: CreateIssueValue = { owner, repo, title }
  if (description) value.description = description
  if (assignee) value.assignee = assignee
  if (platform) value.platform = platform
  if (sceneId) value.scene_id = sceneId
  return { ok: true, value }
}

export function buildCreateIssuePayload(value: CreateIssueValue): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    repo_key: repoKeyFor(value.platform, `${value.owner}/${value.repo}`),
    title: value.title
  }
  if (value.description) payload.description = value.description
  if (value.assignee) payload.assignee = value.assignee
  if (value.scene_id) payload.scene_id = value.scene_id
  return payload
}

export function extractCreatedIssueNumber(data: unknown): string {
  const row = rec(data)
  if (!row) return ''
  for (const key of ['issue_number', 'number', 'issue_id'] as const) {
    const n = normalizeIssueNumber(row[key])
    if (n) return n
  }
  return ''
}

export function parseIssueActionId(raw: unknown):
  | { ok: true; id: number }
  | { ok: false; code: string; message: string } {
  const row = rec(raw)
  const id = positiveInt(row ? (row.id ?? row.issue_id) : undefined)
  if (!id) {
    return { ok: false, code: 'invalid_id', message: '需要内部 issue id（正整数），不能使用 issue 编号' }
  }
  return { ok: true, id }
}

export function validateHandoffInput(raw: unknown):
  | { ok: true; value: { id: number; target_scene_id: string } }
  | { ok: false; code: string; message: string } {
  const row = rec(raw) ?? {}
  const id = parseIssueActionId(row)
  if (!id.ok) return id
  const rawTarget = row.targetSceneId ?? row.target_scene_id
  const target = typeof rawTarget === 'string' ? rawTarget.trim() : ''
  if (!SCENE_ID_RE.test(target)) {
    return { ok: false, code: 'invalid_target_scene', message: '目标流水线 id 不合法' }
  }
  return { ok: true, value: { id: id.id, target_scene_id: target } }
}

const KNOWN_SKIP = new Set(['duplicate_handoff', 'target_scene_missing_node'])

export function classifyHandoffResult(data: unknown):
  | { ok: true; seq: number }
  | { ok: false; skipped: string; message: string; code: string } {
  const row = rec(data) ?? {}
  const seq = positiveInt(row.seq)
  if (seq > 0) return { ok: true, seq }
  const rawSkip = str(row.skipped).trim()
  const rawCode = str(row.code || row.error_code).trim()
  const skipped = KNOWN_SKIP.has(rawSkip) ? rawSkip : KNOWN_SKIP.has(rawCode) ? rawCode : ''
  const message =
    str(row.message || row.error || row.msg).trim() || (skipped ? '' : '移交失败')
  return { ok: false, skipped, message, code: rawCode }
}

export function findMineIssue(
  raw: unknown,
  input: { repoKey?: string; number: string }
): Record<string, unknown> | null {
  const rows = Array.isArray(raw) ? raw : arr(rec(raw)?.issues)
  const want = normalizeIssueNumber(input.number) || str(input.number).trim()
  if (!want) return null
  for (const r of rows) {
    const row = rec(r)
    if (!row) continue
    const num = normalizeIssueNumber(row.issue_number) || normalizeIssueNumber(row.number)
    if (num !== want) continue
    const key = str(row.repo_key)
    if (input.repoKey && key && key !== input.repoKey) continue
    return row
  }
  return null
}

function eventDescription(firstEvent: unknown): string {
  const payload = rec(rec(firstEvent)?.payload)
  return str(rec(payload?.object_attributes)?.description).trim()
}

export function projectTaskView(input: {
  row?: unknown
  detail?: unknown
  firstEvent?: unknown
  repoKey?: string
}): TaskView {
  const row = rec(input.row) ?? {}
  const detail = rec(input.detail) ?? {}
  const rowDesc = str(row.task_description).trim()
  return {
    id: positiveInt(row.id) || positiveInt(detail.issue_id),
    issueNumber:
      normalizeIssueNumber(row.issue_number) ||
      normalizeIssueNumber(row.number) ||
      normalizeIssueNumber(detail.issue_number) ||
      normalizeIssueNumber(detail.number),
    repoKey: str(row.repo_key) || str(input.repoKey),
    status: str(row.status) || str(detail.task_status),
    sceneId: str(row.scene_id) || str(detail.scene_id),
    taskDescription: rowDesc || eventDescription(input.firstEvent),
    conversationId: str(row.conversation_id),
    title: str(row.title) || str(detail.title),
    stage: str(row.stage) || str(detail.stage),
    isRunning: row.is_running === true
  }
}

export function projectScenesView(raw: unknown, opts: { degraded?: boolean } = {}): SceneOption[] {
  const envelope = rec(raw)
  const list = Array.isArray(raw) ? raw : arr(envelope?.scenes)
  const single =
    list.length === 0 && envelope && (envelope.id || envelope.scene_id) ? [envelope] : list
  const out: SceneOption[] = []
  for (const item of single) {
    const s = rec(item)
    if (!s) continue
    const id = str(s.id) || str(s.scene_id)
    if (!id) continue
    const scene: SceneOption = {
      id,
      displayName: str(s.display_name) || str(s.name) || id,
      workBranch: str(s.work_branch)
    }
    if (opts.degraded === true || s.degraded === true) scene.degraded = true
    out.push(scene)
  }
  return out
}

export function projectHandoffTargets(raw: unknown): HandoffTarget[] {
  const envelope = rec(raw)
  let list: unknown[] = []
  if (Array.isArray(raw)) {
    list = raw
  } else {
    for (const key of ['targets', 'scenes', 'data', 'items'] as const) {
      const v = envelope?.[key]
      if (Array.isArray(v)) {
        list = v
        break
      }
    }
    if (list.length === 0) {
      const dataEnv = rec(envelope?.data)
      for (const key of ['targets', 'scenes', 'items'] as const) {
        const v = dataEnv?.[key]
        if (Array.isArray(v)) {
          list = v
          break
        }
      }
    }
  }

  const currentId = str(envelope?.current_scene_id) || str(rec(envelope?.data)?.current_scene_id)
  const out: HandoffTarget[] = []
  for (const item of list) {
    const s = rec(item)
    if (!s) continue
    const id = str(s.id) || str(s.scene_id)
    if (!id) continue
    out.push({
      id,
      displayName: str(s.display_name) || str(s.name) || str(s.scene_name) || id,
      workBranch: str(s.work_branch),
      isCurrent: s.is_current === true || (currentId !== '' && id === currentId)
    })
  }
  return out
}

export function projectSceneListNodes(raw: unknown) {
  return projectSceneNodes(raw)
}

export function buildDispatchPrompt(
  issue: Pick<RepoIssueItem, 'repoKey' | 'number' | 'title' | 'status' | 'stage' | 'sceneName' | 'description'>,
  extraInstructions = ''
): string {
  const repo = fromRepoKey(issue.repoKey)
  const lines = [
    `Grape issue ${repo}#${issue.number}: ${issue.title}`,
    '',
    `Status: ${issue.status || 'active'}${issue.stage ? ` (stage: ${issue.stage})` : ''}`,
    issue.sceneName ? `Scene: ${issue.sceneName}` : '',
    '',
    issue.description.trim() ||
      '(This issue has no description on Grape; ask or inspect Grape events/MCP before assuming.)',
    '',
    'Read the requirement above, plan before editing, and verify your changes with tests. Final review/approval stays with a human on Grape.'
  ]
  const extra = extraInstructions.trim()
  if (extra) lines.push('', extra)
  return lines.filter((line, index) => line !== '' || index < 3).join('\n')
}
