#!/usr/bin/env node
/**
 * Zero-dependency Grape MCP stdio server contributed by grape-orca.
 * Auth priority:
 *   1. GRAPE_SESSION_TOKEN / GRAPE_API_TOKEN / GRAPE_AUTH_FILE (+ GRAPE_BASE_URL / GRAPE_SERVER_URL)
 *   2. Live Orca worker IPC bridge (~/.grape/orca-bridge.json -> encrypted secrets:own)
 *   3. ~/.grape/config.json
 */
import { existsSync, readFileSync } from 'node:fs'
import http from 'node:http'
import { homedir } from 'node:os'
import { join } from 'node:path'

function grapeHome(env = process.env) {
  return String(env.GRAPE_HOME || '').trim() || join(homedir(), '.grape')
}

function readJsonQuiet(filePath) {
  if (!filePath || !existsSync(filePath)) return null
  try {
    return JSON.parse(readFileSync(filePath, 'utf8').replace(/^\uFEFF/, ''))
  } catch {
    return null
  }
}

function readAuthFileToken(authFile) {
  if (!authFile || !existsSync(authFile)) return null
  try {
    const raw = readFileSync(authFile, 'utf8').replace(/^\uFEFF/, '').trim()
    if (!raw) return null
    if (raw.startsWith('{')) {
      const parsed = JSON.parse(raw)
      return {
        token: String(parsed.token || '').trim(),
        baseUrl: String(parsed.base_url || parsed.baseUrl || '').trim()
      }
    }
    return { token: raw, baseUrl: '' }
  } catch {
    return null
  }
}

function fetchBridgeCredentials() {
  const desc = readJsonQuiet(join(grapeHome(), 'orca-bridge.json'))
  if (!desc || !desc.secret) return Promise.resolve(null)
  return new Promise((resolve) => {
    const reqOpts =
      desc.transport === 'unix' && desc.socketPath
        ? { socketPath: desc.socketPath, path: '/credentials', method: 'GET', headers: { authorization: `Bearer ${desc.secret}` }, timeout: 1500 }
        : desc.port
          ? { host: '127.0.0.1', port: desc.port, path: '/credentials', method: 'GET', headers: { authorization: `Bearer ${desc.secret}` }, timeout: 1500 }
          : null
    if (!reqOpts) {
      resolve(null)
      return
    }
    const req = http.request(reqOpts, (res) => {
      let buf = ''
      res.setEncoding('utf8')
      res.on('data', (c) => { buf += c })
      res.on('end', () => {
        try {
          const body = JSON.parse(buf)
          if (res.statusCode === 200 && body.ok && body.token) {
            resolve({ token: String(body.token), baseUrl: String(body.baseUrl || '') })
          } else {
            resolve(null)
          }
        } catch {
          resolve(null)
        }
      })
    })
    req.on('error', () => resolve(null))
    req.on('timeout', () => {
      req.destroy()
      resolve(null)
    })
    req.end()
  })
}

async function resolveCreds(authMode = 'any') {
  const env = process.env
  const envBase = String(env.GRAPE_BASE_URL || env.GRAPE_SERVER_URL || '').trim().replace(/\/+$/, '')
  const fileCfg = readJsonQuiet(join(grapeHome(env), 'config.json')) || {}
  const authFileParsed = readAuthFileToken(env.GRAPE_AUTH_FILE)
  const sessionToken = String(env.GRAPE_SESSION_TOKEN || '').trim()
  const apiToken = String(env.GRAPE_API_TOKEN || '').trim()
  const isSessionTok = (t) => t.startsWith('tko_') || t.startsWith('tk_')

  let baseUrl = envBase || authFileParsed?.baseUrl || ''
  let token = ''

  if (authMode === 'session') {
    if (sessionToken && isSessionTok(sessionToken)) token = sessionToken
    else if (authFileParsed?.token && isSessionTok(authFileParsed.token)) token = authFileParsed.token
  } else if (authMode === 'user') {
    if (apiToken && !isSessionTok(apiToken)) token = apiToken
    else if (authFileParsed?.token && !isSessionTok(authFileParsed.token)) token = authFileParsed.token
  } else {
    token = apiToken || sessionToken || authFileParsed?.token || ''
  }

  if (!token || !baseUrl) {
    const bridge = await fetchBridgeCredentials()
    if (bridge) {
      if (!baseUrl && bridge.baseUrl) baseUrl = bridge.baseUrl.replace(/\/+$/, '')
      if (!token && bridge.token) {
        if (authMode !== 'session' || isSessionTok(bridge.token)) token = bridge.token
      }
    }
  }

  if (!baseUrl && (fileCfg.base_url || fileCfg.baseUrl)) {
    baseUrl = String(fileCfg.base_url || fileCfg.baseUrl).trim().replace(/\/+$/, '')
  }
  if (!token && fileCfg.token) {
    const cfgTok = String(fileCfg.token).trim()
    if (authMode === 'session') {
      if (isSessionTok(cfgTok)) token = cfgTok
    } else if (authMode === 'user') {
      if (!isSessionTok(cfgTok)) token = cfgTok
    } else {
      token = cfgTok
    }
  }

  return {
    baseUrl: baseUrl || 'https://www.grapedev.cn',
    token
  }
}

async function grapeFetch(method, path, { query, body, authMode = 'any', timeoutMs = 30_000 } = {}) {
  const { baseUrl, token } = await resolveCreds(authMode)
  if (!token) {
    throw new Error(
      authMode === 'session'
        ? '缺少会话级凭据（tko_ / tk_），请在接管会话或 worker 终端中调用。'
        : '未找到 Grape API Key，请在 Orca 的 Grape 插件中配置连接或设置 GRAPE_API_TOKEN。'
    )
  }
  const qs = new URLSearchParams()
  if (query) {
    for (const [k, v] of Object.entries(query)) {
      if (v === undefined || v === null || v === '') continue
      if (Array.isArray(v)) {
        for (const item of v) if (item !== undefined && item !== null && item !== '') qs.append(k, String(item))
      } else {
        qs.set(k, String(v))
      }
    }
  }
  const suffix = qs.toString() ? `?${qs.toString()}` : ''
  const res = await fetch(`${baseUrl}${path}${suffix}`, {
    method,
    headers: {
      authorization: `Bearer ${token}`,
      'PRIVATE-TOKEN': token,
      accept: 'application/json',
      ...(body !== undefined ? { 'content-type': 'application/json' } : {})
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(timeoutMs)
  })
  const text = await res.text().catch(() => '')
  let data = {}
  if (text) {
    try { data = JSON.parse(text) } catch { data = { raw: text } }
  }
  if (!res.ok) {
    const detail = typeof data.detail === 'string'
      ? data.detail
      : (data.detail?.message || data.message || data.error || text || `HTTP ${res.status}`)
    throw new Error(`HTTP ${res.status} (${method} ${path}): ${String(detail).slice(0, 400)}`)
  }
  return data
}

const repoSeg = (owner, repo) => `${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`
const rk = (a) => a.repo_key || `${a.platform || 'gitcode'}:${a.owner}/${a.repo}`

const TOOLS = [
  {
    name: 'grape_get_ops_overview',
    description: '获取 Grape 平台全局运维概览',
    inputSchema: { type: 'object', properties: {} },
    run: () => grapeFetch('GET', '/api/dashboard/ops')
  },
  {
    name: 'grape_list_managed_repos',
    description: '列出当前账号在 Grape 上已托管的仓库',
    inputSchema: { type: 'object', properties: {} },
    run: () => grapeFetch('GET', '/api/repos/managed')
  },
  {
    name: 'grape_list_repos_member',
    description: '列出当前账号有操作权限的仓库',
    inputSchema: { type: 'object', properties: {} },
    run: () => grapeFetch('GET', '/api/repos/member')
  },
  {
    name: 'grape_get_repo_dashboard',
    description: '获取指定仓库的流水线仪表盘统计与场景概况',
    inputSchema: {
      type: 'object',
      properties: { owner: { type: 'string' }, repo: { type: 'string' } },
      required: ['owner', 'repo']
    },
    run: (a) => grapeFetch('GET', `/api/dashboard/repo/${repoSeg(a.owner, a.repo)}`)
  },
  {
    name: 'grape_get_repo_project_info',
    description: '获取仓库已沉淀的项目结构与技术栈信息',
    inputSchema: {
      type: 'object',
      properties: { owner: { type: 'string' }, repo: { type: 'string' } },
      required: ['owner', 'repo']
    },
    run: (a) => grapeFetch('GET', `/api/repos/${repoSeg(a.owner, a.repo)}/project-info`)
  },
  {
    name: 'grape_host_repo',
    description: '在 Grape 上纳管一个代码仓库（操作前请确认用户同意）',
    inputSchema: {
      type: 'object',
      properties: {
        owner: { type: 'string' },
        repo: { type: 'string' },
        platform: { type: 'string', enum: ['gitcode', 'github', 'gitlab', 'gitee'] }
      },
      required: ['owner', 'repo']
    },
    run: (a) => grapeFetch('POST', '/api/repos/host', { body: { repo_key: rk(a), owner: a.owner, repo: a.repo, platform: a.platform || 'gitcode' } })
  },
  {
    name: 'grape_sync_repos',
    description: '从代码平台同步托管仓库列表',
    inputSchema: { type: 'object', properties: {} },
    run: () => grapeFetch('POST', '/api/repos/sync', { body: {} })
  },
  {
    name: 'grape_list_issues',
    description: '列出指定仓库下的 Grape Issues（支持状态/模式/搜索）',
    inputSchema: {
      type: 'object',
      properties: {
        owner: { type: 'string' },
        repo: { type: 'string' },
        status: { type: 'string' },
        mode: { type: 'string', enum: ['default', 'time'] },
        q: { type: 'string' },
        page: { type: 'integer' },
        per_page: { type: 'integer' }
      },
      required: ['owner', 'repo']
    },
    run: (a) => grapeFetch('GET', `/api/issues/${repoSeg(a.owner, a.repo)}`, {
      query: { status: a.status, mode: a.mode || 'time', q: a.q, page: a.page, per_page: a.per_page }
    })
  },
  {
    name: 'grape_list_my_issues',
    description: '列出当前用户的 Grape Issues（无需 owner/repo）',
    inputSchema: {
      type: 'object',
      properties: {
        status: { type: 'string' },
        repo_key: { type: 'string' },
        per_page: { type: 'integer' }
      }
    },
    run: (a) => grapeFetch('GET', '/api/issues/mine', { query: { status: a.status, repo_key: a.repo_key, per_page: a.per_page } })
  },
  {
    name: 'grape_get_issue_detail',
    description: '获取指定 Issue 的详情、阶段与流水线信息',
    inputSchema: {
      type: 'object',
      properties: { owner: { type: 'string' }, repo: { type: 'string' }, issue_number: { type: 'string' } },
      required: ['owner', 'repo', 'issue_number']
    },
    run: (a) => grapeFetch('GET', `/api/issues/${repoSeg(a.owner, a.repo)}/${encodeURIComponent(a.issue_number)}`)
  },
  {
    name: 'grape_create_issue',
    description: '创建新 Issue 并触发流水线（请先向用户确认标题与描述）',
    inputSchema: {
      type: 'object',
      properties: {
        owner: { type: 'string' },
        repo: { type: 'string' },
        title: { type: 'string' },
        description: { type: 'string' },
        platform: { type: 'string' },
        scene_id: { type: 'string' }
      },
      required: ['owner', 'repo', 'title']
    },
    run: (a) => grapeFetch('POST', `/api/issues/${repoSeg(a.owner, a.repo)}`, {
      body: {
        repo_key: rk(a),
        title: a.title,
        ...(a.description ? { description: a.description } : {}),
        ...(a.scene_id ? { scene_id: a.scene_id } : {})
      }
    })
  },
  {
    name: 'grape_get_pipeline_info',
    description: '获取指定 Issue 的流水线节点执行情况',
    inputSchema: {
      type: 'object',
      properties: { owner: { type: 'string' }, repo: { type: 'string' }, issue_number: { type: 'string' } },
      required: ['owner', 'repo', 'issue_number']
    },
    run: (a) => grapeFetch('GET', `/api/issues/${repoSeg(a.owner, a.repo)}/${encodeURIComponent(a.issue_number)}/pipeline`)
  },
  {
    name: 'grape_get_pipeline_roadmap',
    description: '获取仓库级流水线全景路线图',
    inputSchema: {
      type: 'object',
      properties: { owner: { type: 'string' }, repo: { type: 'string' } },
      required: ['owner', 'repo']
    },
    run: (a) => grapeFetch('GET', `/api/issues/${repoSeg(a.owner, a.repo)}/pipeline-roadmap`)
  },
  {
    name: 'grape_get_issue_events',
    description: '获取指定 Issue 的事件历史（QA 打回意见、评论与状态变更）',
    inputSchema: {
      type: 'object',
      properties: { owner: { type: 'string' }, repo: { type: 'string' }, issue_number: { type: 'string' } },
      required: ['owner', 'repo', 'issue_number']
    },
    run: (a) => grapeFetch('GET', `/api/issues/${repoSeg(a.owner, a.repo)}/${encodeURIComponent(a.issue_number)}/events`)
  },
  {
    name: 'grape_list_repo_events',
    description: '列出仓库级最近事件列表',
    inputSchema: {
      type: 'object',
      properties: { owner: { type: 'string' }, repo: { type: 'string' }, limit: { type: 'integer' } },
      required: ['owner', 'repo']
    },
    run: (a) => grapeFetch('GET', `/api/events/${repoSeg(a.owner, a.repo)}`, { query: { limit: a.limit } })
  },
  {
    name: 'grape_trigger_pipeline',
    description: '对指定 Issue 触发/运行流水线（请确认用户同意后执行）',
    inputSchema: {
      type: 'object',
      properties: {
        owner: { type: 'string' },
        repo: { type: 'string' },
        issue_number: { type: 'string' },
        agent_type: { type: 'string' },
        platform: { type: 'string' }
      },
      required: ['owner', 'repo', 'issue_number']
    },
    run: (a) => grapeFetch('POST', '/api/pipeline/trigger', {
      body: {
        repo_key: rk(a),
        owner: a.owner,
        repo: a.repo,
        issue_number: a.issue_number,
        ...(a.agent_type ? { agent_type: a.agent_type } : {})
      }
    })
  },
  {
    name: 'grape_get_task_status',
    description: '查询任务执行状态',
    inputSchema: {
      type: 'object',
      properties: { task_id: { type: 'string' } },
      required: ['task_id']
    },
    run: (a) => grapeFetch('GET', `/api/runtime/tasks/${encodeURIComponent(a.task_id)}/status`)
  },
  {
    name: 'grape_wait_task',
    description: '轮询等待任务到达终态（默认最多 300s）',
    inputSchema: {
      type: 'object',
      properties: { task_id: { type: 'string' }, timeout_sec: { type: 'integer' } },
      required: ['task_id']
    },
    run: async (a) => {
      const deadline = Date.now() + Math.min(Math.max(Number(a.timeout_sec ?? 300), 5), 600) * 1000
      let polls = 0
      while (true) {
        polls += 1
        const st = await grapeFetch('GET', `/api/runtime/tasks/${encodeURIComponent(a.task_id)}/status`)
        if (['done', 'completed', 'success', 'failed', 'error', 'cancelled', 'canceled', 'timeout'].includes(String(st.status || ''))) {
          return { ...st, polls, timedOut: false }
        }
        if (Date.now() >= deadline) return { ...st, polls, timedOut: true }
        await new Promise((r) => setTimeout(r, 2000))
      }
    }
  },
  {
    name: 'grape_cancel_issue',
    description: '取消正在运行的 Issue 流水线',
    inputSchema: {
      type: 'object',
      properties: { issue_id: { type: 'integer' } },
      required: ['issue_id']
    },
    run: (a) => grapeFetch('POST', `/api/issues/${encodeURIComponent(a.issue_id)}/cancel`, { body: {} })
  },
  {
    name: 'grape_resume_issue',
    description: '恢复已取消或失败的 Issue 流水线',
    inputSchema: {
      type: 'object',
      properties: { issue_id: { type: 'integer' } },
      required: ['issue_id']
    },
    run: (a) => grapeFetch('POST', `/api/issues/${encodeURIComponent(a.issue_id)}/resume`, { body: {} })
  },
  {
    name: 'grape_retry_event',
    description: '重新派发单个失败或卡住的事件 seq',
    inputSchema: {
      type: 'object',
      properties: { seq: { type: 'integer' } },
      required: ['seq']
    },
    run: (a) => grapeFetch('POST', `/api/events/${encodeURIComponent(a.seq)}/redispatch`, { body: {} })
  },
  {
    name: 'grape_terminate_event',
    description: '强制终止指定事件 seq',
    inputSchema: {
      type: 'object',
      properties: { seq: { type: 'integer' } },
      required: ['seq']
    },
    run: (a) => grapeFetch('POST', `/api/events/${encodeURIComponent(a.seq)}/terminate`, { body: {} })
  },
  {
    name: 'grape_confirm_done',
    description: '用户确认需求完成（需要用户级 grape_ 凭据）',
    inputSchema: {
      type: 'object',
      properties: { issue_id: { type: 'integer' }, confirmation: { type: 'string' } },
      required: ['issue_id']
    },
    run: (a) => grapeFetch('POST', `/api/issues/${encodeURIComponent(a.issue_id)}/confirm-done`, {
      authMode: 'user',
      body: { confirmation: a.confirmation || 'user_confirmed' }
    })
  },
  {
    name: 'grape_review_pass',
    description: '在会话内标记审核通过（仅会话级 tk_/tko_ 可用）',
    inputSchema: {
      type: 'object',
      properties: { issue_id: { type: 'integer' }, evidence: { type: 'string' }, target: { type: 'string' } },
      required: ['issue_id']
    },
    run: (a) => grapeFetch('POST', `/api/issues/${encodeURIComponent(a.issue_id)}/review-pass`, {
      authMode: 'session',
      body: { ...(a.evidence ? { evidence: a.evidence } : {}), ...(a.target ? { target: a.target } : {}) }
    })
  },
  {
    name: 'grape_review_reject',
    description: '在会话内驳回审核（仅会话级 tk_/tko_ 可用）',
    inputSchema: {
      type: 'object',
      properties: { issue_id: { type: 'integer' }, reason: { type: 'string' }, target: { type: 'string' } },
      required: ['issue_id', 'reason']
    },
    run: (a) => grapeFetch('POST', `/api/issues/${encodeURIComponent(a.issue_id)}/review-reject`, {
      authMode: 'session',
      body: { reason: a.reason, ...(a.target ? { target: a.target } : {}) }
    })
  },
  {
    name: 'grape_search',
    description: '全局搜索 Grape Issues / 仓库 / 技能',
    inputSchema: {
      type: 'object',
      properties: { q: { type: 'string' }, kind: { type: 'string' } },
      required: ['q']
    },
    run: (a) => grapeFetch('GET', '/api/search', { query: { q: a.q, kind: a.kind } })
  },
  {
    name: 'grape_list_scenes',
    description: '列出可用场景（市场模板或仓库场景）',
    inputSchema: {
      type: 'object',
      properties: { owner: { type: 'string' }, repo: { type: 'string' } }
    },
    run: (a) => a.owner && a.repo
      ? grapeFetch('GET', '/api/scenes/with-pipeline', { query: { repo: `${a.owner}/${a.repo}` } })
      : grapeFetch('GET', '/api/scenes')
  },
  {
    name: 'grape_get_scene_detail',
    description: '查看指定场景的节点编排详情',
    inputSchema: {
      type: 'object',
      properties: { scene_id: { type: 'string' }, owner: { type: 'string' }, repo: { type: 'string' } },
      required: ['scene_id']
    },
    run: (a) => grapeFetch('GET', `/api/scenes/${encodeURIComponent(a.scene_id)}`, {
      query: a.owner && a.repo ? { repo: `${a.owner}/${a.repo}` } : undefined
    })
  },
  {
    name: 'grape_apply_scene',
    description: '将场景应用到仓库',
    inputSchema: {
      type: 'object',
      properties: { owner: { type: 'string' }, repo: { type: 'string' }, scene_id: { type: 'string' } },
      required: ['owner', 'repo', 'scene_id']
    },
    run: (a) => grapeFetch('POST', `/api/scenes/apply/${repoSeg(a.owner, a.repo)}`, { body: { scene_id: a.scene_id } })
  },
  {
    name: 'grape_set_repo_scene',
    description: '设置仓库的默认流水线场景',
    inputSchema: {
      type: 'object',
      properties: { owner: { type: 'string' }, repo: { type: 'string' }, scene_id: { type: 'string' } },
      required: ['owner', 'repo', 'scene_id']
    },
    run: (a) => grapeFetch('PUT', `/api/repos/${repoSeg(a.owner, a.repo)}/scene`, { body: { scene_id: a.scene_id } })
  },
  {
    name: 'grape_list_skills',
    description: '列出 Grape 技能库',
    inputSchema: { type: 'object', properties: { scope: { type: 'string' }, repo: { type: 'string' } } },
    run: (a) => grapeFetch('GET', '/api/skills', { query: { scope: a.scope, repo: a.repo } })
  },
  {
    name: 'grape_search_skills',
    description: '搜索 Grape 技能',
    inputSchema: {
      type: 'object',
      properties: { q: { type: 'string' } },
      required: ['q']
    },
    run: (a) => grapeFetch('GET', '/api/skills/search', { query: { q: a.q } })
  },
  {
    name: 'grape_get_skill_detail',
    description: '获取指定技能的完整 SKILL.md 内容',
    inputSchema: {
      type: 'object',
      properties: { skill_id: { type: 'string' } },
      required: ['skill_id']
    },
    run: (a) => grapeFetch('GET', `/api/skills/by-id/${encodeURIComponent(a.skill_id)}`)
  },
  {
    name: 'grape_list_knowledge',
    description: '列出知识库条目',
    inputSchema: { type: 'object', properties: { repo_key: { type: 'string' } } },
    run: (a) => grapeFetch('GET', '/api/knowledge', { query: { repo_key: a.repo_key } })
  },
  {
    name: 'grape_get_knowledge_detail',
    description: '查看指定知识库条目详情',
    inputSchema: {
      type: 'object',
      properties: { knowledge_id: { type: 'string' } },
      required: ['knowledge_id']
    },
    run: (a) => grapeFetch('GET', `/api/knowledge/${encodeURIComponent(a.knowledge_id)}`)
  },
  {
    name: 'grape_takeover_start',
    description: '接管当前运行中的云端流水线节点并返回上下文 bundle 与 tko_ 凭据',
    inputSchema: {
      type: 'object',
      properties: {
        owner: { type: 'string' },
        repo: { type: 'string' },
        issue_number: { type: 'string' },
        agent_type: { type: 'string' },
        platform: { type: 'string' }
      },
      required: ['owner', 'repo', 'issue_number', 'agent_type']
    },
    run: (a) => grapeFetch('POST', '/api/takeover/sessions', {
      authMode: 'user',
      body: { repo_key: rk(a), issue_id: String(a.issue_number).replace(/^#/, ''), agent_type: a.agent_type }
    })
  },
  {
    name: 'grape_takeover_status',
    description: '查询接管会话状态',
    inputSchema: {
      type: 'object',
      properties: { takeover_id: { type: 'string' }, repo_key: { type: 'string' }, issue_id: { type: 'string' } }
    },
    run: (a) => a.takeover_id
      ? grapeFetch('GET', `/api/takeover/sessions/${encodeURIComponent(a.takeover_id)}`)
      : grapeFetch('GET', '/api/takeover/sessions', { query: { repo_key: a.repo_key, issue_id: a.issue_id, status: 'active' } })
  },
  {
    name: 'grape_takeover_progress',
    description: '上报本地接管进展（需会话级 tko_ 或用户级凭据）',
    inputSchema: {
      type: 'object',
      properties: { takeover_id: { type: 'string' }, summary: { type: 'string' } },
      required: ['takeover_id', 'summary']
    },
    run: (a) => grapeFetch('POST', `/api/takeover/sessions/${encodeURIComponent(a.takeover_id)}/progress`, {
      authMode: 'session',
      body: { summary: a.summary, messages: [] }
    })
  },
  {
    name: 'grape_takeover_finish',
    description: '完成接管并按 A2A 流转下一节点（需用户级 grape_ 凭据，且必须先获用户确认）',
    inputSchema: {
      type: 'object',
      properties: {
        takeover_id: { type: 'string' },
        summary: { type: 'string' },
        evidence: { type: 'string' },
        handoff: { type: 'string' }
      },
      required: ['takeover_id', 'summary']
    },
    run: (a) => grapeFetch('POST', `/api/takeover/sessions/${encodeURIComponent(a.takeover_id)}/finish`, {
      authMode: 'user',
      body: { outcome: 'completed', summary: a.summary, evidence: a.evidence || '', handoff: a.handoff || 'a2a' }
    })
  },
  {
    name: 'grape_takeover_abort',
    description: '放弃接管并交回平台重派当前节点',
    inputSchema: {
      type: 'object',
      properties: { takeover_id: { type: 'string' }, reason: { type: 'string' }, redispatch: { type: 'boolean' } },
      required: ['takeover_id']
    },
    run: (a) => grapeFetch('POST', `/api/takeover/sessions/${encodeURIComponent(a.takeover_id)}/abort`, {
      authMode: 'user',
      body: { reason: a.reason || '', redispatch: a.redispatch !== false }
    })
  },
  {
    name: 'grape_list_pulls',
    description: '列出仓库 Pull Requests（接管会话内可用）',
    inputSchema: {
      type: 'object',
      properties: { owner: { type: 'string' }, repo: { type: 'string' }, state: { type: 'string' } },
      required: ['owner', 'repo']
    },
    run: (a) => grapeFetch('GET', `/api/git/${repoSeg(a.owner, a.repo)}/pulls`, {
      authMode: 'session',
      query: { state: a.state }
    })
  },
  {
    name: 'grape_get_issue_review_result',
    description: '查看指定 Issue 的 QA 评审结论与评审事件',
    inputSchema: {
      type: 'object',
      properties: { owner: { type: 'string' }, repo: { type: 'string' }, issue_number: { type: 'string' } },
      required: ['owner', 'repo', 'issue_number']
    },
    run: (a) => grapeFetch('GET', `/api/issues/${repoSeg(a.owner, a.repo)}/${encodeURIComponent(a.issue_number)}/review-result`)
  },
  {
    name: 'grape_list_project_templates',
    description: '列出可用的项目模板',
    inputSchema: { type: 'object', properties: {} },
    run: () => grapeFetch('GET', '/api/project-templates')
  },
  {
    name: 'grape_create_project',
    description: '基于模板创建新项目',
    inputSchema: {
      type: 'object',
      properties: { template_id: { type: 'string' }, name: { type: 'string' }, owner: { type: 'string' } },
      required: ['template_id', 'name']
    },
    run: (a) => grapeFetch('POST', '/api/projects/create', { body: { template_id: a.template_id, name: a.name, ...(a.owner ? { owner: a.owner } : {}) } })
  },
  {
    name: 'grape_list_runtime_credentials',
    description: '列出当前用户的运行时设备凭据（rta_）',
    inputSchema: { type: 'object', properties: {} },
    run: () => grapeFetch('GET', '/api/settings/runtime-credentials', { authMode: 'user' })
  },
  {
    name: 'grape_worker_status',
    description: '查询平台侧已注册的运行设备与在线状态',
    inputSchema: { type: 'object', properties: {} },
    run: () => grapeFetch('GET', '/api/settings/runtime-devices', { authMode: 'user' })
  }
]

const TOOL_MAP = new Map(TOOLS.map((t) => [t.name, t]))

const INSTRUCTIONS = `Grape DevOps 流水线工具（通过 Orca grape-orca MCP 提供）。
- 只触发、只观察、可推进；节点间 A2A 交接由服务端驱动。
- 建单、触发流水线、应用场景、确认完成（confirm-done）、正式交回接管（finish）等用户决策动作，须在对话中获得用户明确同意后再调用。
- 遇到 403 时区分通道边界：review-pass/review-reject 仅限会话级 tk_/tko_；confirm-done 与 takeover finish 仅限用户级 grape_。`

function sendRpc(msg) {
  process.stdout.write(`${JSON.stringify(msg)}\n`)
}

async function handleRpc(req) {
  const { id, method, params } = req
  if (method === 'notifications/initialized' || id === undefined) return
  try {
    if (method === 'initialize') {
      sendRpc({
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: params?.protocolVersion || '2024-11-05',
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: 'grape-orca', version: '0.1.0' },
          instructions: INSTRUCTIONS
        }
      })
      return
    }
    if (method === 'ping') {
      sendRpc({ jsonrpc: '2.0', id, result: {} })
      return
    }
    if (method === 'tools/list') {
      sendRpc({
        jsonrpc: '2.0',
        id,
        result: {
          tools: TOOLS.map(({ name, description, inputSchema }) => ({ name, description, inputSchema }))
        }
      })
      return
    }
    if (method === 'tools/call') {
      const name = String(params?.name || '')
      const tool = TOOL_MAP.get(name)
      if (!tool) {
        sendRpc({
          jsonrpc: '2.0',
          id,
          result: { content: [{ type: 'text', text: `未知工具: ${name}` }], isError: true }
        })
        return
      }
      try {
        const result = await tool.run(params?.arguments || {})
        sendRpc({
          jsonrpc: '2.0',
          id,
          result: {
            content: [{ type: 'text', text: JSON.stringify(result, null, 2).slice(0, 24_000) }]
          }
        })
      } catch (err) {
        sendRpc({
          jsonrpc: '2.0',
          id,
          result: {
            content: [{ type: 'text', text: err instanceof Error ? err.message : String(err) }],
            isError: true
          }
        })
      }
      return
    }
    sendRpc({
      jsonrpc: '2.0',
      id,
      error: { code: -32601, message: `Method not found: ${method}` }
    })
  } catch (err) {
    sendRpc({
      jsonrpc: '2.0',
      id,
      error: { code: -32603, message: err instanceof Error ? err.message : String(err) }
    })
  }
}

let buffer = ''
process.stdin.setEncoding('utf8')
process.stdin.on('data', (chunk) => {
  buffer += chunk
  while (true) {
    const nl = buffer.indexOf('\n')
    if (nl < 0) break
    const line = buffer.slice(0, nl).trim()
    buffer = buffer.slice(nl + 1)
    if (!line || line.startsWith('Content-Length:')) continue
    try {
      const parsed = JSON.parse(line)
      void handleRpc(parsed)
    } catch {
      // Ignore malformed lines cleanly.
    }
  }
})
