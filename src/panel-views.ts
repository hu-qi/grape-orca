import { platformLabel, statusNumText } from './focus'
import { escapeHtml, renderMarkdownSafe } from './panel-markdown'
import type { PanelState } from './panel-state'
import type { GrapeFocusNode, PipelineView, RepoIssueItem, RepoSummary, TakeoverSessionItem } from './protocol'

type IconName =
  | 'search'
  | 'refresh'
  | 'close'
  | 'chev-left'
  | 'chev-right'
  | 'chev-down'
  | 'plus'
  | 'arrow-up'
  | 'arrow-down'
  | 'external'
  | 'sparkles'
  | 'image'
  | 'stop'
  | 'send'
  | 'pin'
  | 'layers'

const ICON_PATHS: Record<IconName, string> = {
  search: '<circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" />',
  refresh: '<path d="M21 12a9 9 0 1 1-2.64-6.36" /><path d="M21 3v6h-6" />',
  close: '<path d="M18 6 6 18" /><path d="m6 6 12 12" />',
  'chev-left': '<path d="m15 18-6-6 6-6" />',
  'chev-right': '<path d="m9 18 6-6-6-6" />',
  'chev-down': '<path d="m6 9 6 6 6-6" />',
  plus: '<path d="M12 5v14" /><path d="M5 12h14" />',
  'arrow-up': '<path d="M12 19V5" /><path d="m5 12 7-7 7 7" />',
  'arrow-down': '<path d="M12 5v14" /><path d="m19 12-7 7-7-7" />',
  external: '<path d="M14 4h6v6" /><path d="M10 14 20 4" /><path d="M19 13v5a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h5" />',
  sparkles: '<path d="M12 3l1.8 4.2L18 9l-4.2 1.8L12 15l-1.8-4.2L6 9l4.2-1.8Z" /><path d="M19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9Z" />',
  image: '<rect x="3" y="3" width="18" height="18" rx="4" /><circle cx="8.5" cy="8.5" r="1.5" /><path d="m21 15-5-5L5 21" />',
  stop: '<rect x="5" y="5" width="14" height="14" rx="3" fill="currentColor" stroke="none" />',
  send: '<path d="M12 19V5" /><path d="m5 12 7-7 7 7" />',
  pin: '<path d="M12 17v5" /><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z" />',
  layers: '<path d="m12 2 9 5-9 5-9-5 9-5Z" /><path d="m3 12 9 5 9-5" /><path d="m3 17 9 5 9-5" />'
}

function icon(name: IconName, size = 13): string {
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON_PATHS[name]}</svg>`
}

function selectWrap(selectHtml: string, style = ''): string {
  return `<span class="g-select-wrap"${style ? ` style="${style}"` : ''}>${selectHtml}<span class="g-select-chev">${icon('chev-down', 12)}</span></span>`
}

function tagClassForStatus(status: string): string {
  const s = status.toLowerCase()
  if (['completed', 'done', 'success', 'online', 'written-back'].includes(s)) return 'g-tag-ok'
  if (['failed', 'error', 'read-error', 'credential-inactive', 'identity-mismatch', 'probe-failed'].includes(s)) {
    return 'g-tag-err'
  }
  if (['pending_review', 'awaiting_input', 'cancelled', 'canceled', 'warning', 'installed-stopped', 'autostart-throttled'].includes(s)) {
    return 'g-tag-warn'
  }
  if (['active', 'processing', 'running', 'in_progress', 'takeover'].includes(s)) return 'g-tag-info'
  return ''
}

function statusToneForString(status: string): 'ok' | 'err' | 'warn' | 'info' | '' {
  const s = status.toLowerCase()
  if (['completed', 'done', 'success', 'online', 'written-back'].includes(s)) return 'ok'
  if (['failed', 'error', 'read-error', 'credential-inactive', 'identity-mismatch', 'probe-failed'].includes(s)) return 'err'
  if (['pending_review', 'awaiting_input', 'cancelled', 'canceled', 'warning', 'installed-stopped', 'autostart-throttled'].includes(s)) return 'warn'
  if (['active', 'processing', 'running', 'in_progress', 'takeover'].includes(s)) return 'info'
  return ''
}

function dotClassForNum(code: number): string {
  if (code === 2) return 'g-dot-ok'
  if (code === 3) return 'g-dot-err'
  if (code === 4 || code === 6) return 'g-dot-warn'
  if (code === 1) return 'g-dot-info'
  return ''
}

function statusTextClassForNum(code: number): string {
  if (code === 2) return 'g-status-ok'
  if (code === 3) return 'g-status-err'
  if (code === 4 || code === 6) return 'g-status-warn'
  if (code === 1) return 'g-status-info'
  return ''
}

function fmtDur(sec?: number): string {
  if (sec === undefined || sec === null || !Number.isFinite(sec)) return ''
  if (sec < 60) return `${sec.toFixed(1)}s`
  return `${Math.floor(sec / 60)}m${Math.round(sec % 60)}s`
}

function fmtRelTime(msOrIso: number | string | null | undefined): string {
  if (msOrIso === null || msOrIso === undefined || msOrIso === '') return ''
  const ms = typeof msOrIso === 'number' ? msOrIso : Date.parse(String(msOrIso))
  if (!Number.isFinite(ms)) return String(msOrIso)
  const diff = Date.now() - ms
  if (diff < 60_000) return '刚刚'
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} 分钟前`
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)} 小时前`
  return `${Math.floor(diff / 86_400_000)} 天前`
}

function renderNodeChain(
  view: PipelineView,
  ctx: { platform: string; owner: string; repo: string; issueNumber: string; activeAgent?: string }
): string {
  if (!view.nodes.length) return '<div class="g-caption">暂无流水线节点</div>'
  const steps = view.nodes
    .map((n: GrapeFocusNode) => {
      const isTakeover = n.status === 1
      const isActiveTakeover = Boolean(ctx.activeAgent && n.tag.toLowerCase() === ctx.activeAgent.toLowerCase())
      const canRedispatch = (n.status === 3 || n.status === 4) && typeof n.seq === 'number'
      const meta = [statusNumText(n.status), fmtDur(n.dur), n.retries ? `重试${n.retries}` : '']
        .filter(Boolean)
        .join(' · ')
      const titleTip = [n.ev, n.seq ? `seq ${n.seq}` : '', n.actor ? `@${n.actor}` : '', n.outsideScene ? '场景外' : '']
        .filter(Boolean)
        .join(' · ')
      return `
      <div class="g-step g-step-${n.status}" title="${escapeHtml(titleTip || meta)}">
        <div class="g-step-bar"></div>
        <div class="g-step-tag">
          <span class="g-dot ${dotClassForNum(n.status)}" style="width:6px;height:6px"></span>
          <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escapeHtml(n.tag.toUpperCase())}</span>
        </div>
        <div class="g-step-meta">${escapeHtml(meta || ' ')}</div>
        ${
          isTakeover && !isActiveTakeover
            ? `<button class="g-btn g-btn-xs g-btn-tinted" style="height:20px;font-size:10.5px;align-self:flex-start;margin-top:1px" data-act="takeover-start" data-platform="${escapeHtml(ctx.platform)}" data-owner="${escapeHtml(ctx.owner)}" data-repo="${escapeHtml(ctx.repo)}" data-issue="${escapeHtml(ctx.issueNumber)}" data-agent="${escapeHtml(n.tag)}">接管</button>`
            : isActiveTakeover
              ? '<span class="g-status-text g-status-info" style="font-size:10.5px">接管中</span>'
              : ''
        }
        ${
          canRedispatch
            ? `<button class="g-btn g-btn-xs" style="height:20px;font-size:10.5px;align-self:flex-start;margin-top:1px" data-act="redispatch" data-seq="${n.seq}">重派</button>`
            : ''
        }
      </div>`
    })
    .join('')
  return `<div class="g-stepper">${steps}</div>`
}

function renderLocalTakeoverBanner(state: PanelState): string {
  const lt = state.localTakeover
  if (!lt) return ''
  return `
  <div class="g-card" style="border-color: var(--g-accent-border); background: var(--g-accent-bg);">
    <div class="g-row-between g-wrap">
      <div class="g-row">
        <span class="g-dot g-dot-info"></span>
        <span class="g-title">${escapeHtml(lt.repo)} #${escapeHtml(lt.issueNumber)} · ${escapeHtml(lt.agentType)}</span>
      </div>
      <span class="g-mono g-caption">${escapeHtml(lt.takeoverId)}</span>
    </div>
    <div class="g-caption">工作区：<span class="g-mono">${escapeHtml(lt.workspaceCwd)}</span></div>
    ${lt.degraded && lt.notice ? `<div class="g-callout g-callout-warn">${escapeHtml(lt.notice)}</div>` : ''}
    ${lt.launchError ? `<div class="g-callout g-callout-warn">启动 Agent 提示：${escapeHtml(lt.launchError)}</div>` : ''}
    <div class="g-row g-wrap">
      ${
        lt.workspaceId
          ? `<button class="g-btn g-btn-xs g-btn-primary" data-act="takeover-focus" data-ws="${escapeHtml(lt.workspaceId)}" data-term="${escapeHtml(lt.terminalId)}">打开 Orca 会话</button>`
          : ''
      }
      <button class="g-btn g-btn-xs" data-act="takeover-copy-prompt">复制 Prompt</button>
      <button class="g-btn g-btn-xs" data-act="takeover-req-finish" data-tid="${escapeHtml(lt.takeoverId)}">申请完成</button>
      <button class="g-btn g-btn-xs g-btn-primary" data-act="takeover-finish" data-tid="${escapeHtml(lt.takeoverId)}" data-cwd="${escapeHtml(lt.workspaceCwd)}">确认完成 · 下一节点</button>
      <button class="g-btn g-btn-xs g-btn-danger" data-act="takeover-abort" data-tid="${escapeHtml(lt.takeoverId)}" data-cwd="${escapeHtml(lt.workspaceCwd)}">放弃</button>
    </div>
  </div>`
}

function renderBatchTray(state: PanelState): string {
  if (!state.batchQueue.length) return ''
  const projects = state.targets?.projects ?? []
  const options = projects
    .map(
      (p) =>
        `<option value="${escapeHtml(p.id)}" ${p.id === state.batchProjectId ? 'selected' : ''}>${escapeHtml(p.name)}</option>`
    )
    .join('')
  const agents = ['atomcode -y', 'atomcode', 'claude', 'codex', 'gemini', 'cursor', 'qwen-code', 'opencode', 'dsh']
    .map((a) => `<option value="${a}" ${a === state.batchAgent ? 'selected' : ''}>${a}</option>`)
    .join('')
  return `
  <div class="g-card">
    <div class="g-row-between">
      <span class="g-title">批量派发队列（${state.batchQueue.length}）</span>
      <button class="g-btn g-btn-xs g-btn-ghost" data-act="batch-clear">清空</button>
    </div>
    <div class="g-caption">${state.batchQueue.map((i) => `#${escapeHtml(i.number)}`).join(' · ')}</div>
    <div class="g-row g-wrap">
      ${selectWrap(
        `<select class="g-select" data-bind="batchProjectId">
          ${projects.length ? options : '<option value="">无可用 Git 项目</option>'}
        </select>`,
        'flex:1;min-width:130px'
      )}
      <button class="g-icon-btn" data-act="targets-refresh" title="刷新项目列表" aria-label="刷新项目列表">${icon('refresh', 13)}</button>
      ${selectWrap(`<select class="g-select" data-bind="batchAgent">${agents}</select>`, 'width:128px')}
      <button class="g-btn g-btn-primary" data-act="batch-run" ${projects.length ? '' : 'disabled'}>启动 ${state.batchQueue.length} 个 Worktree</button>
    </div>
  </div>`
}

function renderDispatches(state: PanelState): string {
  if (!state.dispatches.length) return ''
  const rows = state.dispatches
    .map((r) => {
      const tone = statusToneForString(r.state)
      return `
      <div class="g-group-row g-group-row-static">
        <div class="g-row-between g-wrap">
          <div class="g-row" style="min-width:0;flex:1">
            <span class="g-dot ${tone ? `g-dot-${tone}` : ''}"></span>
            <span class="g-title" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">#${escapeHtml(r.number)} ${escapeHtml(r.title)}</span>
          </div>
          ${
            r.state !== 'written-back'
              ? `<button class="g-btn g-btn-xs g-btn-tinted" data-act="dispatch-writeback" data-key="${escapeHtml(r.issueKey)}">回写 Grape</button>`
              : `<span class="g-caption">已回写</span>`
          }
        </div>
        <div class="g-caption">${escapeHtml(r.agent)} · ${escapeHtml(r.workspaceName)}${r.writeBackError ? ` · ${escapeHtml(r.writeBackError)}` : ''}</div>
      </div>`
    })
    .join('')
  return `
  <details${state.dispatchesOpen ? ' open' : ''}>
    <summary class="g-section-head" data-act="dispatches-toggle" style="text-transform:none">Orca 派发记录（${state.dispatches.length}）</summary>
    <div class="g-group" style="margin-top:6px">${rows}</div>
  </details>`
}

function renderLiveTab(state: PanelState): string {
  const cards = state.pins
    .map((pin, idx) => {
      const view = pin.view
      const takeovers = state.activeTakeovers[pin.key] ?? []
      const activeAgent = takeovers[0]?.agentType || ''
      const handoff = state.handoffTargetByIssue[pin.key]
      const statusText = view ? `${view.overallDetail} · ${view.done}/${view.total}` : '同步中'
      return `
      <div class="g-card">
        <div class="g-row-between">
          <div class="g-row" style="min-width:0;flex:1">
            <span class="g-title" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escapeHtml(pin.owner)}/${escapeHtml(pin.repo)} <span class="g-mono">#${escapeHtml(pin.number)}</span></span>
          </div>
          <div class="g-row" style="gap:2px;flex-shrink:0">
            ${
              view
                ? `<span class="g-status-text ${statusTextClassForNum(view.overallCode)}" style="margin-right:4px">
                    <span class="g-dot ${dotClassForNum(view.overallCode)}"></span>
                    <span>${escapeHtml(statusText)}</span>
                  </span>`
                : ''
            }
            ${idx > 0 ? `<button class="g-icon-btn" data-act="pin-move" data-key="${escapeHtml(pin.key)}" data-delta="-1" title="上移" aria-label="上移">${icon('arrow-up', 12)}</button>` : ''}
            ${idx < state.pins.length - 1 ? `<button class="g-icon-btn" data-act="pin-move" data-key="${escapeHtml(pin.key)}" data-delta="1" title="下移" aria-label="下移">${icon('arrow-down', 12)}</button>` : ''}
            <button class="g-icon-btn" data-act="pin-refresh-one" data-key="${escapeHtml(pin.key)}" title="刷新" aria-label="刷新">${icon('refresh', 12)}</button>
            <button class="g-icon-btn" data-act="pin-remove" data-key="${escapeHtml(pin.key)}" title="移除" aria-label="移除">${icon('close', 12)}</button>
          </div>
        </div>
        ${
          pin.title || view?.scene
            ? `<div class="g-col" style="gap:2px">
                ${pin.title ? `<div style="font-weight:500;font-size:12.5px">${escapeHtml(pin.title)}</div>` : ''}
                <div class="g-caption">${[platformLabel(pin.platform), view?.scene, view?.sceneUnknown ? '场景未知' : ''].filter(Boolean).join(' · ')}</div>
              </div>`
            : ''
        }
        ${pin.error ? `<div class="g-callout g-callout-err">${escapeHtml(pin.error)}</div>` : ''}
        ${view ? renderNodeChain(view, { platform: pin.platform, owner: pin.owner, repo: pin.repo, issueNumber: pin.number, activeAgent }) : '<div class="g-caption">加载流水线节点…</div>'}
        ${
          takeovers.length
            ? `<div class="g-callout g-callout-info">接管中：${takeovers.map((t: TakeoverSessionItem) => `${escapeHtml(t.agentType)} @${escapeHtml(t.username || 'user')}`).join('；')}</div>`
            : ''
        }
        <div class="g-row-between g-wrap" style="padding-top:4px;border-top:1px solid var(--g-hairline)">
          <div class="g-row g-wrap" style="gap:2px">
            <button class="g-btn g-btn-xs g-btn-tinted" data-act="issue-chat" data-repo-key="${escapeHtml(pin.platform)}:${escapeHtml(pin.owner)}/${escapeHtml(pin.repo)}" data-issue="${escapeHtml(pin.number)}">对话</button>
            <button class="g-btn g-btn-xs g-btn-ghost" data-act="pin-open-detail" data-platform="${escapeHtml(pin.platform)}" data-owner="${escapeHtml(pin.owner)}" data-repo="${escapeHtml(pin.repo)}" data-issue="${escapeHtml(pin.number)}">详情</button>
            <button class="g-btn g-btn-xs g-btn-ghost" data-act="pin-confirm-done" data-platform="${escapeHtml(pin.platform)}" data-owner="${escapeHtml(pin.owner)}" data-repo="${escapeHtml(pin.repo)}" data-issue="${escapeHtml(pin.number)}">完成</button>
            <button class="g-btn g-btn-xs g-btn-ghost" data-act="pin-handoff-open" data-key="${escapeHtml(pin.key)}" data-platform="${escapeHtml(pin.platform)}" data-owner="${escapeHtml(pin.owner)}" data-repo="${escapeHtml(pin.repo)}" data-issue="${escapeHtml(pin.number)}">移交</button>
            <button class="g-btn g-btn-xs g-btn-ghost" data-act="pin-copy-open" data-platform="${escapeHtml(pin.platform)}" data-owner="${escapeHtml(pin.owner)}" data-repo="${escapeHtml(pin.repo)}" data-issue="${escapeHtml(pin.number)}">复制</button>
            ${pin.url ? `<button class="g-icon-btn" data-open-url="${escapeHtml(pin.url)}" title="在浏览器中打开" aria-label="打开网页">${icon('external', 12)}</button>` : ''}
          </div>
          <button class="g-btn g-btn-xs g-btn-primary" data-act="pin-dispatch-here" data-platform="${escapeHtml(pin.platform)}" data-owner="${escapeHtml(pin.owner)}" data-repo="${escapeHtml(pin.repo)}" data-issue="${escapeHtml(pin.number)}">派发到工作区</button>
        </div>
        ${
          handoff
            ? `<div class="g-row g-wrap" style="padding-top:6px;border-top:1px solid var(--g-hairline)">
                ${
                  handoff.loading
                    ? '<span class="g-caption">加载可移交流水线…</span>'
                    : handoff.targets.length
                      ? `${selectWrap(
                          `<select class="g-select" data-act="handoff-select" data-key="${escapeHtml(pin.key)}">
                            ${handoff.targets
                              .map(
                                (t) =>
                                  `<option value="${escapeHtml(t.id)}" ${t.id === handoff.selected ? 'selected' : ''} ${t.isCurrent ? 'disabled' : ''}>${escapeHtml(t.displayName)}${t.isCurrent ? '（当前）' : ''}</option>`
                              )
                              .join('')}
                          </select>`,
                          'flex:1'
                        )}
                        <button class="g-btn g-btn-xs g-btn-primary" data-act="pin-handoff-submit" data-key="${escapeHtml(pin.key)}" data-platform="${escapeHtml(pin.platform)}" data-owner="${escapeHtml(pin.owner)}" data-repo="${escapeHtml(pin.repo)}" data-issue="${escapeHtml(pin.number)}">移交</button>
                        <button class="g-btn g-btn-xs g-btn-ghost" data-act="pin-handoff-close" data-key="${escapeHtml(pin.key)}">取消</button>`
                      : '<span class="g-caption">没有可移交的目标流水线</span>'
                }
              </div>`
            : ''
        }
      </div>`
    })
    .join('')

  return `
  ${renderLocalTakeoverBanner(state)}
  <div class="g-row">
    <div class="g-search-wrap">
      <span class="g-search-icon">${icon('pin', 13)}</span>
      <input class="g-input" placeholder="输入 owner/repo#123 回车 Pin…" value="${escapeHtml(state.pinInput)}" data-bind="pinInput" data-enter-act="pin-add-input" />
    </div>
    <button class="g-btn g-btn-primary" data-act="pin-add-input">Pin</button>
    <button class="g-icon-btn" data-act="pins-refresh" ${state.pinsLoading ? 'disabled' : ''} title="刷新全部" aria-label="刷新全部">${icon('refresh', 14)}</button>
  </div>
  ${renderBatchTray(state)}
  ${
    cards
      ? `<div class="g-col" style="gap:10px">${cards}</div>
         <div class="g-caption" style="text-align:center;opacity:0.75">已钉住 ${state.pins.length}/10 个需求 · 每 20 秒自动同步</div>`
      : `<div class="g-empty">
          <div class="g-empty-icon">${icon('layers', 18)}</div>
          <div class="g-title">暂无观察中的需求</div>
          <div class="g-caption" style="max-width:260px">在上方输入 owner/repo#123 钉住需求，或从托管仓库中挑选。</div>
          <button class="g-btn g-btn-xs g-btn-tinted g-btn-pill" style="margin-top:4px" data-act="tab" data-tab="browse">
            <span>去浏览仓库</span>${icon('chev-right', 12)}
          </button>
        </div>`
  }
  ${renderDispatches(state)}
  `
}

function renderBrowseRoot(state: PanelState): string {
  const res = state.reposResult
  const repos = res?.repos ?? []
  const q = state.repoFilter.trim().toLowerCase()
  const filtered = q
    ? repos.filter((r) => r.fullName.toLowerCase().includes(q) || r.platform.toLowerCase().includes(q))
    : repos

  const groups = new Map<string, RepoSummary[]>()
  for (const plat of ['gitcode', 'github']) groups.set(plat, [])
  for (const r of filtered) {
    const p = r.platform || 'gitcode'
    if (!groups.has(p)) groups.set(p, [])
    groups.get(p)!.push(r)
  }

  let content = ''
  if (state.reposLoading && repos.length === 0) {
    content = '<div class="g-empty"><div class="g-caption">正在加载托管仓库…</div></div>'
  } else if (repos.length === 0 && res) {
    const d = res.diagnostics
    content = `
    <div class="g-col">
      <div class="g-row-between">
        <span class="g-title">未获取到已托管仓库</span>
        <button class="g-btn g-btn-xs" data-act="copy-repos-diag">复制诊断</button>
      </div>
      <div class="g-caption">可能原因：${d.reasons.map(escapeHtml).join('；')}</div>
      <div class="g-kv-group">
        <div class="g-kv-row"><span class="g-kv-k">当前账号</span><span class="g-kv-v">${escapeHtml(d.viewerText)}</span></div>
        <div class="g-kv-row"><span class="g-kv-k">组织角色</span><span class="g-kv-v">${escapeHtml(d.viewerOrgsText)}</span></div>
        <div class="g-kv-row"><span class="g-kv-k">托管权限</span><span class="g-kv-v">${escapeHtml(d.viewerReposText)}</span></div>
      </div>
    </div>`
  } else {
    content = [...groups.entries()]
      .filter(([plat, list]) => plat === 'gitcode' || plat === 'github' || list.length > 0)
      .map(([plat, list]) => {
        const collapsed = state.collapsedPlatforms[plat] === true
        const items = collapsed
          ? ''
          : list.length
            ? `<div class="g-group">${list
                .map(
                  (r) => `
                <div class="g-group-row" data-act="repo-open" data-key="${escapeHtml(r.repoKey)}">
                  <div class="g-row-between">
                    <span class="g-title">${escapeHtml(r.fullName)}</span>
                    <div class="g-row" style="gap:6px">
                      <span class="g-caption">${escapeHtml(r.role || 'member')}</span>
                      <span style="color:var(--orca-muted-foreground);opacity:0.55;display:inline-flex">${icon('chev-right', 13)}</span>
                    </div>
                  </div>
                  <div class="g-row g-caption">
                    <span class="g-mono">${escapeHtml(r.branch || '-')}</span>
                    <span>·</span>
                    <span class="g-row" style="gap:4px">
                      <span class="g-dot ${r.webhookOk ? 'g-dot-ok' : 'g-dot-warn'}" style="width:6px;height:6px"></span>
                      <span>${r.webhookOk ? 'Webhook 正常' : 'Webhook 未就绪'}</span>
                    </span>
                  </div>
                </div>`
                )
                .join('')}</div>`
            : '<div class="g-caption" style="padding:2px 4px">该平台暂无托管仓库</div>'
        return `
        <div class="g-col" style="gap:6px">
          <div class="g-section-head" data-act="platform-toggle" data-platform="${escapeHtml(plat)}">
            <span class="g-row" style="gap:4px">${icon(collapsed ? 'chev-right' : 'chev-down', 11)}<span>${escapeHtml(platformLabel(plat))} · ${list.length}</span></span>
          </div>
          ${items}
        </div>`
      })
      .join('')
  }

  return `
  <div class="g-row">
    <div class="g-search-wrap">
      <span class="g-search-icon">${icon('search', 13)}</span>
      <input class="g-input" placeholder="过滤仓库名或平台…" value="${escapeHtml(state.repoFilter)}" data-bind="repoFilter" />
    </div>
    <button class="g-icon-btn" data-act="repos-refresh" ${state.reposLoading ? 'disabled' : ''} title="刷新仓库" aria-label="刷新仓库">${icon('refresh', 14)}</button>
  </div>
  ${content}
  `
}

function renderBrowseIssueList(state: PanelState): string {
  const repo = state.selectedRepo!
  const dash = state.dashboard
  const statuses = ['', 'active', 'processing', 'pending_review', 'awaiting_input', 'completed', 'failed', 'cancelled']
  const statusChips = statuses
    .map((s) => {
      const label = s || '全部'
      return `<button class="g-chip ${state.issueStatusFilter === s ? 'active' : ''}" data-act="issue-status-chip" data-status="${escapeHtml(s)}">${escapeHtml(label)}</button>`
    })
    .join('')

  const createBox = state.createFormOpen
    ? `
    <div class="g-card">
      <div class="g-row-between">
        <span class="g-title">创建新需求 · ${escapeHtml(repo.fullName)}</span>
        <button class="g-icon-btn" data-act="create-close" aria-label="关闭">${icon('close', 14)}</button>
      </div>
      <input class="g-input" placeholder="标题（必填，≤200字）" value="${escapeHtml(state.createTitle)}" data-bind="createTitle" />
      <textarea class="g-textarea" rows="3" placeholder="需求描述（可选）" data-bind="createDesc">${escapeHtml(state.createDesc)}</textarea>
      ${
        state.createScenes.length
          ? selectWrap(
              `<select class="g-select" data-bind="createSceneId">
                <option value="">默认流水线</option>
                ${state.createScenes
                  .map(
                    (s) =>
                      `<option value="${escapeHtml(s.id)}" ${s.id === state.createSceneId ? 'selected' : ''}>${escapeHtml(s.displayName)}${s.workBranch ? ` · ${escapeHtml(s.workBranch)}` : ''}</option>`
                  )
                  .join('')}
              </select>`
            )
          : ''
      }
      ${state.createError ? `<div class="g-callout g-callout-err">${escapeHtml(state.createError)}</div>` : ''}
      <div class="g-row">
        <button class="g-btn g-btn-primary" data-act="create-submit" data-mode="create" ${state.createSubmitting ? 'disabled' : ''}>${state.createSubmitting ? '提交中…' : '创建'}</button>
        <button class="g-btn g-btn-tinted" data-act="create-submit" data-mode="takeover" ${state.createSubmitting ? 'disabled' : ''}>创建并接管</button>
      </div>
    </div>`
    : ''

  const rows = state.repoIssues
    .map((it: RepoIssueItem) => {
      const inBatch = state.batchQueue.some((b) => b.repoKey === it.repoKey && b.number === it.number)
      const tone = statusToneForString(it.status)
      return `
      <div class="g-group-row" data-act="issue-open" data-number="${escapeHtml(it.number)}">
        <div class="g-row-between">
          <span class="g-title" style="min-width:0;flex:1">#${escapeHtml(it.number)} ${escapeHtml(it.title)}</span>
          <span class="g-status-text ${tone ? `g-status-${tone}` : ''}">
            <span class="g-dot ${tone ? `g-dot-${tone}` : ''}" style="width:6px;height:6px"></span>
            <span>${escapeHtml(it.status)}</span>
          </span>
        </div>
        <div class="g-row-between g-caption">
          <span>${[it.stage ? `阶段 ${it.stage}` : '', it.sceneName, it.assignee ? `@${it.assignee}` : '', it.latestEvent ? `seq ${it.latestEvent.seq}` : ''].filter(Boolean).join(' · ') || ' '}</span>
          <div class="g-row" style="gap:3px">
            <button class="g-btn g-btn-xs g-btn-ghost" data-act="issue-pin-quick" data-number="${escapeHtml(it.number)}">Pin</button>
            <button class="g-btn g-btn-xs ${inBatch ? 'g-btn-tinted' : 'g-btn-ghost'}" data-act="issue-batch-toggle" data-number="${escapeHtml(it.number)}">${inBatch ? '已选批量' : '+ 批量'}</button>
          </div>
        </div>
      </div>`
    })
    .join('')

  return `
  <div class="g-row-between g-wrap">
    <div class="g-row" style="min-width:0">
      <button class="g-btn g-btn-xs g-btn-ghost" data-act="browse-back">${icon('chev-left', 13)}<span>仓库</span></button>
      <span class="g-title" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escapeHtml(repo.fullName)}</span>
    </div>
    <div class="g-row">
      <button class="g-btn g-btn-xs ${state.dashboardOpen ? 'g-btn-tinted' : 'g-btn-ghost'}" data-act="dash-toggle">概览</button>
      <button class="g-btn g-btn-xs g-btn-primary" data-act="create-open">${icon('plus', 12)}<span>创建</span></button>
      <button class="g-icon-btn" data-act="repo-issues-refresh" title="刷新" aria-label="刷新">${icon('refresh', 13)}</button>
    </div>
  </div>
  ${
    state.dashboardOpen && dash
      ? `<div class="g-col" style="gap:6px">
          <div class="g-stat-grid">
            <div class="g-stat"><span class="g-caption">Issues</span><span class="g-stat-val">${dash.metrics.totalIssues}</span></div>
            <div class="g-stat"><span class="g-caption">本周事件</span><span class="g-stat-val">${dash.metrics.eventsWeek}</span></div>
            <div class="g-stat"><span class="g-caption">活跃 / 失败</span><span class="g-stat-val">${dash.metrics.activeAgents} / ${dash.metrics.failedEvents}</span></div>
          </div>
          <div class="g-caption">默认流水线：${escapeHtml(dash.devScene || '-')} (${escapeHtml(dash.workBranch || '-')}) · 排队 ${dash.metrics.pendingEvents}</div>
        </div>`
      : ''
  }
  ${createBox}
  <div class="g-row">
    <div class="g-search-wrap">
      <span class="g-search-icon">${icon('search', 13)}</span>
      <input class="g-input" placeholder="搜索编号或标题（回车搜索）" value="${escapeHtml(state.issueQ)}" data-bind="issueQ" data-enter-act="issue-search" />
    </div>
    <button class="g-btn" data-act="issue-search">搜索</button>
  </div>
  <div class="g-chip-row">${statusChips}</div>
  ${
    state.repoIssuesLoading
      ? '<div class="g-empty"><div class="g-caption">加载 Issue 列表中…</div></div>'
      : rows
        ? `<div class="g-group">${rows}</div>`
        : '<div class="g-empty"><div class="g-caption">当前筛选下没有 Issue</div></div>'
  }
  ${
    state.issueHasMore
      ? `<button class="g-btn" style="align-self:center" data-act="issue-next-page">加载下一页</button>`
      : ''
  }
  ${renderBatchTray(state)}
  `
}

function renderBrowseDetail(state: PanelState): string {
  const d = state.browseDetail!
  const it = d.issue
  const activeAgent = d.takeovers[0]?.agentType || ''
  const itTone = statusToneForString(it.status)
  const eventsHtml = d.events
    .map((ev) => {
      const evTone = statusToneForString(ev.status)
      return `
      <div class="g-timeline-item">
        <span class="g-timeline-dot" style="${evTone ? `background:var(--g-${evTone})` : ''}"></span>
        <div class="g-col" style="gap:2px;min-width:0;flex:1">
          <div class="g-row g-wrap">
            <span class="g-mono">#${ev.seq}</span>
            <span class="g-status-text ${evTone ? `g-status-${evTone}` : ''}">${escapeHtml(ev.agent || ev.eventType || 'event')} · ${escapeHtml(ev.status || '-')}</span>
            ${ev.duration !== undefined ? `<span class="g-caption">${fmtDur(ev.duration)}</span>` : ''}
          </div>
          ${ev.title ? `<div class="g-caption">${escapeHtml(ev.title)}</div>` : ''}
        </div>
        <span class="g-caption" style="white-space:nowrap">${escapeHtml(fmtRelTime(ev.createdAt))}</span>
      </div>`
    })
    .join('')

  return `
  <div class="g-row-between g-wrap">
    <div class="g-row">
      <button class="g-btn g-btn-xs g-btn-ghost" data-act="browse-detail-back">${icon('chev-left', 13)}<span>列表</span></button>
      <span class="g-title">${escapeHtml(it.owner)}/${escapeHtml(it.repo)} <span class="g-mono">#${escapeHtml(it.number)}</span></span>
    </div>
    <button class="g-icon-btn" data-act="browse-detail-refresh" title="刷新" aria-label="刷新">${icon('refresh', 13)}</button>
  </div>
  <div class="g-card">
    <div class="g-row-between g-wrap">
      <span class="g-title" style="flex:1;min-width:0">${escapeHtml(it.title)}</span>
      <span class="g-status-text ${itTone ? `g-status-${itTone}` : ''}">
        <span class="g-dot ${itTone ? `g-dot-${itTone}` : ''}"></span>
        <span>${escapeHtml(it.status)}</span>
      </span>
    </div>
    ${it.description ? `<div class="g-caption" style="white-space:pre-wrap">${escapeHtml(it.description)}</div>` : ''}
    ${
      d.pipeline
        ? renderNodeChain(d.pipeline, {
            platform: it.platform,
            owner: it.owner,
            repo: it.repo,
            issueNumber: it.number,
            activeAgent
          })
        : '<div class="g-caption">加载流水线节点中…</div>'
    }
    <div class="g-row-between g-wrap" style="padding-top:4px;border-top:1px solid var(--g-hairline)">
      <div class="g-row g-wrap" style="gap:3px">
        <button class="g-btn g-btn-xs g-btn-tinted" data-act="issue-chat" data-repo-key="${escapeHtml(it.repoKey)}" data-issue="${escapeHtml(it.number)}">对话</button>
        <button class="g-btn g-btn-xs g-btn-ghost" data-act="issue-pin-quick" data-number="${escapeHtml(it.number)}">Pin</button>
        ${d.task?.id ? `<button class="g-btn g-btn-xs g-btn-ghost" data-act="detail-confirm-done" data-id="${d.task.id}">确认完成</button>` : ''}
        ${d.links?.grape ? `<button class="g-btn g-btn-xs g-btn-ghost" data-open-url="${escapeHtml(d.links.grape)}">Grape</button>` : ''}
        ${d.links?.issue ? `<button class="g-btn g-btn-xs g-btn-ghost" data-open-url="${escapeHtml(d.links.issue)}">Issue</button>` : ''}
        ${d.links?.repo ? `<button class="g-btn g-btn-xs g-btn-ghost" data-open-url="${escapeHtml(d.links.repo)}">仓库</button>` : ''}
      </div>
      <button class="g-btn g-btn-xs g-btn-primary" data-act="browse-detail-dispatch">派发到工作区</button>
    </div>
  </div>
  <div class="g-col" style="gap:8px">
    <div class="g-row-between">
      <span class="g-section-head" style="cursor:default">事件时间线 · ${d.events.length}${d.eventsTotal ? ` / ${d.eventsTotal}` : ''}</span>
      ${d.eventsFetchedAt ? `<span class="g-caption">${fmtRelTime(d.eventsFetchedAt)}</span>` : ''}
    </div>
    ${
      d.eventsLoading
        ? '<div class="g-caption">加载事件中…</div>'
        : eventsHtml
          ? `<div class="g-timeline">${eventsHtml}</div>`
          : '<div class="g-caption">暂无事件</div>'
    }
    ${d.eventsHasMore ? '<button class="g-btn g-btn-xs" style="align-self:flex-start" data-act="browse-events-more">加载更多事件</button>' : ''}
  </div>
  `
}

function renderBrowseTab(state: PanelState): string {
  if (state.browseDetail) return renderBrowseDetail(state)
  if (state.selectedRepo) return renderBrowseIssueList(state)
  return renderBrowseRoot(state)
}

function renderChatTab(state: PanelState): string {
  const repoMap = new Map<string, string>()
  for (const r of state.reposResult?.repos ?? []) {
    repoMap.set(r.repoKey, r.fullName)
  }
  for (const c of state.chatConversations) {
    if (c.repoKey && !repoMap.has(c.repoKey)) {
      repoMap.set(c.repoKey, c.repoKey.includes(':') ? c.repoKey.split(':').slice(1).join(':') : c.repoKey)
    }
  }
  if (state.chatRepoKey && !repoMap.has(state.chatRepoKey)) {
    repoMap.set(
      state.chatRepoKey,
      state.chatRepoKey.includes(':') ? state.chatRepoKey.split(':').slice(1).join(':') : state.chatRepoKey
    )
  }
  const repoOpts = [
    `<option value="">全部仓库（通用对话）</option>`,
    ...[...repoMap.entries()].map(
      ([rk, label]) =>
        `<option value="${escapeHtml(rk)}" ${rk === state.chatRepoKey ? 'selected' : ''}>${escapeHtml(label)}</option>`
    )
  ].join('')

  const convRows = state.chatConversations
    .map(
      (c) => `
      <div class="g-chat-item ${c.id === state.chatActiveId ? 'active' : ''}" data-act="chat-select" data-id="${escapeHtml(c.id)}">
        <span class="g-chat-title">${escapeHtml(c.title)}</span>
        <span class="g-chat-time">${escapeHtml(fmtRelTime(c.updatedAt))}</span>
      </div>`
    )
    .join('')

  const activeConv = state.chatConversations.find((c) => c.id === state.chatActiveId)
  const activeRepoKey = activeConv?.repoKey || state.chatRepoKey || ''
  const [activePlat = 'gitcode', activeFull = ''] = activeRepoKey.includes(':')
    ? [activeRepoKey.split(':', 1)[0], activeRepoKey.split(':').slice(1).join(':')]
    : ['gitcode', activeRepoKey]
  const [activeOwner = '', activeRepo = ''] = activeFull.split('/')

  const msgBlocks = state.chatMessages.map((m) => {
    const issueRefs =
      m.role !== 'user' && activeOwner && activeRepo
        ? Array.from(new Set([...m.content.matchAll(/#([1-9]\d{0,6})\b/g)].map((x) => x[1]))).slice(0, 3)
        : []
    return `
      <div class="g-msg ${m.role === 'user' ? 'g-msg-user' : 'g-msg-assistant'}">
        <div class="g-row-between" style="margin-bottom:4px">
          <span class="g-caption">${m.role === 'user' ? '我' : 'Grape'} · ${escapeHtml(fmtRelTime(m.createdAt))}</span>
          <div class="g-row" style="gap:2px">
            ${
              m.role !== 'user'
                ? `<button class="g-btn g-btn-xs g-btn-ghost" data-act="chat-copy-msg" data-id="${m.id}">复制</button>`
                : ''
            }
            ${
              m.role === 'user' && m.id > 0
                ? `<button class="g-btn g-btn-xs g-btn-ghost" data-act="chat-recall" data-id="${m.id}">撤回</button>`
                : ''
            }
          </div>
        </div>
        ${renderMarkdownSafe(m.content)}
        ${
          issueRefs.length
            ? `<div class="g-row g-wrap" style="margin-top:6px">
                ${issueRefs
                  .map(
                    (num) =>
                      `<button class="g-chip" data-act="issue-pin-quick" data-platform="${escapeHtml(activePlat)}" data-owner="${escapeHtml(activeOwner)}" data-repo="${escapeHtml(activeRepo)}" data-number="${escapeHtml(num)}">+ Pin #${escapeHtml(num)}</button>`
                  )
                  .join('')}
              </div>`
            : ''
        }
      </div>`
  })

  if (state.chatSending && state.chatOptimisticUser) {
    msgBlocks.push(`
      <div class="g-msg g-msg-user">
        <div class="g-row-between" style="margin-bottom:4px"><span class="g-caption">我 · 刚刚</span></div>
        ${renderMarkdownSafe(state.chatOptimisticUser)}
      </div>`)
  }
  if (state.chatSending) {
    msgBlocks.push(`
      <div class="g-msg g-msg-assistant">
        <div class="g-row" style="margin-bottom:4px">
          <span class="g-caption">Grape</span>
          <span class="g-typing"><i></i><i></i><i></i></span>
          ${state.chatStreamStep ? `<span class="g-tag g-tag-info">${escapeHtml(state.chatStreamStep)}</span>` : ''}
        </div>
        ${state.chatStreamText ? renderMarkdownSafe(state.chatStreamText) : '<div class="g-caption">正在思考并生成回复…</div>'}
      </div>`)
  }
  const msgsHtml = msgBlocks.join('')

  const cfg = state.chatConfig
  const selEngine = cfg?.selected ?? null
  const engineOk = Boolean(selEngine && selEngine.status === 'online' && selEngine.healthy && !selEngine.disabled)
  const healthyBackend = cfg?.backends.find((b) => b.status === 'online' && b.healthy && !b.disabled) ?? null
  const engineHtml = cfg
    ? `<div class="g-row g-wrap" style="padding-bottom:8px;border-bottom:1px solid var(--g-hairline)">
        <span class="g-status-text ${engineOk ? 'g-status-ok' : 'g-status-err'}">
          <span class="g-dot ${engineOk ? 'g-dot-ok' : 'g-dot-err'}"></span>
          <span>${engineOk ? '引擎可用' : '不可认领'}</span>
        </span>
        ${selectWrap(
          `<select class="g-select" data-bind="chatEngineSelect">
            ${
              cfg.backends.length
                ? cfg.backends
                    .map((b) => {
                      const ok = b.status === 'online' && b.healthy
                      return `<option value="${b.runtimeId}" data-uid="${escapeHtml(b.engineUid)}" ${selEngine?.runtimeId === b.runtimeId ? 'selected' : ''}>${ok ? '●' : '○'} ${escapeHtml(b.displayName)}</option>`
                    })
                    .join('')
                : `<option value="">${escapeHtml(selEngine?.displayName || '未配置引擎')}</option>`
            }
          </select>`,
          'flex:1;min-width:140px'
        )}
        <button class="g-icon-btn" data-act="chat-refresh-engine" title="刷新引擎状态" aria-label="刷新引擎状态">${icon('refresh', 13)}</button>
        ${
          !engineOk && healthyBackend
            ? `<button class="g-btn g-btn-xs g-btn-primary" data-act="chat-switch-healthy" data-rid="${healthyBackend.runtimeId}" data-uid="${escapeHtml(healthyBackend.engineUid)}">切到可用引擎</button>`
            : ''
        }
      </div>`
    : ''

  const showDrawer = state.chatListOpen || !state.chatActiveId
  const drawerHtml = showDrawer
    ? `<div class="g-card">
        ${engineHtml}
        <div class="g-row g-wrap">
          ${selectWrap(`<select class="g-select" data-bind="chatRepoKey">${repoOpts}</select>`, 'flex:1;min-width:150px')}
          <button class="g-btn g-btn-primary" data-act="chat-create" ${state.chatLoading ? 'disabled' : ''}>${icon('plus', 13)}<span>新建对话</span></button>
          <button class="g-icon-btn" data-act="chat-refresh" ${state.chatLoading ? 'disabled' : ''} title="刷新会话" aria-label="刷新会话">${icon('refresh', 14)}</button>
        </div>
        <div class="g-chat-list">${convRows || '<div class="g-caption" style="padding:4px 2px">暂无会话，点「新建对话」发起新对话，或在实时/浏览页点卡片的「对话」。</div>'}</div>
      </div>`
    : ''

  const quickPrompts = [
    '总结当前仓库最近 Issue 与主要阻塞点',
    '梳理近期失败流水线并给出修复建议',
    '帮我拆解当前需求的实现步骤与测试清单'
  ]
  const emptyPromptHtml =
    !msgsHtml
      ? `<div class="g-prompt-grid">
          <div class="g-caption">可以直接输入问题，或点下面快捷指令开始：</div>
          ${quickPrompts
            .map(
              (p) =>
                `<button class="g-prompt-chip" data-act="chat-quick-prompt" data-prompt="${escapeHtml(p)}">
                  <span style="color:var(--g-accent);display:inline-flex">${icon('sparkles', 14)}</span>
                  <span>${escapeHtml(p)}</span>
                </button>`
            )
            .join('')}
        </div>`
      : ''

  return `
  ${drawerHtml}
  ${
    state.chatActiveId
      ? `
      <div class="g-card">
        <div class="g-row-between">
          <div class="g-row" style="min-width:0;flex:1">
            <button class="g-btn g-btn-xs g-btn-ghost" data-act="chat-toggle-list">
              ${showDrawer ? '收起' : `${icon('chev-left', 12)}<span>会话 (${state.chatConversations.length})</span>`}
            </button>
            <span class="g-dot ${engineOk ? 'g-dot-ok' : 'g-dot-err'}" title="${escapeHtml(selEngine?.displayName || 'Chat 引擎')}"></span>
            <span class="g-title" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escapeHtml(state.chatActiveLabel || state.chatActiveId)}</span>
          </div>
          <div class="g-row" style="gap:2px">
            ${!showDrawer ? `<button class="g-btn g-btn-xs g-btn-tinted" data-act="chat-create">${icon('plus', 11)}<span>新建</span></button>` : ''}
            <button class="g-icon-btn" data-act="chat-reload-msgs" title="同步消息" aria-label="同步消息">${icon('refresh', 13)}</button>
            <button class="g-btn g-btn-xs g-btn-danger" data-act="chat-delete" data-id="${escapeHtml(state.chatActiveId)}">删除</button>
          </div>
        </div>
        ${
          !engineOk && healthyBackend && !showDrawer
            ? `<div class="g-callout g-callout-warn">
                <div class="g-row-between">
                  <span>当前引擎不可认领任务</span>
                  <button class="g-btn g-btn-xs g-btn-primary" data-act="chat-switch-healthy" data-rid="${healthyBackend.runtimeId}" data-uid="${escapeHtml(healthyBackend.engineUid)}">切到可用引擎</button>
                </div>
              </div>`
            : ''
        }
        <div class="g-chat-msgs" id="g-chat-msgs">${msgsHtml || emptyPromptHtml}</div>
        <div class="g-composer">
          ${
            state.chatImages.length
              ? `<div class="g-thumb-row">${state.chatImages
                  .map(
                    (img, i) =>
                      `<div class="g-thumb" title="${escapeHtml(img.name)}">
                        <img src="${escapeHtml(img.dataUrl)}" alt="${escapeHtml(img.name)}" />
                        <button class="g-thumb-rm" data-act="chat-rm-img" data-idx="${i}">×</button>
                      </div>`
                  )
                  .join('')}</div>`
              : ''
          }
          <textarea id="g-chat-input" class="g-composer-input" rows="1" placeholder="问点什么…（支持粘贴图片）" data-bind="chatInput" data-submit-act="chat-send">${escapeHtml(state.chatInput)}</textarea>
          <div class="g-composer-bar">
            <div class="g-row">
              <label class="g-icon-btn" title="上传图片（≤2MB，或直接粘贴）">
                ${icon('image', 16)}
                <input type="file" accept="image/*" style="display:none" data-act="chat-pick-img" />
              </label>
              <span class="g-composer-hint">Enter 发送 · Shift+Enter 换行</span>
            </div>
            ${
              state.chatSending && state.chatActiveTaskId
                ? `<button class="g-send-btn stop" data-act="chat-stop" title="停止生成" aria-label="停止生成">${icon('stop', 12)}</button>`
                : `<button class="g-send-btn" data-act="chat-send" title="发送 (Enter)" aria-label="发送" ${state.chatSending || (!state.chatInput.trim() && state.chatImages.length === 0) ? 'disabled' : ''}>${icon('send', 15)}</button>`
            }
          </div>
        </div>
      </div>`
      : ''
  }
  `
}

function renderMachineTab(state: PanelState): string {
  const wc = state.workerCheck
  const prog = state.workerProgress || wc?.onboard || null
  if (!wc) {
    return `<div class="g-empty"><div class="g-caption">${state.workerLoading ? '正在探测本机 Worker 状态…' : '点击刷新查看本机 Worker 状态'}</div></div>`
  }

  const stateTag = wc.classification.state
  const stateTone = statusToneForString(stateTag)
  const canOnboard =
    !wc.readError &&
    !wc.configError &&
    (wc.serverMismatch || !wc.found || stateTag === 'not-installed' || stateTag === 'credential-inactive')
  const canStart =
    !wc.serverMismatch &&
    !wc.deviceNameMismatch &&
    wc.installed &&
    !wc.processAlive &&
    stateTag !== 'probe-failed' &&
    stateTag !== 'read-error'
  const canRestart = !wc.serverMismatch && !wc.deviceNameMismatch && wc.installed && wc.processAlive

  return `
  <div class="g-machine-hero">
    <div class="g-row-between">
      <div class="g-row">
        <span class="g-dot-lg ${stateTone ? `g-dot-${stateTone}` : ''}" style="${!stateTone ? 'background:var(--orca-muted-foreground)' : ''}"></span>
        <span class="g-title">本机 Worker</span>
        <span class="g-status-text ${stateTone ? `g-status-${stateTone}` : ''}">${escapeHtml(stateTag)}</span>
      </div>
      <button class="g-icon-btn" data-act="worker-check" ${state.workerLoading ? 'disabled' : ''} title="刷新状态" aria-label="刷新状态">${icon('refresh', 14)}</button>
    </div>
    <div class="g-caption">${escapeHtml(wc.classification.advice)}</div>
    ${wc.serverMismatch ? `<div class="g-callout g-callout-warn">环境不匹配：本机连接 ${escapeHtml(wc.serverUrl || '未知')}，插件配置为 ${escapeHtml(wc.configuredServerUrl)}，请重新接入本机。</div>` : ''}
    ${wc.deviceNameMismatch ? `<div class="g-callout g-callout-warn">设备名变更待生效：本机 ${escapeHtml(wc.deviceName)}，配置为 ${escapeHtml(wc.configuredDeviceName)}，请先注销再接入。</div>` : ''}
    <div class="g-row g-wrap">
      ${canOnboard ? `<button class="g-btn g-btn-primary" data-act="worker-onboard" ${state.workerBusy ? 'disabled' : ''}>${state.workerBusy === 'onboard' ? '接入中…' : '接入本机'}</button>` : ''}
      ${canStart ? `<button class="g-btn g-btn-primary" data-act="worker-start" ${state.workerBusy ? 'disabled' : ''}>启动 Worker</button>` : ''}
      ${canRestart ? `<button class="g-btn" data-act="worker-restart" ${state.workerBusy ? 'disabled' : ''}>重启 Worker</button>` : ''}
      ${!wc.grapeAvailable ? `<button class="g-btn" data-act="worker-install-cli" ${state.workerBusy ? 'disabled' : ''}>安装 grape CLI</button>` : ''}
      ${wc.credential?.id ? `<button class="g-btn g-btn-danger" data-act="worker-revoke" data-cid="${wc.credential.id}" ${state.workerBusy ? 'disabled' : ''}>注销本机</button>` : ''}
    </div>
  </div>
  ${
    prog
      ? `<div class="g-inset">
          <div class="g-row-between">
            <span class="g-title">接入进度：${escapeHtml(prog.stage)}</span>
            <span class="g-caption">${Math.round(prog.elapsedMs / 1000)}s</span>
          </div>
          <pre class="g-pre-log">${escapeHtml(prog.lines.join('\n') || '执行中…')}</pre>
        </div>`
      : ''
  }
  <div class="g-kv-group">
    <div class="g-kv-row"><span class="g-kv-k">设备名</span><span class="g-kv-v">${escapeHtml(wc.deviceName || wc.configuredDeviceName || '-')}</span></div>
    <div class="g-kv-row"><span class="g-kv-k">Worker 版本</span><span class="g-kv-v">${escapeHtml(wc.workerVersion || wc.device?.workerVersion || '-')}</span></div>
    <div class="g-kv-row"><span class="g-kv-k">服务端心跳</span><span class="g-kv-v">${escapeHtml(wc.device ? `${wc.device.health} (${fmtRelTime(wc.device.lastSeenAt)})` : '未登记')}</span></div>
    <div class="g-kv-row"><span class="g-kv-k">Grape CLI</span><span class="g-kv-v">${wc.grapeAvailable ? escapeHtml(wc.grapeVersion || wc.bin) : `未安装 (${escapeHtml(wc.probeError)})`}</span></div>
    <div class="g-kv-row"><span class="g-kv-k">安装目录</span><span class="g-kv-v g-mono">${escapeHtml(wc.installDir)}</span></div>
  </div>
  <details>
    <summary>判定依据与诊断（${wc.processes.length} 个命中进程）</summary>
    <div class="g-col" style="margin-top:8px">
      <button class="g-btn g-btn-xs" style="align-self:flex-start" data-act="worker-copy-diag">复制诊断（已脱敏）</button>
      <pre class="g-pre-log">${escapeHtml([...wc.classification.basis, `probe: ${wc.probe.command} ok=${wc.probe.ok}`, ...wc.processes.map((p) => `pid=${p.pid} ${p.command}`)].join('\n'))}</pre>
    </div>
  </details>
  `
}

function renderFeedbackModal(state: PanelState): string {
  if (!state.feedbackOpen) return ''
  const env = state.feedbackEnv
  return `
  <div class="g-modal-mask" data-modal-close="feedback">
    <div class="g-modal">
      <div class="g-row-between">
        <span class="g-title">反馈与建议 · Grape</span>
        <button class="g-icon-btn" data-act="feedback-close" aria-label="关闭">${icon('close', 14)}</button>
      </div>
      <div class="g-seg">
        <button class="g-seg-btn ${state.feedbackTab === 'submit' ? 'active' : ''}" data-act="feedback-tab" data-tab="submit">提交反馈</button>
        <button class="g-seg-btn ${state.feedbackTab === 'mine' ? 'active' : ''}" data-act="feedback-tab" data-tab="mine">我的反馈（${state.feedbackMine.length}）</button>
      </div>
      ${
        state.feedbackTab === 'submit'
          ? `
          ${selectWrap(
            `<select class="g-select" data-bind="feedbackType">
              <option value="bug" ${state.feedbackType === 'bug' ? 'selected' : ''}>Bug 缺陷</option>
              <option value="feature" ${state.feedbackType === 'feature' ? 'selected' : ''}>功能建议</option>
              <option value="ux" ${state.feedbackType === 'ux' ? 'selected' : ''}>体验问题</option>
              <option value="other" ${state.feedbackType === 'other' ? 'selected' : ''}>其他</option>
            </select>`
          )}
          <input class="g-input" placeholder="标题（必填）" value="${escapeHtml(state.feedbackTitle)}" data-bind="feedbackTitle" />
          <textarea class="g-textarea" rows="3" placeholder="详细描述（必填）" data-bind="feedbackDesc">${escapeHtml(state.feedbackDesc)}</textarea>
          <textarea class="g-textarea" rows="2" placeholder="复现步骤（可选）" data-bind="feedbackSteps">${escapeHtml(state.feedbackSteps)}</textarea>
          <input class="g-input" placeholder="期望结果（可选）" value="${escapeHtml(state.feedbackExpected)}" data-bind="feedbackExpected" />
          ${
            env
              ? `<div class="g-caption">附带环境：插件 ${escapeHtml(env.pluginVersion)} · Orca ${escapeHtml(env.orcaVersion)} · ${escapeHtml(env.os)} · ${escapeHtml(env.time)}</div>`
              : ''
          }
          ${state.feedbackError ? `<div class="g-callout g-callout-err">${escapeHtml(state.feedbackError)}</div>` : ''}
          ${state.feedbackSuccessId ? `<div class="g-callout g-callout-ok">已提交（反馈 ID #${escapeHtml(state.feedbackSuccessId)}），平台机器人将在数分钟内自动建单。</div>` : ''}
          <div class="g-row" style="justify-content:flex-end">
            <button class="g-btn" data-act="feedback-close">关闭</button>
            <button class="g-btn g-btn-primary" data-act="feedback-submit" ${state.feedbackSubmitting ? 'disabled' : ''}>${state.feedbackSubmitting ? '提交中…' : '提交反馈'}</button>
          </div>`
          : `
          <div class="g-col">
            ${
              state.feedbackMine.length
                ? `<div class="g-group">${state.feedbackMine
                    .map(
                      (item) => `
                  <div class="g-group-row g-group-row-static">
                    <div class="g-row-between">
                      <span class="g-title">${escapeHtml(item.title)}</span>
                      <span class="g-caption">${escapeHtml(item.status)}</span>
                    </div>
                    <div class="g-row-between g-caption">
                      <span>${escapeHtml(item.category)} · ${escapeHtml(fmtRelTime(item.createdAt))}</span>
                      ${item.issueUrl ? `<a href="#" data-open-url="${escapeHtml(item.issueUrl)}">#${escapeHtml(item.issueNumber)}</a>` : ''}
                    </div>
                  </div>`
                    )
                    .join('')}</div>`
                : '<div class="g-caption">暂无反馈记录</div>'
            }
          </div>`
      }
    </div>
  </div>`
}

function renderCopyModal(state: PanelState): string {
  const cm = state.copyModal
  if (!cm || !cm.open) return ''
  return `
  <div class="g-modal-mask" data-modal-close="copy">
    <div class="g-modal">
      <div class="g-row-between">
        <span class="g-title">复制需求到指定流水线 · ${escapeHtml(cm.owner)}/${escapeHtml(cm.repo)}</span>
        <button class="g-icon-btn" data-act="copy-modal-close" aria-label="关闭">${icon('close', 14)}</button>
      </div>
      <input class="g-input" placeholder="标题" value="${escapeHtml(cm.title)}" data-bind="copyTitle" />
      <textarea class="g-textarea" rows="5" placeholder="描述" data-bind="copyDesc">${escapeHtml(cm.description)}</textarea>
      ${
        cm.scenes.length
          ? selectWrap(
              `<select class="g-select" data-bind="copySceneId">
                ${cm.scenes
                  .map(
                    (s) =>
                      `<option value="${escapeHtml(s.id)}" ${s.id === cm.sceneId ? 'selected' : ''}>${escapeHtml(s.displayName)}${s.workBranch ? ` · ${escapeHtml(s.workBranch)}` : ''}</option>`
                  )
                  .join('')}
              </select>`
            )
          : ''
      }
      ${cm.error ? `<div class="g-callout g-callout-err">${escapeHtml(cm.error)}</div>` : ''}
      <div class="g-row" style="justify-content:flex-end">
        <button class="g-btn" data-act="copy-modal-close">取消</button>
        <button class="g-btn g-btn-primary" data-act="copy-modal-submit" ${cm.submitting ? 'disabled' : ''}>${cm.submitting ? '创建中…' : '创建并执行'}</button>
      </div>
    </div>
  </div>`
}

export function renderPanelHtml(state: PanelState): string {
  const conn = state.connection
  const connected = conn?.configured === true && conn.reachable
  const gate = state.gate

  const gateBanner =
    gate && gate.level === 'recommend' && !state.gateDismissed
      ? `<div class="g-callout g-callout-warn">
          <div class="g-row-between">
            <span>发现新版本（当前 ${escapeHtml(gate.installed)} → 推荐 ${escapeHtml(gate.recommendMin)}）：<code>${escapeHtml(gate.upgradeHint)}</code></span>
            <button class="g-btn g-btn-xs g-btn-ghost" data-act="gate-dismiss">忽略 12h</button>
          </div>
        </div>`
      : ''

  const settingsCard = state.settingsOpen
    ? `<div class="g-card">
        <div class="g-row-between">
          <span class="g-title">Grape 连接与选项</span>
          <span class="g-status-text ${connected ? 'g-status-ok' : 'g-status-warn'}">
            <span class="g-dot ${connected ? 'g-dot-ok' : 'g-dot-warn'}"></span>
            <span>${connected ? '已连接' : conn?.configured ? '待校验' : '未配置'}</span>
          </span>
        </div>
        <input class="g-input" placeholder="Grape 服务地址，如 https://www.grapedev.cn" value="${escapeHtml(state.baseUrlDraft)}" data-bind="baseUrlDraft" />
        <input class="g-input" type="password" placeholder="${conn?.hasToken ? '已加密保存（粘贴新 grape_ Key 可替换）' : 'grape_...'}" value="${escapeHtml(state.tokenDraft)}" data-bind="tokenDraft" />
        ${(() => {
          const probe = state.agentProbe
          const builtinList = probe?.agents ?? [
            { id: 'claude', label: 'Claude Code', installed: false },
            { id: 'codex', label: 'Codex', installed: false },
            { id: 'gemini', label: 'Gemini CLI', installed: false },
            { id: 'cursor', label: 'Cursor CLI', installed: false },
            { id: 'qwen-code', label: 'Qwen Code', installed: false },
            { id: 'opencode', label: 'OpenCode', installed: false },
            { id: 'dsh', label: 'DSH', installed: false },
            { id: 'kimi', label: 'Kimi CLI', installed: false },
            { id: 'qoder', label: 'Qoder', installed: false },
            { id: 'kiro', label: 'Kiro', installed: false }
          ]
          const presets = ['atomcode -y', 'atomcode', ...builtinList.map((a) => a.id)]
          const isCustom = state.defaultAgentCustomMode || !presets.includes(state.defaultAgentDraft)
          const mark = (id: string) => {
            if (!probe) return ''
            if (id === 'atomcode -y' || id === 'atomcode') return probe.atomcodeAvailable ? '● ' : '○ '
            const found = probe.agents.find((a) => a.id === id)
            return found ? (found.installed ? '● ' : '○ ') : ''
          }
          return `
          <div class="g-kv-group">
            <div class="g-kv-row" style="align-items:center">
              <span class="g-kv-k">默认 Agent</span>
              <div class="g-row" style="flex:1;min-width:0">
                ${selectWrap(
                  `<select class="g-select" data-bind="defaultAgentSelect">
                    ${presets
                      .map(
                        (a) =>
                          `<option value="${escapeHtml(a)}" ${!isCustom && a === state.defaultAgentDraft ? 'selected' : ''}>${escapeHtml(mark(a) + a)}</option>`
                      )
                      .join('')}
                    <option value="__custom__" ${isCustom ? 'selected' : ''}>自定义命令…</option>
                  </select>`,
                  'flex:1'
                )}
                <button class="g-icon-btn" data-act="agents-probe" title="探测本机已安装 Agent" aria-label="探测本机已安装 Agent">${icon('refresh', 13)}</button>
              </div>
            </div>
            ${
              isCustom
                ? `<div class="g-kv-row" style="align-items:center">
                    <span class="g-kv-k">自定义命令</span>
                    <div class="g-row" style="flex:1;min-width:0">
                      <input class="g-input" placeholder="如 atomcode -y --model ..." value="${escapeHtml(state.defaultAgentDraft)}" data-bind="defaultAgentDraft" data-enter-act="default-agent-save" />
                      <button class="g-btn g-btn-xs g-btn-primary" data-act="default-agent-save">应用</button>
                    </div>
                  </div>`
                : ''
            }
            <div class="g-kv-row" style="align-items:center">
              <span class="g-kv-k">Orca 兜底</span>
              ${selectWrap(
                `<select class="g-select" data-bind="fallbackAgentDraft">
                  ${builtinList
                    .map(
                      (a) =>
                        `<option value="${escapeHtml(a.id)}" ${a.id === state.fallbackAgentDraft ? 'selected' : ''}>${escapeHtml(mark(a.id) + a.id)}</option>`
                    )
                    .join('')}
                </select>`
              )}
            </div>
          </div>`
        })()}
        <div class="g-row g-wrap">
          <button class="g-btn g-btn-primary" data-act="conn-save">保存并测试</button>
          <button class="g-btn g-btn-danger" data-act="conn-clear">清除凭据</button>
          ${conn?.baseUrl ? `<button class="g-btn g-btn-ghost" data-open-url="${escapeHtml(conn.baseUrl)}">打开 Grape</button>` : ''}
        </div>
        <div class="g-caption">API Key 仅保存在 Orca 系统加密密钥库；本地 Agent 启动时自动注入 0600 GRAPE_AUTH_FILE 与 MCP 凭据。</div>
      </div>`
    : ''

  const blockedByGate = gate && gate.level === 'required'
  const mainBody = blockedByGate
    ? `<div class="g-card" style="border-color:var(--g-err)">
        <div class="g-title" style="color:var(--g-err)">Grape 插件需要升级（${escapeHtml(gate.installed)} → ${escapeHtml(gate.requiredMin)}）</div>
        <div class="g-caption">当前版本低于服务端最低要求，请运行：<code>${escapeHtml(gate.upgradeHint)}</code></div>
      </div>`
    : state.tab === 'live'
      ? renderLiveTab(state)
      : state.tab === 'browse'
        ? renderBrowseTab(state)
        : state.tab === 'chat'
          ? renderChatTab(state)
          : renderMachineTab(state)

  return `
  <div class="g-app">
    <div class="g-header">
      <div class="g-header-row">
        <div class="g-seg">
          <button class="g-seg-btn ${state.tab === 'live' ? 'active' : ''}" data-act="tab" data-tab="live">实时</button>
          <button class="g-seg-btn ${state.tab === 'browse' ? 'active' : ''}" data-act="tab" data-tab="browse">浏览</button>
          <button class="g-seg-btn ${state.tab === 'chat' ? 'active' : ''}" data-act="tab" data-tab="chat">对话</button>
          <button class="g-seg-btn ${state.tab === 'machine' ? 'active' : ''}" data-act="tab" data-tab="machine">本机</button>
        </div>
        <button class="g-btn g-btn-xs ${state.settingsOpen ? 'g-btn-tinted' : ''}" data-act="toggle-settings">
          <span class="g-dot ${connected ? 'g-dot-ok' : 'g-dot-warn'}"></span>
          <span>${state.settingsOpen ? '收起' : '连接'}</span>
        </button>
        <button class="g-btn g-btn-xs g-btn-ghost" data-act="feedback-open">反馈</button>
      </div>
      ${
        state.notice
          ? `<div class="g-toast g-callout-${state.notice.tone}">
              <div class="g-row-between">
                <span>${escapeHtml(state.notice.text)}</span>
                <button class="g-icon-btn" style="width:20px;height:20px" data-act="notice-dismiss" aria-label="关闭提示">${icon('close', 12)}</button>
              </div>
            </div>`
          : ''
      }
      ${gateBanner}
    </div>
    <div class="g-body" id="g-body">
      ${settingsCard}
      ${mainBody}
    </div>
    ${renderFeedbackModal(state)}
    ${renderCopyModal(state)}
  </div>
  `
}
