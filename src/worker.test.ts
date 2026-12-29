import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, assert, beforeEach, describe, mockHost, mountWorker, test } from 'orca/testing'
import { disposeAuthFiles } from './auth-file'
import * as workerMod from './worker'

let tempGrapeHome = ''
let prevGrapeHome: string | undefined

interface MockFetchRoute {
  method: string
  path: string
  handler: (url: URL, init?: RequestInit) => Response | Promise<Response>
}

function createFetchMock(routes: MockFetchRoute[], calls: Array<{ method: string; url: string; body?: string }>) {
  return (async (input: string | URL | Request, init?: RequestInit) => {
    const rawUrl = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
    const url = new URL(rawUrl)
    const method = (init?.method || 'GET').toUpperCase()
    const bodyText = typeof init?.body === 'string' ? init.body : undefined
    calls.push({ method, url: `${url.pathname}${url.search}`, body: bodyText })
    for (const r of routes) {
      if (r.method === method && url.pathname === r.path) {
        return r.handler(url, init)
      }
    }
    return new Response(JSON.stringify({ ok: false, message: `unmocked ${method} ${url.pathname}` }), {
      status: 404,
      headers: { 'content-type': 'application/json' }
    })
  }) as typeof fetch
}

const jsonRes = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json' }
  })

describe('grape-orca worker integration', () => {
  beforeEach(() => {
    prevGrapeHome = process.env.GRAPE_HOME
    tempGrapeHome = mkdtempSync(join(tmpdir(), 'grape-worker-test-'))
    process.env.GRAPE_HOME = tempGrapeHome
  })

  afterEach(() => {
    workerMod.useFetchForTests(undefined)
    disposeAuthFiles()
    if (prevGrapeHome === undefined) delete process.env.GRAPE_HOME
    else process.env.GRAPE_HOME = prevGrapeHome
    if (tempGrapeHome) rmSync(tempGrapeHome, { recursive: true, force: true })
  })

  test('connection save validates against API, updates secrets & injects GRAPE_AUTH_FILE only on local launches', async () => {
    const httpCalls: Array<{ method: string; url: string; body?: string }> = []
    workerMod.useFetchForTests(
      createFetchMock(
        [
          {
            method: 'GET',
            path: '/api/repos/managed',
            handler: () => jsonRes({ repos: [{ repo_key: 'gitcode:acme/demo', role: 'admin' }], total: 1 })
          },
          {
            method: 'GET',
            path: '/api/version-gate',
            handler: () =>
              jsonRes({ services: { 'grape-orca': { recommend_min_version: '0.3.0', required_min_version: '0.0.1' } } })
          }
        ],
        httpCalls
      )
    )

    const host = mockHost({
      results: {
        'workspace.list': {
          workspaces: [
            { id: 'ws-local', kind: 'worktree', name: 'main', projectId: 'p1', path: '/Users/dev/demo', branch: 'main', hostId: 'local' },
            { id: 'ws-ssh', kind: 'worktree', name: 'ssh-ws', projectId: 'p2', path: '/remote/demo', branch: 'main', hostId: 'ssh:box' },
            { id: 'ws-wsl', kind: 'worktree', name: 'wsl-ws', projectId: 'p3', path: '\\\\wsl.localhost\\Ubuntu\\home\\demo', branch: 'main', hostId: 'local' }
          ],
          truncated: false
        },
        'project.list': {
          projects: [{ id: 'p1', name: 'demo', kind: 'git', hostId: 'local', path: '/Users/dev/demo' }],
          truncated: false
        },
        'workspace.readContext': null
      }
    })

    const w = await mountWorker(workerMod, { host })
    try {
      const conn = await w.request('grape.connection.save', {
        baseUrl: 'https://grape.example.com/',
        token: 'grape_secret_tok_001'
      })
      assert.equal(conn.reachable, true)
      assert.equal(conn.hasToken, true)
      assert.equal(host.data().secrets['grape-token'], 'grape_secret_tok_001')

      // Local launch receives GRAPE_BASE_URL, GRAPE_SERVER_URL, and readable 0600 GRAPE_AUTH_FILE.
      const localDecision = await w.hooks.fire('agent.launch.before', {
        agent: 'claude',
        workspaceId: 'ws-local',
        workspaceKind: 'worktree',
        command: 'claude',
        env: { FOO: 'bar' }
      })
      assert.equal(localDecision.kind, 'continue')
      if (localDecision.kind === 'continue') {
        assert.equal(localDecision.event.env.GRAPE_BASE_URL, 'https://grape.example.com')
        assert.equal(localDecision.event.env.GRAPE_SERVER_URL, 'https://grape.example.com')
        const authPath = localDecision.event.env.GRAPE_AUTH_FILE
        assert.ok(authPath && existsSync(authPath))
        assert.equal(readFileSync(authPath, 'utf8'), 'grape_secret_tok_001')
      }

      // Existing task-scoped GRAPE_SESSION_TOKEN must not be overwritten.
      const taskDecision = await w.hooks.fire('agent.launch.before', {
        agent: 'claude',
        workspaceId: 'ws-local',
        workspaceKind: 'worktree',
        command: 'claude',
        env: { GRAPE_SESSION_TOKEN: 'task_scoped_tok' }
      })
      assert.equal(taskDecision.kind, 'continue')
      if (taskDecision.kind === 'continue') {
        assert.equal(taskDecision.event.env.GRAPE_AUTH_FILE, undefined)
        assert.equal(taskDecision.event.env.GRAPE_SESSION_TOKEN, 'task_scoped_tok')
      }

      // SSH & WSL workspaces must never receive local host GRAPE_AUTH_FILE paths.
      for (const remoteId of ['ws-ssh', 'ws-wsl']) {
        const d = await w.hooks.fire('agent.launch.before', {
          agent: 'claude',
          workspaceId: remoteId,
          workspaceKind: 'worktree',
          command: 'claude',
          env: {}
        })
        assert.equal(d.kind, 'continue')
        if (d.kind === 'continue') {
          assert.equal(d.event.env.GRAPE_AUTH_FILE, undefined)
        }
      }

      const gate = await w.request('grape.versionGate.get', { force: true })
      assert.equal(gate.level, 'recommend')
      assert.equal(w.refusals.length, 0)
    } finally {
      await w.deactivate()
    }
  })

  test('pins, batch dispatch cap, and once-only agent.status.changed write-back loop', async () => {
    const statusUpdates: unknown[] = []
    const clarifies: unknown[] = []

    workerMod.useFetchForTests(
      createFetchMock(
        [
          {
            method: 'GET',
            path: '/api/repos/managed',
            handler: () => jsonRes({ repos: [{ repo_key: 'gitcode:acme/app', role: 'admin' }], total: 1 })
          },
          {
            method: 'GET',
            path: '/api/issues/acme/app/10/pipeline',
            handler: () =>
              jsonRes({
                status: 'active',
                stage: 'coding',
                scene_id: 'sc1',
                title: 'Fix login redirect',
                segments: [{ tag: 'coding', event_type: 'issue_created', status: 'active', seq: 1 }]
              })
          },
          {
            method: 'GET',
            path: '/api/scenes/sc1',
            handler: () => jsonRes({ name: '标准', nodes: [{ id: 'n1', tag: 'coding', next: 'done' }] })
          },
          {
            method: 'PUT',
            path: '/api/issues/101/status',
            handler: async (_url, init) => {
              statusUpdates.push(JSON.parse(String(init?.body || '{}')))
              return jsonRes({ ok: true })
            }
          },
          {
            method: 'POST',
            path: '/api/issues/101/clarify',
            handler: async (_url, init) => {
              clarifies.push(JSON.parse(String(init?.body || '{}')))
              return jsonRes({ ok: true })
            }
          }
        ],
        []
      )
    )

    let wsCounter = 0
    const host = mockHost({
      secrets: { 'grape-token': 'grape_tok' },
      settings: { baseUrl: 'https://grape.example.com', maxBatch: 2, autoWriteBack: true, writeBackStatus: 'pending_review' },
      results: {
        'project.list': {
          projects: [{ id: 'proj-1', name: 'app', kind: 'git', hostId: 'local', path: '/Users/dev/app' }],
          truncated: false
        },
        'workspace.list': { workspaces: [], truncated: false },
        'workspace.readContext': null,
        'workspace.create': () => {
          wsCounter += 1
          return { workspaceId: `ws-${wsCounter}`, terminalId: `term-${wsCounter}` }
        },
        'terminal.create': () => ({ terminalId: `term-${wsCounter}` }),
        'terminal.sendText': { accepted: true },
        'agent.launch': () => ({ terminalId: `term-${wsCounter}` })
      }
    })

    const w = await mountWorker(workerMod, { host })
    try {
      const added = await w.request('grape.pins.add', {
        platform: 'gitcode',
        owner: 'acme',
        repo: 'app',
        number: '10',
        title: 'Fix login redirect'
      })
      assert.equal(added.pins.length, 1)
      assert.equal(added.pins[0]?.view?.nodes.find((n) => n.tag === 'coding')?.status, 1)

      const batch = await w.request('grape.dispatch.batch', {
        projectId: 'proj-1',
        issues: [
          { repoKey: 'gitcode:acme/app', number: '101', issueId: 101, title: 'One' },
          { repoKey: 'gitcode:acme/app', number: '102', issueId: 102, title: 'Two' },
          { repoKey: 'gitcode:acme/app', number: '103', issueId: 103, title: 'Three' }
        ]
      })
      assert.equal(batch.dispatched.length, 2)
      assert.equal(batch.failed.length, 1)
      assert.match(batch.failed[0]?.error || '', /上限/)

      // Completing terminal term-1 triggers automatic once-only write-back.
      await w.emit('agent.status.changed', {
        workspaceId: 'ws-1',
        paneKey: 'pane-1',
        terminalId: 'term-1',
        state: 'done',
        receivedAt: Date.now(),
        mainAgent: { state: 'done', outcome: 'success', stateStartedAt: Date.now() - 1000 }
      })
      assert.equal(statusUpdates.length, 1)
      assert.equal(clarifies.length, 1)

      // Firing done a second time must NOT write back again.
      await w.emit('agent.status.changed', {
        workspaceId: 'ws-1',
        paneKey: 'pane-1',
        terminalId: 'term-1',
        state: 'done',
        receivedAt: Date.now(),
        mainAgent: { state: 'done', outcome: 'success', stateStartedAt: Date.now() - 500 }
      })
      assert.equal(statusUpdates.length, 1)
      assert.equal(clarifies.length, 1)

      const workerCheck = await w.request('grape.worker.check')
      assert.ok(workerCheck.classification.state)
      assert.deepEqual(w.refusals, [])
    } finally {
      await w.deactivate()
    }
  })

  test('validates feedback input and lists repos safely', async () => {
    workerMod.useFetchForTests(
      createFetchMock(
        [
          {
            method: 'GET',
            path: '/api/repos/managed',
            handler: () => jsonRes({ repos: [], total: 0, org_id: 0 })
          },
          {
            method: 'GET',
            path: '/api/auth/profile',
            handler: () => jsonRes({ username: 'huqi', managed_repos: [] })
          },
          {
            method: 'GET',
            path: '/api/orgs',
            handler: () => jsonRes({ orgs: [{ name: 'grape-dev', role: 'owner', is_personal: false }] })
          },
          {
            method: 'POST',
            path: '/api/feedback',
            handler: () => jsonRes({ id: 'fb-9', status: 'open', message: 'created' })
          },
          {
            method: 'GET',
            path: '/api/chat/config',
            handler: () =>
              jsonRes({
                bound: true,
                selectedEngine: { runtime_id: 2, name: 'eng-2', display_name: 'eng-2', status: 'online', healthy: true, disabled: false, scope: 'global' },
                _backends: [
                  { runtime_id: 1, name: 'eng-1', display_name: 'eng-1', status: 'online', healthy: false, disabled: false, scope: 'global' },
                  { runtime_id: 2, name: 'eng-2', display_name: 'eng-2', status: 'online', healthy: true, disabled: false, scope: 'global' }
                ]
              })
          },
          {
            method: 'PUT',
            path: '/api/chat/config',
            handler: () => jsonRes({ ok: true })
          },
          {
            method: 'POST',
            path: '/api/chat/conversations',
            handler: async (_url, init) => {
              const body = JSON.parse(String(init?.body || '{}')) as { repo_key?: string }
              return jsonRes({ conversation_id: body.repo_key ? `conv-${body.repo_key}` : 'conv-general' })
            }
          }
        ],
        []
      )
    )

    const host = mockHost({
      secrets: { 'grape-token': 'grape_tok' },
      settings: { baseUrl: 'https://grape.example.com' },
      results: { 'workspace.list': { workspaces: [], truncated: false } }
    })
    const w = await mountWorker(workerMod, { host })
    try {
      const reposRes = await w.request('grape.repos.list', { force: true })
      assert.equal(reposRes.repos.length, 0)
      assert.match(reposRes.diagnostics.viewerText, /huqi/)

      const cfg = await w.request('grape.chat.config')
      assert.equal(cfg.backends[0]?.runtimeId, 2)
      const switched = await w.request('grape.chat.setEngine', { runtimeId: 2 })
      assert.equal(switched.selected?.runtimeId, 2)

      const genConv = await w.request('grape.chat.create', {})
      assert.equal(genConv.conversationId, 'conv-general')
      const repoConv = await w.request('grape.chat.create', { repoKey: 'gitcode:acme/demo' })
      assert.equal(repoConv.conversationId, 'conv-gitcode:acme/demo')

      const refreshMsg = await w.command('grape.refresh')
      assert.match(String(refreshMsg), /^Grape refreshed \(0 pinned/)
      const checkMsg = await w.command('grape.worker.check')
      assert.match(String(checkMsg), /:/)

      await assert.rejects(
        w.request('grape.feedback.submit', { type: 'bug', title: '', description: 'x' }),
        /标题/
      )
      const fb = await w.request('grape.feedback.submit', {
        type: 'feature',
        title: 'Support shortcut',
        description: 'Need shortcut'
      })
      assert.equal(fb.ok, true)
      assert.equal(fb.id, 'fb-9')
      assert.equal(w.refusals.length, 0)
    } finally {
      await w.deactivate()
    }
  })

  test('dispatch.focused defaults to atomcode -y and falls back to Orca agent.launch on failure', async () => {
    workerMod.useFetchForTests(createFetchMock([], []))

    let terminalCmd = ''
    let terminalText = ''
    let fallbackAgent = ''
    let shouldFailTerminal = false

    const host = mockHost({
      secrets: { 'grape-token': 'grape_tok' },
      settings: { baseUrl: 'https://grape.example.com' },
      results: {
        'workspace.readContext': {
          workspaceId: 'ws-focused',
          branch: 'main',
          displayName: 'app-main',
          terminals: []
        },
        'terminal.create': (params: unknown) => {
          if (shouldFailTerminal) throw new Error('terminal unavailable')
          const p = params as { command?: string }
          terminalCmd = p.command || ''
          return { terminalId: 'term-atomcode-1' }
        },
        'terminal.read': () => ({ lines: ['AtomCode ready > '], truncated: false }),
        'terminal.sendText': (params: unknown) => {
          const p = params as { text?: string }
          terminalText = p.text || ''
          return { accepted: true }
        },
        'agent.launch': (params: unknown) => {
          const p = params as { agent?: string }
          fallbackAgent = p.agent || ''
          return { terminalId: 'term-orca-fallback' }
        }
      }
    })

    const w = await mountWorker(workerMod, { host })
    try {
      const first = await w.request('grape.dispatch.one', {
        repoKey: 'gitcode:acme/app',
        number: '42',
        issueId: 42,
        title: 'Test atomcode default'
      })
      // If atomcode binary is on host, terminal.create runs `atomcode -y`; otherwise it falls back cleanly to claude.
      if (first.record.terminalId === 'term-atomcode-1') {
        assert.equal(first.record.agent, 'atomcode -y')
        assert.match(terminalCmd, /GRAPE_BASE_URL='https:\/\/grape\.example\.com'/)
        assert.match(terminalCmd, /GRAPE_AUTH_FILE=/)
        assert.match(terminalCmd, /atomcode -y$/)
        assert.match(terminalText, /#42/)
      } else {
        assert.equal(first.record.agent, 'claude')
        assert.equal(fallbackAgent, 'claude')
      }

      shouldFailTerminal = true
      const second = await w.request('grape.dispatch.one', {
        repoKey: 'gitcode:acme/app',
        number: '43',
        issueId: 43,
        title: 'Test Orca fallback'
      })
      assert.equal(second.record.terminalId, 'term-orca-fallback')
      assert.equal(second.record.agent, 'claude')
      assert.equal(fallbackAgent, 'claude')
    } finally {
      await w.deactivate()
    }
  })

  test('writeBack still posts clarify comment when PUT /status returns 403', async () => {
    const clarifies: string[] = []
    workerMod.useFetchForTests(
      createFetchMock(
        [
          {
            method: 'PUT',
            path: '/api/issues/57640/status',
            handler: () => jsonRes({ code: 403, message: '无权操作该需求' }, 403)
          },
          {
            method: 'POST',
            path: '/api/issues/57640/clarify',
            handler: async (_url, init) => {
              const body = JSON.parse(String(init?.body || '{}')) as { message?: string }
              clarifies.push(body.message || '')
              return jsonRes({ ok: true })
            }
          }
        ],
        []
      )
    )

    const host = mockHost({
      secrets: { 'grape-token': 'grape_tok' },
      settings: { baseUrl: 'https://grape.example.com', writeBackStatus: 'pending_review' },
      results: {
        'workspace.readContext': {
          workspaceId: 'ws-focused',
          branch: 'main',
          displayName: 'app-main',
          terminals: []
        },
        'agent.launch': () => ({ terminalId: 'term-403-test' })
      }
    })

    const w = await mountWorker(workerMod, { host })
    try {
      await w.request('grape.dispatch.one', {
        repoKey: 'gitcode:acme/app',
        number: '57640',
        issueId: 57640,
        title: 'Issue owned by another user',
        agent: 'claude'
      })
      const wb = await w.request('grape.dispatch.writeBack', { issueKey: 'gitcode:acme/app#57640' })
      assert.equal(wb.commentPosted, true)
      assert.equal(wb.status, '')
      assert.match(wb.error || '', /无权操作该需求/)
      assert.equal(clarifies.length, 1)
      assert.match(clarifies[0] || '', /finished gitcode:acme\/app#57640/)
    } finally {
      await w.deactivate()
    }
  })
})
