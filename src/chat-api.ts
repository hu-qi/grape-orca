import { normalizeBaseUrl } from './grape-http'
import type {
  ChatConfigSnapshot,
  ChatConversationItem,
  ChatEngineOption,
  ChatMessageItem
} from './protocol'

export class ChatApiError extends Error {
  constructor(
    readonly code: 'not-configured' | 'http' | 'schema' | 'timeout' | 'network',
    message: string,
    readonly status = 0
  ) {
    super(message)
    this.name = 'ChatApiError'
  }
}

export interface ChatApiConfig {
  baseUrl: string
  token: string
  timeout?: number
}

const rec = (v: unknown): Record<string, unknown> | null =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null
const str = (v: unknown): string =>
  typeof v === 'string' ? v : typeof v === 'number' && Number.isFinite(v) ? String(v) : ''

function extractBodyError(obj: Record<string, unknown> | null): string {
  if (!obj) return ''
  const direct = str(obj.error || obj.message || (typeof obj.detail === 'string' ? obj.detail : ''))
  if (direct) return direct
  const detailObj = rec(obj.detail)
  return detailObj ? str(detailObj.message || detailObj.error) : ''
}

async function callJson(
  cfg: ChatApiConfig,
  path: string,
  init: { method: string; body?: string },
  opts: { fetchImpl?: typeof fetch; timeoutMs?: number } = {}
): Promise<Record<string, unknown>> {
  const token = String(cfg.token || '').trim()
  if (!cfg.baseUrl.trim() || !token) {
    throw new ChatApiError('not-configured', '未配置 Grape 服务地址或 API Key')
  }
  const base = normalizeBaseUrl(cfg.baseUrl)
  const fetchImpl = opts.fetchImpl ?? globalThis.fetch
  const timeoutMs = opts.timeoutMs ?? Math.min(Math.max((cfg.timeout ?? 30) * 1000, 5_000), 200_000)
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await fetchImpl(`${base}${path}`, {
      method: init.method,
      body: init.body,
      signal: controller.signal,
      headers: {
        authorization: `Bearer ${token}`,
        'PRIVATE-TOKEN': token,
        accept: 'application/json',
        ...(init.body ? { 'content-type': 'application/json' } : {})
      }
    })
    const body = await res.json().catch(() => null)
    const obj = rec(body)
    if (!res.ok) {
      const msg = extractBodyError(obj) || `HTTP ${res.status}`
      throw new ChatApiError('http', msg, res.status)
    }
    if (!obj) throw new ChatApiError('schema', '响应不是 JSON 对象')
    return obj
  } catch (err) {
    if (err instanceof ChatApiError) throw err
    if ((err as { name?: string })?.name === 'AbortError') {
      throw new ChatApiError('timeout', `请求超时（${timeoutMs}ms）`)
    }
    throw new ChatApiError('network', err instanceof Error ? err.message : String(err))
  } finally {
    clearTimeout(timer)
  }
}

export function normalizeMessages(raw: unknown): ChatMessageItem[] {
  const arr = Array.isArray(raw) ? raw : []
  const out: ChatMessageItem[] = []
  for (const item of arr) {
    const o = rec(item)
    if (!o || Number(o.deleted) === 1) continue
    const role = str(o.role)
    const content = str(o.content)
    if (!content && !role) continue
    out.push({
      id: Number(o.id) || 0,
      role: role || 'assistant',
      content,
      createdAt: str(o.created_at)
    })
  }
  return out
}

export function normalizeConversations(raw: unknown): ChatConversationItem[] {
  const arr = Array.isArray(raw) ? raw : []
  const out: ChatConversationItem[] = []
  for (const item of arr) {
    const o = rec(item)
    if (!o) continue
    const id = str(o.id)
    if (!id) continue
    const issueNumber = str(o.issue_number)
    out.push({
      id,
      title: str(o.title) || (issueNumber ? `Issue #${issueNumber}` : '对话'),
      repoKey: str(o.repo_key),
      issueNumber,
      updatedAt: str(o.updated_at),
      convType: str(o.conv_type) || 'general'
    })
  }
  return out
}

export async function listChatConversations(
  cfg: ChatApiConfig,
  repoKey = '',
  opts: { fetchImpl?: typeof fetch } = {}
): Promise<ChatConversationItem[]> {
  const q = repoKey ? `?repo_key=${encodeURIComponent(repoKey)}` : ''
  const body = await callJson(cfg, `/api/chat/conversations${q}`, { method: 'GET' }, opts)
  if (!Array.isArray(body.conversations)) throw new ChatApiError('schema', '响应缺少 conversations')
  return normalizeConversations(body.conversations)
}

export async function createChatConversation(
  cfg: ChatApiConfig,
  repoKey = '',
  opts: { fetchImpl?: typeof fetch } = {}
): Promise<string> {
  const rk = str(repoKey).trim()
  const payload = rk ? { repo_key: rk } : {}
  const body = await callJson(
    cfg,
    '/api/chat/conversations',
    { method: 'POST', body: JSON.stringify(payload) },
    opts
  )
  const id = str(body.conversation_id)
  if (!id) throw new ChatApiError('schema', '响应缺少 conversation_id')
  return id
}

export async function ensureIssueConversation(
  cfg: ChatApiConfig,
  repoKey: string,
  issueNumber: string | number,
  opts: { fetchImpl?: typeof fetch } = {}
): Promise<string> {
  const rk = str(repoKey)
  const num = str(issueNumber).replace(/^#/, '')
  if (!rk || !num) throw new ChatApiError('schema', '缺少 repo_key 或 issue_number')
  const body = await callJson(
    cfg,
    '/api/chat/conversations/ensure-issue',
    { method: 'POST', body: JSON.stringify({ repo_key: rk, issue_number: num }) },
    opts
  )
  const id = str(body.conversation_id)
  if (!id) throw new ChatApiError('schema', '响应缺少 conversation_id')
  return id
}

export async function listChatMessages(
  cfg: ChatApiConfig,
  conversationId: string,
  before = 0,
  opts: { fetchImpl?: typeof fetch } = {}
): Promise<ChatMessageItem[]> {
  const id = str(conversationId)
  if (!id) throw new ChatApiError('schema', '缺少 conversation_id')
  const q = before > 0 ? `?before=${before}` : ''
  const body = await callJson(cfg, `/api/chat/messages/${encodeURIComponent(id)}${q}`, { method: 'GET' }, opts)
  if (!Array.isArray(body.messages)) throw new ChatApiError('schema', '响应缺少 messages')
  const messages = normalizeMessages(body.messages)
  const base = normalizeBaseUrl(cfg.baseUrl)
  return messages.map((m) => ({
    ...m,
    content: m.content.replace(
      /\[chat_img:(\/api\/chat\/image\/[^\]]+)\]/g,
      (_all: string, path: string) => `[chat_img:${base}${path}]`
    )
  }))
}

async function pollTaskStatus(
  cfg: ChatApiConfig,
  statusPath: string,
  opts: { fetchImpl?: typeof fetch; pollIntervalMs?: number; maxWaitMs?: number } = {}
): Promise<string> {
  const interval = Math.max(0, opts.pollIntervalMs ?? 1500)
  const deadline = Date.now() + (opts.maxWaitMs ?? 170_000)
  const notFoundUntil = Date.now() + 30_000
  let lastStatus = ''
  while (true) {
    let body: Record<string, unknown>
    try {
      body = await callJson(cfg, statusPath, { method: 'GET' }, {
        fetchImpl: opts.fetchImpl,
        timeoutMs: 30_000
      })
    } catch (err) {
      if (err instanceof ChatApiError && err.status === 404 && Date.now() < notFoundUntil) {
        if (interval > 0) await new Promise((r) => setTimeout(r, interval))
        continue
      }
      throw err
    }
    const status = str(body.status)
    lastStatus = status || lastStatus
    const text = str(body.text || body.result_text || body.result)
    if (status === 'done' || status === 'completed' || status === 'success') {
      return text || '（已完成）'
    }
    if (['error', 'failed', 'cancelled', 'canceled', 'timeout'].includes(status)) {
      throw new ChatApiError('http', text || str(body.error || body.errors) || `任务${status}`)
    }
    if (status === 'not_found' && Date.now() < notFoundUntil) {
      if (interval > 0) await new Promise((r) => setTimeout(r, interval))
      continue
    }
    if (Date.now() >= deadline) {
      throw new ChatApiError('timeout', `等待 Grape 回复超时（状态：${lastStatus || 'unknown'}）`)
    }
    if (interval > 0) await new Promise((r) => setTimeout(r, interval))
  }
}

export interface ChatStreamProgress {
  taskId: string
  phase: 'submitted' | 'step' | 'text' | 'done' | 'cancelled' | 'error'
  stepText?: string
  text?: string
}

async function streamChatTask(
  cfg: ChatApiConfig,
  taskId: string,
  opts: {
    fetchImpl?: typeof fetch
    pollIntervalMs?: number
    maxWaitMs?: number
    onProgress?: (evt: ChatStreamProgress) => void
  } = {}
): Promise<string> {
  const fetchImpl = opts.fetchImpl ?? globalThis.fetch
  const base = normalizeBaseUrl(cfg.baseUrl)
  const token = String(cfg.token || '').trim()
  const timeoutMs = opts.maxWaitMs ?? 170_000
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await fetchImpl(`${base}/api/chat/task/${encodeURIComponent(taskId)}/stream`, {
      method: 'GET',
      signal: controller.signal,
      headers: {
        authorization: `Bearer ${token}`,
        'PRIVATE-TOKEN': token,
        accept: 'text/event-stream'
      }
    })
    const ctype = String(res.headers.get('content-type') || '').toLowerCase()
    if (!res.ok || !res.body || !ctype.includes('text/event-stream')) {
      clearTimeout(timer)
      return pollTaskStatus(cfg, `/api/chat/task/${encodeURIComponent(taskId)}/status`, opts)
    }

    const reader = res.body.getReader()
    const dec = new TextDecoder()
    let buf = ''
    let fullText = ''
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      buf += dec.decode(value, { stream: true })
      const lines = buf.split('\n')
      buf = lines.pop() || ''
      for (const rawLine of lines) {
        const line = rawLine.trim()
        if (!line.startsWith('data:')) continue
        const jsonPart = line.slice(5).trim()
        if (!jsonPart) continue
        let evt: Record<string, unknown>
        try {
          evt = JSON.parse(jsonPart) as Record<string, unknown>
        } catch {
          continue
        }
        const type = str(evt.type)
        const text = str(evt.text)
        if (type === 'done') {
          const finalText = text || fullText || '（已完成）'
          opts.onProgress?.({ taskId, phase: 'done', text: finalText })
          return finalText
        }
        if (type === 'cancelled') {
          const finalText = text || fullText || '（已停止生成）'
          opts.onProgress?.({ taskId, phase: 'cancelled', text: finalText })
          return finalText
        }
        if (type === 'error') {
          const errMsg = text || str(evt.error) || '生成失败'
          opts.onProgress?.({ taskId, phase: 'error', text: errMsg })
          throw new ChatApiError('http', errMsg)
        }
        if (type === 'text' && text) {
          fullText += text
          opts.onProgress?.({ taskId, phase: 'text', text: fullText })
        } else if (type === 'step_start' || type === 'step_finish' || type === '思考中') {
          const prefix = type === 'step_start' ? '▸ ' : type === 'step_finish' ? '✓ ' : ''
          const stepText = text ? `${prefix}${text}` : '正在思考…'
          opts.onProgress?.({ taskId, phase: 'step', stepText })
        }
      }
    }
    if (fullText) {
      opts.onProgress?.({ taskId, phase: 'done', text: fullText })
      return fullText
    }
    return pollTaskStatus(cfg, `/api/chat/task/${encodeURIComponent(taskId)}/status`, opts)
  } catch (err) {
    if (err instanceof ChatApiError) throw err
    if ((err as { name?: string })?.name === 'AbortError') {
      throw new ChatApiError('timeout', `等待 Grape 回复超时（${timeoutMs}ms）`)
    }
    return pollTaskStatus(cfg, `/api/chat/task/${encodeURIComponent(taskId)}/status`, opts)
  } finally {
    clearTimeout(timer)
  }
}

export async function cancelChatTask(
  cfg: ChatApiConfig,
  taskId: string,
  opts: { fetchImpl?: typeof fetch } = {}
): Promise<void> {
  const id = str(taskId).trim()
  if (!id) throw new ChatApiError('schema', '缺少 task_id')
  await callJson(cfg, `/api/chat/tasks/${encodeURIComponent(id)}/cancel`, { method: 'POST' }, opts)
}

export async function sendChatMessage(
  cfg: ChatApiConfig,
  conversationId: string,
  text: string,
  opts: {
    fetchImpl?: typeof fetch
    imageData?: string
    repoKey?: string
    pollIntervalMs?: number
    maxWaitMs?: number
    onProgress?: (evt: ChatStreamProgress) => void
  } = {}
): Promise<string> {
  const id = str(conversationId)
  const msg = str(text).trim()
  if (!id || (!msg && !opts.imageData)) {
    throw new ChatApiError('schema', '缺少 conversation_id 或消息内容')
  }
  const payload = JSON.stringify({
    conversation_id: id,
    message: msg,
    ...(opts.repoKey ? { repo_key: opts.repoKey } : {}),
    ...(opts.imageData ? { image_data: opts.imageData } : {})
  })
  try {
    const body = await callJson(cfg, '/api/chat/submit', { method: 'POST', body: payload }, {
      fetchImpl: opts.fetchImpl,
      timeoutMs: 60_000
    })
    const taskId = str(body.task_id)
    const reply = str(body.reply)
    const bodyStatus = str(body.status).toLowerCase()
    const bodyErr = extractBodyError(body)
    if (bodyStatus === 'error' || (bodyErr && !taskId && !reply)) {
      throw new ChatApiError('http', bodyErr || 'Grape 对话提交失败')
    }
    if (taskId) {
      opts.onProgress?.({ taskId, phase: 'submitted', stepText: '正在思考…' })
      return streamChatTask(cfg, taskId, opts)
    }
    if (reply) return reply
    throw new ChatApiError('schema', `submit 响应缺少 task_id（status=${bodyStatus || 'unknown'}）`)
  } catch (err) {
    if (err instanceof ChatApiError && (err.status === 404 || err.status === 405)) {
      const body = await callJson(cfg, '/api/chat/send', { method: 'POST', body: payload }, {
        fetchImpl: opts.fetchImpl,
        timeoutMs: 180_000
      })
      const taskId = str(body.task_id)
      const reply = str(body.reply)
      const bodyErr = extractBodyError(body)
      if (bodyErr && !taskId && !reply) {
        throw new ChatApiError('http', bodyErr)
      }
      if (taskId && (body.queued === true || !reply)) {
        return pollTaskStatus(cfg, `/api/runtime/tasks/${encodeURIComponent(taskId)}/status`, opts)
      }
      if (!reply) throw new ChatApiError('schema', '响应缺少 reply')
      return reply
    }
    throw err
  }
}

export async function recallChatMessage(
  cfg: ChatApiConfig,
  messageId: string | number,
  opts: { fetchImpl?: typeof fetch } = {}
): Promise<void> {
  const id = str(messageId).trim()
  if (!id) throw new ChatApiError('schema', '缺少 message_id')
  await callJson(cfg, `/api/chat/messages/${encodeURIComponent(id)}/recall`, { method: 'POST' }, opts)
}

export async function deleteChatConversation(
  cfg: ChatApiConfig,
  conversationId: string,
  opts: { fetchImpl?: typeof fetch } = {}
): Promise<void> {
  const id = str(conversationId).trim()
  if (!id) throw new ChatApiError('schema', '缺少 conversation_id')
  await callJson(cfg, `/api/chat/conversations/${encodeURIComponent(id)}`, { method: 'DELETE' }, opts)
}

function normalizeEngineOption(raw: unknown): ChatEngineOption | null {
  const o = rec(raw)
  if (!o) return null
  const runtimeId = Number(o.runtime_id || 0)
  const name = str(o.name)
  if (!runtimeId && !name) return null
  return {
    name,
    displayName: str(o.display_name) || name || `runtime-${runtimeId}`,
    runtimeId,
    engineUid: str(o.engine_uid),
    status: str(o.status) || 'unknown',
    healthy: o.healthy === true,
    disabled: o.disabled === true,
    scope: str(o.scope) || 'global'
  }
}

export async function getChatConfig(
  cfg: ChatApiConfig,
  opts: { fetchImpl?: typeof fetch } = {}
): Promise<ChatConfigSnapshot> {
  const body = await callJson(cfg, '/api/chat/config', { method: 'GET' }, opts)
  const selected = normalizeEngineOption(body.selectedEngine)
  const rawBackends = Array.isArray(body._backends) ? body._backends : []
  const backends = rawBackends
    .map(normalizeEngineOption)
    .filter((item): item is ChatEngineOption => item !== null && !item.disabled)
    .sort((a, b) => {
      const aOk = a.status === 'online' && a.healthy ? 0 : 1
      const bOk = b.status === 'online' && b.healthy ? 0 : 1
      return aOk - bOk
    })
  return {
    bound: body.bound === true,
    selected,
    backends
  }
}

export async function setChatEngine(
  cfg: ChatApiConfig,
  input: { runtimeId: number; engineUid?: string },
  opts: { fetchImpl?: typeof fetch } = {}
): Promise<ChatConfigSnapshot> {
  await callJson(
    cfg,
    '/api/chat/config',
    {
      method: 'PUT',
      body: JSON.stringify({
        runtime_id: input.runtimeId,
        ...(input.engineUid ? { engine_uid: input.engineUid } : {})
      })
    },
    opts
  )
  return getChatConfig(cfg, opts)
}
