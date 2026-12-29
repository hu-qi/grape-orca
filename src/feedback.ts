import type { FeedbackEnv, FeedbackMineItem } from './protocol'

export const FEEDBACK_REPO_KEY = 'gitcode:grape-dev/grape-orca'
export const FEEDBACK_KIND = 'orca-plugin'
export const FEEDBACK_TITLE_PREFIX = '[反馈] '
export const FEEDBACK_TITLE_MAX = 195
export const FEEDBACK_DESCRIPTION_MAX = 10_000
export const FEEDBACK_STEPS_MAX = 5_000
export const FEEDBACK_EXPECTED_MAX = 5_000

export const FEEDBACK_TYPES = ['bug', 'feature', 'ux', 'other'] as const
export type FeedbackType = (typeof FEEDBACK_TYPES)[number]

const TYPE_LABELS: Record<FeedbackType, string> = {
  bug: '【Bug】',
  feature: '【功能建议】',
  ux: '【体验问题】',
  other: '【其他】'
}

export interface FeedbackValue {
  type: FeedbackType
  title: string
  description: string
  steps?: string
  expected?: string
}

function len(s: string): number {
  return [...s].length
}

function opt(v: unknown): string {
  return typeof v === 'string' ? v.trim() : ''
}

export function validateFeedbackInput(raw: unknown):
  | { ok: true; value: FeedbackValue }
  | { ok: false; code: string; message: string } {
  const input =
    raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {}
  const rawType = opt(input.type).toLowerCase() || 'bug'
  if (!(FEEDBACK_TYPES as readonly string[]).includes(rawType)) {
    return { ok: false, code: 'invalid_type', message: '反馈类型不合法（bug / feature / ux / other）' }
  }
  const type = rawType as FeedbackType
  const title = opt(input.title)
  if (!title) return { ok: false, code: 'invalid_title', message: '标题不能为空' }
  if (len(title) > FEEDBACK_TITLE_MAX) {
    return { ok: false, code: 'invalid_title', message: `标题不能超过 ${FEEDBACK_TITLE_MAX} 字` }
  }
  const description = opt(input.description)
  if (!description) return { ok: false, code: 'invalid_description', message: '描述不能为空' }
  if (len(description) > FEEDBACK_DESCRIPTION_MAX) {
    return { ok: false, code: 'invalid_description', message: `描述不能超过 ${FEEDBACK_DESCRIPTION_MAX} 字` }
  }
  const steps = opt(input.steps)
  if (steps && len(steps) > FEEDBACK_STEPS_MAX) {
    return { ok: false, code: 'invalid_steps', message: `复现步骤不能超过 ${FEEDBACK_STEPS_MAX} 字` }
  }
  const expected = opt(input.expected)
  if (expected && len(expected) > FEEDBACK_EXPECTED_MAX) {
    return { ok: false, code: 'invalid_expected', message: `期望结果不能超过 ${FEEDBACK_EXPECTED_MAX} 字` }
  }
  const value: FeedbackValue = { type, title, description }
  if (steps) value.steps = steps
  if (expected) value.expected = expected
  return { ok: true, value }
}

function pad2(n: number): string {
  return String(Math.abs(n)).padStart(2, '0')
}

function formatBeijingTime(now: Date): string {
  const beijing = new Date(now.getTime() + 8 * 60 * 60 * 1000)
  return (
    `${beijing.getUTCFullYear()}-${pad2(beijing.getUTCMonth() + 1)}-${pad2(beijing.getUTCDate())} ` +
    `${pad2(beijing.getUTCHours())}:${pad2(beijing.getUTCMinutes())}:${pad2(beijing.getUTCSeconds())}`
  )
}

export function normalizeFeedbackEnv(input: {
  pluginVersion?: string | null
  orcaVersion?: string | null
  os?: string | null
  now?: Date | number | null
}): FeedbackEnv {
  const now =
    input.now === undefined || input.now === null
      ? new Date()
      : input.now instanceof Date
        ? input.now
        : new Date(input.now)
  return {
    pluginVersion: opt(input.pluginVersion) || 'unknown',
    orcaVersion: opt(input.orcaVersion) || 'unknown',
    os: opt(input.os) || 'unknown',
    time: formatBeijingTime(now),
    channel: 'Orca'
  }
}

export function feedbackClientOs(os: string): string {
  const v = os.trim().toLowerCase()
  if (v === 'windows' || v === 'win32') return 'windows'
  if (v === 'darwin' || v === 'macos' || v === 'mac') return 'macos'
  if (v === 'linux') return 'linux'
  return ''
}

export function buildFeedbackRequest(value: FeedbackValue, env: FeedbackEnv): Record<string, unknown> {
  const parts = [
    `${TYPE_LABELS[value.type]}${value.title}\n`,
    `## 反馈描述\n\n${value.description}`,
    ...(value.steps ? [`## 复现步骤\n\n${value.steps}`] : []),
    ...(value.expected ? [`## 期望结果\n\n${value.expected}`] : []),
    [
      '---',
      '### 环境信息',
      `- 插件版本：${env.pluginVersion}`,
      `- Orca 版本：${env.orcaVersion}`,
      `- 操作系统：${env.os}`,
      `- 时间：${env.time}`,
      `- 渠道：${env.channel}`
    ].join('\n')
  ]
  const category = value.type === 'bug' ? 'bug' : value.type === 'other' ? 'other' : 'suggestion'
  return {
    category,
    title: `${FEEDBACK_TITLE_PREFIX}${value.title}`,
    description: parts.join('\n\n'),
    repo_key: FEEDBACK_REPO_KEY,
    feedback_kind: FEEDBACK_KIND,
    plugin_version: env.pluginVersion,
    client_os: feedbackClientOs(env.os)
  }
}

export function pageUserFeedback(
  rawItems: unknown[],
  page: number,
  size: number
): { items: FeedbackMineItem[]; total: number; page: number; totalPages: number } {
  const pageNo = Number.isFinite(page) ? Math.max(Math.trunc(page), 0) : 0
  const pageSize = Number.isFinite(size) ? Math.min(Math.max(Math.trunc(size), 1), 50) : 10
  const userItems: FeedbackMineItem[] = []
  for (const item of rawItems) {
    if (!item || typeof item !== 'object') continue
    const o = item as Record<string, unknown>
    if (String(o.source || '') !== 'user') continue
    userItems.push({
      id: String(o.id ?? ''),
      category: String(o.category ?? ''),
      title: String(o.title ?? ''),
      status: String(o.status ?? 'open'),
      source: 'user',
      issueNumber: String(o.issue_number ?? ''),
      issueUrl: String(o.issue_url ?? ''),
      createdAt: String(o.created_at ?? '')
    })
  }
  const start = pageNo * pageSize
  return {
    items: userItems.slice(start, start + pageSize),
    total: userItems.length,
    page: pageNo,
    totalPages: Math.max(1, Math.ceil(userItems.length / pageSize))
  }
}
