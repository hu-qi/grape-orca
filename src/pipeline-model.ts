import { statusNumText, statusToNum } from './focus'
import type { GrapeFocusNode, GrapeStatusNum, PipelineView } from './protocol'

export interface SceneNodeInput {
  id?: string
  tag?: string
  skill?: string
  next?: string | null
  skip?: string[]
  enabled?: boolean
}

export interface SegmentInput {
  tag: string
  seq?: number
  status?: string
  statusCode?: number
  eventType?: string
  duration?: number
  actor?: string
  order: number
}

export interface StatusFields {
  issue_stage?: string
  issue_task_status?: string
  review_status?: string
  currentStage?: string
  status?: string
}

const asObj = (v: unknown): Record<string, unknown> | null =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null
const asArr = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
const str = (v: unknown): string =>
  typeof v === 'string' ? v : typeof v === 'number' ? String(v) : ''
const numOrUndef = (v: unknown): number | undefined =>
  typeof v === 'number' && Number.isFinite(v) ? v : undefined

const norm = (v: string | undefined | null): string => (v ?? '').trim().toLowerCase()
const tagOf = (v: { id?: string; tag?: string }): string => norm(v.tag || v.id || '?')
const isDoneNext = (v: string | undefined | null): boolean => {
  const s = norm(v)
  return s === '' || s === 'done' || s === 'end' || s === 'null'
}

/** Compact scene nodes keeping only chain/skip/enabled fields. */
export function projectSceneNodes(raw: unknown): SceneNodeInput[] {
  const o = asObj(raw)
  if (!o) return []
  return asArr(o.nodes)
    .map((n): SceneNodeInput | null => {
      const no = asObj(n)
      if (!no) return null
      const node: SceneNodeInput = {}
      const id = str(no.id)
      const tag = str(no.tag)
      const skill = str(no.skill)
      const next = str(no.next)
      if (id) node.id = id
      if (tag) node.tag = tag
      if (skill) node.skill = skill
      if (next) node.next = next
      if (Array.isArray(no.skip)) node.skip = no.skip.map((v) => str(v)).filter(Boolean)
      node.enabled = no.enabled !== false
      return node
    })
    .filter((n): n is SceneNodeInput => n !== null)
}

/** Build ordered node chain from scene `next` links and mark skipped nodes. */
export function buildSceneChain(
  nodes: SceneNodeInput[]
): Array<SceneNodeInput & { skipped: boolean }> {
  const enabled = nodes.filter((n) => n.enabled !== false)
  if (!enabled.length) return []

  const byKey = new Map<string, SceneNodeInput>()
  for (const n of enabled) {
    const tag = tagOf(n)
    if (!byKey.has(tag)) byKey.set(tag, n)
    const id = norm(n.id)
    if (id && !byKey.has(id)) byKey.set(id, n)
  }

  const skippedTags = new Set<string>()
  for (const n of nodes) {
    for (const s of n.skip ?? []) skippedTags.add(norm(s))
  }

  const chain: Array<SceneNodeInput & { skipped: boolean }> = []
  const seen = new Set<string>()
  let cur: SceneNodeInput | undefined = enabled[0]

  while (cur) {
    const key = tagOf(cur)
    if (seen.has(key)) break
    seen.add(key)
    chain.push({ ...cur, skipped: skippedTags.has(key) || skippedTags.has(norm(cur.id)) })
    const nextKey = norm(cur.next)
    if (isDoneNext(nextKey)) break
    let next = byKey.get(nextKey)
    if (!next) {
      const idx = enabled.indexOf(cur)
      next = enabled.slice(idx + 1).find((n) => n.enabled !== false)
    }
    cur = next
  }

  return chain
}

export function extractSegments(data: unknown): SegmentInput[] {
  const root = asObj(data)
  if (!root) return []
  const active = asObj(root.active) ?? root
  const statuses = asArr(active.statuses).map((v) => numOrUndef(v))

  const segments = asArr(active.segments)
  const stages = asArr(active.stages)
  const agentStatuses = asArr(active.agent_statuses)
  const list = segments.length ? segments : stages.length ? stages : agentStatuses

  return list
    .map((item, i): SegmentInput | null => {
      const o = asObj(item)
      if (!o) return null
      const latest = asObj(o.latest_event)
      const tag = norm(str(o.agent) || str(o.tag))
      if (!tag) return null
      const status = str(latest?.status) || str(o.status)
      const seg: SegmentInput = { tag, order: i }
      const seq = numOrUndef(o.seq) ?? numOrUndef(latest?.seq) ?? numOrUndef(o.latest_seq)
      if (seq !== undefined) seg.seq = seq
      if (status) seg.status = status
      const authoritative = statuses[i] ?? numOrUndef(o.status_num)
      if (authoritative !== undefined) seg.statusCode = authoritative
      const eventType = str(o.event_type) || str(latest?.event_type)
      if (eventType) seg.eventType = eventType
      const duration = numOrUndef(o.duration)
      if (duration !== undefined) seg.duration = duration
      const actor = str(latest?.actor) || str(o.actor)
      if (actor) seg.actor = actor
      return seg
    })
    .filter((s): s is SegmentInput => s !== null)
}

export function extractStatusFields(data: unknown): StatusFields {
  const root = asObj(data)
  if (!root) return {}
  const active = asObj(root.active) ?? root
  const out: StatusFields = {}
  const stage = str(active.issue_stage) || str(root.issue_stage)
  const currentStage = str(active.stage) || str(root.stage)
  const task =
    str(active.issue_task_status) || str(active.task_status) || str(root.issue_task_status)
  const review = str(active.review_status) || str(root.review_status)
  const status = str(active.status) || str(root.status)
  if (stage) out.issue_stage = stage
  if (currentStage && currentStage !== stage) out.currentStage = currentStage
  if (task) out.issue_task_status = task
  if (review) out.review_status = review
  if (status) out.status = status
  return out
}

export function extractSceneNodes(data: unknown): SceneNodeInput[] | null {
  const root = asObj(data)
  if (!root) return null
  const active = asObj(root.active) ?? root
  const raw = asArr(active.scene_nodes).length ? active.scene_nodes : root.scene_nodes
  if (!Array.isArray(raw) || raw.length === 0) return null
  const nodes = projectSceneNodes({ nodes: raw })
  return nodes.length ? nodes : null
}

export function extractSceneName(data: unknown): string {
  const root = asObj(data)
  if (!root) return ''
  const active = asObj(root.active) ?? root
  return (
    str(active.scene_name) ||
    str(root.scene_name) ||
    str(active.scene_id) ||
    str(root.scene_id)
  )
}

const ACTIVE = new Set(['active', 'processing', 'running', 'in_progress', 'takeover', 'taking_over'])
const FAILED = new Set(['failed', 'error'])
const CANCELLED = new Set(['cancelled', 'canceled'])
const PENDING_REVIEW = new Set(['pending_review'])
const COMPLETED = new Set(['completed', 'success', 'done'])

function pickLatest(a: SegmentInput, b: SegmentInput): SegmentInput {
  const sa = a.seq ?? -1
  const sb = b.seq ?? -1
  if (sb !== sa) return sb > sa ? b : a
  return b.order >= a.order ? b : a
}

function segmentToNode(seg: SegmentInput, retries: number, outsideScene: boolean): GrapeFocusNode {
  const status = (
    seg.statusCode !== undefined && seg.statusCode >= 0 && seg.statusCode <= 6
      ? seg.statusCode
      : statusToNum(seg.status)
  ) as GrapeStatusNum
  const node: GrapeFocusNode = { tag: seg.tag, status, retries, outsideScene }
  if (seg.seq !== undefined) node.seq = seg.seq
  if (seg.duration !== undefined) node.dur = seg.duration
  if (seg.eventType) node.ev = seg.eventType
  if (seg.actor) node.actor = seg.actor
  return node
}

/**
 * Derive unified pipeline view from scene skeleton, event segments, and business status fields.
 * Same tag collapses to one box with largest seq and retry count; done <= total always holds.
 */
export function derivePipelineView(input: {
  sceneNodes?: SceneNodeInput[] | null
  segments: SegmentInput[]
  fields: StatusFields
  sceneName?: string
}): PipelineView {
  const groups = new Map<string, { latest: SegmentInput; count: number; firstOrder: number }>()
  for (const seg of input.segments) {
    const key = norm(seg.tag)
    const seen = groups.get(key)
    if (!seen) {
      groups.set(key, { latest: seg, count: 1, firstOrder: seg.order })
    } else {
      seen.count += 1
      seen.latest = pickLatest(seen.latest, seg)
    }
  }

  const sceneChain = input.sceneNodes?.length ? buildSceneChain(input.sceneNodes) : []
  const sceneUnknown = sceneChain.length === 0
  const nodes: GrapeFocusNode[] = []
  const consumed = new Set<string>()

  if (sceneChain.length > 0) {
    for (const sc of sceneChain) {
      const key = tagOf(sc)
      consumed.add(key)
      const hit = groups.get(key)
      if (hit) {
        nodes.push(segmentToNode(hit.latest, Math.max(0, hit.count - 1), false))
      } else {
        nodes.push({
          tag: key,
          status: sc.skipped ? 5 : 0,
          retries: 0,
          outsideScene: false
        })
      }
    }
  }

  const extras = [...groups.entries()]
    .filter(([key]) => !consumed.has(key))
    .sort((a, b) => a[1].firstOrder - b[1].firstOrder)
  for (const [, entry] of extras) {
    nodes.push(segmentToNode(entry.latest, Math.max(0, entry.count - 1), !sceneUnknown))
  }

  const done = nodes.filter((n) => n.status === 2).length
  const total = nodes.length

  const task = norm(input.fields.issue_task_status)
  const stage = norm(input.fields.issue_stage)
  const currentStage = norm(input.fields.currentStage)
  const review = norm(input.fields.review_status)
  const top = norm(input.fields.status)

  let overallCode: GrapeStatusNum = 0
  let overallLabel = '待处理'
  let overallDetail = ''
  let executing = false
  let reviewTag: string | undefined

  if (COMPLETED.has(task) || stage === 'done') {
    overallCode = 2
    overallLabel = '已完成'
    overallDetail = '已完成'
  } else if (PENDING_REVIEW.has(task) || PENDING_REVIEW.has(review)) {
    overallCode = 6
    overallLabel = '待审核'
    const anchor = currentStage || stage
    reviewTag = anchor || undefined
    overallDetail = anchor ? `${anchor} · 待审核` : '待审核'
    executing = true
  } else if (FAILED.has(task) || FAILED.has(top)) {
    overallCode = 3
    overallLabel = '失败'
    overallDetail = currentStage ? `${currentStage} · 失败` : '失败'
  } else if (CANCELLED.has(task) || CANCELLED.has(top)) {
    overallCode = 4
    overallLabel = '已取消'
    overallDetail = '已取消'
  } else if (ACTIVE.has(task) || ACTIVE.has(top) || nodes.some((n) => n.status === 1)) {
    overallCode = 1
    overallLabel = '进行中'
    const activeNode = currentStage || nodes.find((n) => n.status === 1)?.tag || ''
    overallDetail = activeNode ? `进行中 · ${activeNode}` : '进行中'
    executing = true
  } else if (nodes.some((n) => n.status === 3)) {
    overallCode = 3
    overallLabel = '失败'
    overallDetail = '失败'
  } else if (done > 0 && done === total) {
    overallCode = 2
    overallLabel = '已完成'
    overallDetail = '已完成'
  } else if (done > 0) {
    overallCode = 1
    overallLabel = statusNumText(1)
    overallDetail = `${done}/${total} 已完成`
    executing = true
  }

  return {
    nodes,
    done,
    total,
    sceneUnknown,
    overallCode,
    overallLabel,
    overallDetail: overallDetail || overallLabel,
    executing,
    reviewTag,
    stage: currentStage || stage || undefined,
    scene: input.sceneName || undefined
  }
}

export function derivePipelineViewFromData(data: unknown): PipelineView {
  return derivePipelineView({
    sceneNodes: extractSceneNodes(data),
    segments: extractSegments(data),
    fields: extractStatusFields(data),
    sceneName: extractSceneName(data)
  })
}

export function progressText(view: Pick<PipelineView, 'done' | 'total'>): string {
  return `${view.done}/${view.total}`
}
