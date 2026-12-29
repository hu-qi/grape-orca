import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs'
import http from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { assert, describe, test } from 'orca/testing'
import { disposeAuthFiles, ensureAuthFile, writeAuthFileAt } from './auth-file'
import { WorkerCredentialBridge, bridgeDescriptorPath } from './bridge'
import { sendChatMessage } from './chat-api'
import { mergeEventPages, sliceEvents } from './event-page'
import { buildFeedbackRequest, normalizeFeedbackEnv, validateFeedbackInput } from './feedback'
import { grapeAppUrl, grapeIssueChatUrl, issueLinks, repoKeyFor, statusNumText } from './focus'
import { detectHostInfo } from './host-os'
import {
  isValidIssueNumber,
  isValidIssueSearchQ,
  normalizeIssueNumber,
  normalizeIssueSearchQ
} from './issue-number'
import {
  AUTO_START_THROTTLE_MS,
  classifyWorkerState,
  isWorkerCommand,
  parseEnvText,
  serverUrlMismatch,
  shouldAutoStartWorker,
  type LocalWorkerFacts
} from './local-runtime'
import { escapeHtml, renderMarkdownSafe } from './panel-markdown'
import { createInitialPanelState } from './panel-state'
import { renderPanelHtml } from './panel-views'
import { derivePipelineView, projectSceneNodes } from './pipeline-model'
import { buildReposDiagnostics, redactSensitiveText, summarizeViewer } from './repo-diagnostics'
import {
  evaluateRedispatchGuard,
  localizeTakeoverCwd,
  safeScriptPath,
  writeTakeoverScripts
} from './takeover'
import {
  buildCreateIssuePayload,
  buildDispatchPrompt,
  extractCreatedIssueNumber,
  validateCreateIssueInput,
  validateHandoffInput
} from './task-view'
import { buildVersionGateSnapshot, decideGate, parseVersion } from './version-gate'
import { decideOnboard, runOnboardTransaction } from './worker-onboard'

function makeLocalFacts(overrides: Partial<LocalWorkerFacts> = {}): LocalWorkerFacts {
  return {
    installed: true,
    running: true,
    deviceName: 'orca-macbook',
    serverUrl: 'https://grape.example.com',
    version: '0.1.0',
    tokenPresent: true,
    installDir: '/tmp/grape-worker',
    envFile: '/tmp/grape-worker/runtime.env',
    source: 'runtime-env',
    readError: '',
    processes: [{ pid: 1001, command: 'grape worker run' }],
    probe: {
      method: 'ps',
      command: 'ps',
      timeoutMs: 5000,
      ok: true,
      status: 0,
      error: '',
      stderrLines: [],
      matched: []
    },
    probeFailed: false,
    heartbeatIntervalSec: 30,
    ...overrides
  }
}

describe('issue-number & search validation', () => {
  test('normalizes integer and alphanumeric issue numbers', () => {
    assert.equal(normalizeIssueNumber('#42'), '42')
    assert.equal(normalizeIssueNumber(123), '123')
    assert.equal(normalizeIssueNumber('I9A2B'), 'I9A2B')
    assert.equal(normalizeIssueNumber('#I9A2B'), 'I9A2B')
    assert.equal(normalizeIssueNumber('0'), '')
    assert.equal(normalizeIssueNumber(-5), '')
    assert.equal(isValidIssueNumber('abc'), true)
    assert.equal(isValidIssueNumber('bad/slug'), false)
  })

  test('validates search queries and blocks CLI flag smuggling', () => {
    assert.equal(normalizeIssueSearchQ('  hello  '), 'hello')
    assert.equal(isValidIssueSearchQ('登录超时'), true)
    assert.equal(isValidIssueSearchQ('--exec=bad'), false)
    assert.equal(isValidIssueSearchQ('line\u0000break'), false)
    assert.equal(isValidIssueSearchQ('a'.repeat(65)), false)
  })
})

describe('focus & URL builders', () => {
  test('builds Grape app, chat, and VCS links cleanly', () => {
    assert.equal(
      grapeAppUrl('https://www.grapedev.cn/', {
        view: 'pipe',
        owner: 'grape-dev',
        repo: 'grape-cli',
        number: '88'
      }),
      'https://www.grapedev.cn/app/grape-dev/grape-cli/#pipe/88'
    )
    assert.equal(
      grapeIssueChatUrl('https://www.grapedev.cn', 'acme', 'web', '15', 'github:acme/web'),
      'https://www.grapedev.cn/app/acme/web/#chat/issue%3A15%3Agithub%3Aacme%2Fweb'
    )
    assert.equal(repoKeyFor('github', 'acme/web'), 'github:acme/web')
    assert.equal(statusNumText(2), '已完成')
    const links = issueLinks('gitcode:acme/demo', '7', { grapeBaseUrl: 'https://www.grapedev.cn' })
    assert.match(links.grape, /#pipe\/7$/)
    assert.match(links.issue, /gitcode\.com\/acme\/demo\/issues\/7$/)
  })
})

describe('pipeline-model & event paging', () => {
  test('projects scene nodes and derives pipeline view with active & outside nodes', () => {
    const sceneNodes = projectSceneNodes({
      nodes: [
        { id: 'n1', tag: 'clarify', next: 'n2' },
        { id: 'n2', tag: 'coding', next: 'n3' },
        { id: 'n3', tag: 'review', next: 'done' }
      ]
    })
    const view = derivePipelineView({
      sceneNodes,
      sceneName: '标准研发流水线',
      fields: { currentStage: 'coding', status: 'active' },
      segments: [
        { tag: 'clarify', eventType: 'issue_created', status: 'completed', duration: 12.5, seq: 1, order: 1 },
        { tag: 'coding', eventType: 'plan_ready', status: 'active', seq: 2, order: 2 },
        { tag: 'triage', eventType: 'ad_hoc', status: 'failed', seq: 3, order: 3 },
        { tag: 'triage', eventType: 'ad_hoc', status: 'failed', seq: 4, order: 4 }
      ]
    })
    assert.equal(view.total, 4)
    assert.equal(view.done, 1)
    assert.equal(view.scene, '标准研发流水线')
    assert.equal(view.nodes.find((n) => n.tag === 'coding')?.status, 1)
    assert.equal(view.nodes[view.nodes.length - 1]?.outsideScene, true)
    assert.equal(view.nodes[view.nodes.length - 1]?.retries, 1)
  })

  test('slices and deduplicates paginated events by seq', () => {
    const p1 = sliceEvents([{ seq: 1 }, { seq: 2 }, { seq: 3 }], { limit: 2, offset: 0 })
    assert.equal(p1.items.length, 2)
    assert.equal(p1.meta.hasMore, true)
    const merged = mergeEventPages([{ seq: 3 }, { seq: 1 }], [{ seq: 2 }, { seq: 1 }])
    assert.deepEqual(
      merged.map((m) => m.seq),
      [1, 2, 3]
    )
  })
})

describe('repo-diagnostics & secret redaction', () => {
  test('redacts tokens and sensitive headers', () => {
    const raw =
      'Authorization: Bearer grape_abc123XYZ token=rta_secret9876 api_key="tk_hidden001" end'
    const clean = redactSensitiveText(raw)
    assert.equal(clean.includes('grape_abc123XYZ'), false)
    assert.equal(clean.includes('rta_secret9876'), false)
    assert.equal(clean.includes('tk_hidden001'), false)
  })

  test('builds empty repo diagnostics with viewer org summary', () => {
    const viewer = summarizeViewer(
      { username: 'huqi', managed_repos: [{ name: 'a', is_admin: true }] },
      [{ name: 'grape-dev', role: 'owner', is_personal: false }]
    )
    const diag = buildReposDiagnostics({ repos: [], total: 0, org_id: 0 }, { viewer })
    assert.equal(diag.rawCount, 0)
    assert.match(diag.orgIdText, /0/)
    assert.match(diag.viewerText, /huqi/)
    assert.ok(diag.rendered.includes('可能原因'))
  })
})

describe('task-view, version-gate & feedback', () => {
  test('validates issue creation, extracts numbers, and validates handoff', () => {
    assert.equal(validateCreateIssueInput({ owner: '../bad', repo: 'r', title: 't' }).ok, false)
    const valid = validateCreateIssueInput({
      owner: 'grape-dev',
      repo: 'grape-orca',
      title: 'Fix auth',
      platform: 'gitcode',
      sceneId: 'default_scene'
    })
    assert.equal(valid.ok, true)
    if (valid.ok) {
      assert.deepEqual(buildCreateIssuePayload(valid.value), {
        repo_key: 'gitcode:grape-dev/grape-orca',
        title: 'Fix auth',
        scene_id: 'default_scene'
      })
    }
    assert.equal(extractCreatedIssueNumber({ issue_number: '#91' }), '91')
    assert.equal(validateHandoffInput({ id: 0, target_scene_id: 's1' }).ok, false)
    assert.equal(validateHandoffInput({ id: 12, target_scene_id: '../bad' }).ok, false)
    assert.deepEqual(validateHandoffInput({ id: 12, target_scene_id: 's2' }), {
      ok: true,
      value: { id: 12, target_scene_id: 's2' }
    })
    const prompt = buildDispatchPrompt(
      {
        repoKey: 'gitcode:a/b',
        number: '9',
        title: 'Bug',
        status: 'active',
        stage: 'coding',
        sceneName: '标准',
        description: 'Details'
      },
      'Run unit tests.'
    )
    assert.match(prompt, /a\/b#9: Bug/)
    assert.match(prompt, /Run unit tests\./)
  })

  test('computes version gate levels without failing closed on bad semver', () => {
    assert.deepEqual(parseVersion('v1.2.3-beta'), [1, 2, 3])
    assert.equal(parseVersion('invalid'), null)
    assert.equal(decideGate({ installed: '0.1.0', recommendMin: '0.2.0', requiredMin: '0.0.5' }).level, 'recommend')
    assert.equal(decideGate({ installed: '0.1.0', requiredMin: '0.2.0' }).level, 'required')
    assert.equal(decideGate({ installed: 'invalid', requiredMin: '9.9.9' }).level, 'ok')
    const snap = buildVersionGateSnapshot({
      installed: '0.1.0',
      data: { services: { 'grape-orca': { recommend_min_version: '0.2.0', required_min_version: '0.0.1' } } }
    })
    assert.equal(snap.level, 'recommend')
  })

  test('validates and builds feedback payload', () => {
    assert.equal(validateFeedbackInput({ type: 'bogus', title: 'a', description: 'b' }).ok, false)
    const ok = validateFeedbackInput({ type: 'bug', title: 'Crash on open', description: 'Repro steps' })
    assert.equal(ok.ok, true)
    if (ok.ok) {
      const env = normalizeFeedbackEnv({
        pluginVersion: '0.1.0',
        orcaVersion: '1.4.325',
        os: 'darwin arm64',
        now: 1700000000000
      })
      const req = buildFeedbackRequest(ok.value, env)
      assert.match(String(req.title), /^\[反馈\] Crash on open$/)
      assert.match(String(req.description), /Orca/)
      assert.equal(req.feedback_kind, 'orca-plugin')
      assert.equal(req.repo_key, 'github:hu-qi/grape-orca')
    }
  })
})

describe('auth-file & bridge', () => {
  test('writes ephemeral 0700/0600 GRAPE_AUTH_FILE and cleans up previous files on rotation', () => {
    const base = mkdtempSync(join(tmpdir(), 'grape-auth-test-'))
    try {
      const f1 = ensureAuthFile('grape_tok_one', base)
      assert.ok(existsSync(f1))
      assert.equal(readFileSync(f1, 'utf8'), 'grape_tok_one')
      if (process.platform !== 'win32') {
        assert.equal(statSync(f1).mode & 0o777, 0o600)
      }
      const f2 = ensureAuthFile('grape_tok_two', base)
      assert.notEqual(f1, f2)
      assert.equal(existsSync(f1), false)
      assert.equal(readFileSync(f2, 'utf8'), 'grape_tok_two')
      const explicit = writeAuthFileAt(join(base, 'sub', 'tok'), 'grape_custom')
      assert.equal(readFileSync(explicit.file, 'utf8'), 'grape_custom')
      disposeAuthFiles()
      assert.equal(existsSync(f2), false)
    } finally {
      disposeAuthFiles()
      rmSync(base, { recursive: true, force: true })
    }
  })

  test('WorkerCredentialBridge serves authenticated requests and cleans descriptor on stop', async () => {
    const home = mkdtempSync(join(tmpdir(), 'grape-bridge-test-'))
    const descPath = bridgeDescriptorPath({ GRAPE_HOME: home }, home)
    const bridge = new WorkerCredentialBridge(() => ({
      baseUrl: 'https://grape.example.com',
      token: 'grape_bridge_tok'
    }))
    try {
      const desc = await bridge.start(descPath)
      assert.ok(existsSync(descPath))
      const getRes = (headers: Record<string, string>, reqPath = '/credentials') =>
        new Promise<{ status: number; body: string }>((resolve, reject) => {
          const opts =
            desc.transport === 'unix'
              ? { socketPath: desc.socketPath, path: reqPath, method: 'GET', headers }
              : { host: '127.0.0.1', port: desc.port, path: reqPath, method: 'GET', headers }
          const req = http.request(opts, (res) => {
            let body = ''
            res.on('data', (c) => {
              body += c
            })
            res.on('end', () => resolve({ status: res.statusCode ?? 0, body }))
          })
          req.on('error', reject)
          req.end()
        })

      const denied = await getRes({ authorization: 'Bearer wrong' })
      assert.equal(denied.status, 403)
      const ok = await getRes({ authorization: `Bearer ${desc.secret}` })
      assert.equal(ok.status, 200)
      const parsed = JSON.parse(ok.body) as { ok: boolean; baseUrl: string; token: string }
      assert.equal(parsed.token, 'grape_bridge_tok')
      assert.equal(parsed.baseUrl, 'https://grape.example.com')

      await bridge.stop()
      assert.equal(existsSync(descPath), false)
    } finally {
      await bridge.stop()
      rmSync(home, { recursive: true, force: true })
    }
  })
})

describe('takeover helpers', () => {
  test('localizes cwds, blocks path traversal in scripts, and writes takeover scripts cleanly', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'grape-takeover-test-'))
    try {
      const loc = localizeTakeoverCwd({
        remoteCwd: '/srv/grape-workspaces/acme/demo/issue-1',
        repo: 'acme/demo',
        issueNumber: '1',
        agentType: 'coding',
        root: join(tmp, 'ws'),
        platform: 'linux',
        exists: () => false
      })
      assert.equal(loc.source, 'mapped')
      assert.match(loc.cwd, /ws\/acme\/demo\/issue-1$/)

      assert.throws(() => safeScriptPath(tmp, '../escape.sh'), /路径分隔符|越出/)
      assert.throws(() => safeScriptPath(tmp, 'sub/run.sh'), /路径分隔符/)

      const host = detectHostInfo()
      const res = writeTakeoverScripts(
        tmp,
        [{ name: 'start', filename: 'takeover.sh', ext: '.sh', mode: '0700', content: 'cd "{{CWD}}"' }],
        host
      )
      assert.equal(res[0]?.ok, true)
      assert.ok(readFileSync(join(tmp, 'takeover.sh'), 'utf8').includes(tmp))

      const guard = evaluateRedispatchGuard({
        event: { issue_id: '#12' },
        sessions: [{ id: 'tk-1', agent_type: 'coding', username: 'huqi', issue_id: '12' }]
      })
      assert.equal(guard.blocked, true)
      assert.match(guard.message, /接管/)
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  })
})

describe('local-runtime & worker-onboard', () => {
  test('parses runtime.env, detects server mismatch, and classifies all 12 worker states', () => {
    const parsed = parseEnvText(
      `# comment\nexport GRAPE_SERVER_URL="https://a.example.com/"\nGRAPE_DEVICE_NAME='orca-box'\n`
    )
    assert.equal(parsed.GRAPE_SERVER_URL, 'https://a.example.com/')
    assert.equal(parsed.GRAPE_DEVICE_NAME, 'orca-box')
    assert.equal(serverUrlMismatch('https://a.example.com/', 'https://a.example.com'), false)
    assert.equal(serverUrlMismatch('https://a.example.com', 'https://b.example.com'), true)
    assert.equal(isWorkerCommand('python3 -m src.runtime.agent --device orca-box'), true)
    assert.equal(isWorkerCommand('python -m grape.server'), false)

    const now = 1_700_000_000_000
    const recentIso = new Date(now - 10_000).toISOString()

    assert.equal(classifyWorkerState({ local: makeLocalFacts({ readError: 'EACCES' }), now }).state, 'read-error')
    assert.equal(
      classifyWorkerState({
        local: makeLocalFacts({ deviceName: 'box-a' }),
        server: { device_name: 'box-b', health: 'online', last_seen_at: recentIso },
        now
      }).state,
      'identity-mismatch'
    )
    assert.equal(
      classifyWorkerState({
        local: makeLocalFacts({ running: true, probeFailed: false }),
        server: { device_name: 'orca-macbook', health: 'online', last_seen_at: recentIso },
        now
      }).state,
      'online'
    )
    assert.equal(
      classifyWorkerState({
        local: makeLocalFacts({ running: false, processes: [], probeFailed: true }),
        server: { device_name: 'orca-macbook', health: 'online', last_seen_at: recentIso },
        now
      }).state,
      'server-online-probe-failed'
    )
    assert.equal(
      classifyWorkerState({
        local: makeLocalFacts({ running: false, processes: [] }),
        server: { device_name: 'orca-macbook', health: 'online', last_seen_at: recentIso },
        now
      }).state,
      'server-online-no-local-process'
    )
    assert.equal(
      classifyWorkerState({
        local: makeLocalFacts({ running: false, processes: [] }),
        cred: { id: 1, status: 'revoked' },
        now
      }).state,
      'credential-inactive'
    )
    assert.equal(
      classifyWorkerState({
        local: makeLocalFacts({ installed: false, running: false, processes: [] }),
        now
      }).state,
      'not-installed'
    )
    assert.equal(classifyWorkerState({ local: makeLocalFacts({ running: true }), now }).state, 'started-waiting-heartbeat')
    assert.equal(
      classifyWorkerState({
        local: makeLocalFacts({ running: false, processes: [], probeFailed: true }),
        now
      }).state,
      'probe-failed'
    )
    assert.equal(
      classifyWorkerState({
        local: makeLocalFacts({ running: false, processes: [] }),
        throttle: { blocked: 'user-stopped', lastStartAt: null },
        now
      }).state,
      'autostart-blocked'
    )
    assert.equal(
      classifyWorkerState({
        local: makeLocalFacts({ running: false, processes: [] }),
        throttle: { blocked: null, lastStartAt: now - 10_000 },
        now
      }).state,
      'autostart-throttled'
    )
    assert.equal(
      classifyWorkerState({
        local: makeLocalFacts({ running: false, processes: [] }),
        throttle: { blocked: null, lastStartAt: now - AUTO_START_THROTTLE_MS - 1 },
        now
      }).state,
      'installed-stopped'
    )
    assert.equal(
      shouldAutoStartWorker({ key: `k-${now}`, installed: true, running: false, now }).start,
      true
    )
    assert.equal(
      shouldAutoStartWorker({ key: `k-${now}`, installed: true, running: false, now: now + 1000 }).reason,
      'throttled'
    )
  })

  test('decideOnboard detects server mismatch & runOnboardTransaction rolls back on install failure', async () => {
    const decision = decideOnboard(
      makeLocalFacts({ serverUrl: 'https://old.example.com' }),
      {},
      { baseUrl: 'https://new.example.com' }
    )
    assert.equal(decision.action, 'server-mismatch')

    const revoked: number[] = []
    await assert.rejects(
      runOnboardTransaction({
        deviceName: 'orca-box',
        mint: async () => ({ id: 77, token: 'rta_abc', name: 'orca-box' }),
        install: async () => {
          throw new Error('install exploded')
        },
        verify: async () => 'online',
        revoke: async (id) => {
          revoked.push(id)
        }
      }),
      /install exploded/
    )
    assert.deepEqual(revoked, [77])
  })
})

describe('panel markdown & HTML rendering', () => {
  test('escapes XSS payloads and renders safe inline markup and all 4 tabs', () => {
    assert.equal(escapeHtml('<script>alert(1)</script>'), '&lt;script&gt;alert(1)&lt;/script&gt;')
    const md = renderMarkdownSafe('Hi <img onerror=alert(1)> [bad](javascript:alert(1)) [chat_img:https://x.test/a.png]')
    assert.equal(md.includes('<script'), false)
    assert.equal(md.includes('<a'), false)
    assert.equal(md.includes('href='), false)
    assert.match(md, /<img src="https:\/\/x\.test\/a\.png"/)

    const state = createInitialPanelState()
    for (const tab of ['live', 'browse', 'chat', 'machine'] as const) {
      state.tab = tab
      const html = renderPanelHtml(state)
      assert.ok(html.includes('g-seg'))
      if (tab === 'chat') assert.ok(html.includes('data-act="chat-create"'))
    }
    state.gate = {
      level: 'required',
      installed: '0.1.0',
      recommendMin: '0.2.0',
      requiredMin: '0.2.0',
      stale: false,
      upgradeHint: 'orca plugin update local.grape-orca'
    }
    assert.match(renderPanelHtml(state), /需要升级/)
  })
})

describe('chat-api submit error handling', () => {
  test('surfaces backend status=error / error text instead of missing task_id', async () => {
    const fakeFetch = (async () =>
      new Response(
        JSON.stringify({
          status: 'error',
          error: '⚠️ 目标引擎当前不可认领任务，请稍后重试或到 Agent Runtimes 页检查引擎状态'
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )) as typeof fetch

    await assert.rejects(
      sendChatMessage({ baseUrl: 'https://grape.example.com', token: 'grape_tok' }, 'conv-1', 'hello', {
        fetchImpl: fakeFetch
      }),
      /目标引擎当前不可认领任务/
    )
  })
})
