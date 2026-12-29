import type { GrapeStatusNum } from './protocol'

export const PLATFORM_LABEL: Record<string, string> = {
  gitcode: 'GitCode',
  github: 'GitHub',
  gitlab: 'GitLab',
  gitee: 'Gitee'
}

export function platformLabel(p?: string | null): string {
  if (!p) return ''
  return PLATFORM_LABEL[p.toLowerCase()] ?? p
}

export function fromRepoKey(repoKey: string): string {
  const key = String(repoKey || '').trim()
  return key.includes(':') ? key.split(':').slice(1).join(':') : key
}

export function providerOf(repoKey: string): string {
  const key = String(repoKey || '').trim()
  return key.includes(':') ? key.split(':', 1)[0].toLowerCase() : 'gitcode'
}

export function normalizePlatform(raw: unknown): string {
  const s = typeof raw === 'string' ? raw.trim().toLowerCase() : ''
  return /^[a-z][a-z0-9_-]{0,20}$/.test(s) ? s : ''
}

export function repoKeyFor(platform: unknown, repo: string): string {
  const clean = String(repo || '').trim()
  if (!clean) return ''
  if (clean.includes(':')) return clean
  const p = normalizePlatform(platform) || 'gitcode'
  return `${p}:${clean}`
}

export function vcsHostFor(repoKey: string, override = ''): string {
  const provider = providerOf(repoKey)
  if (provider === 'github') return 'github.com'
  if (provider === 'gitcode') return 'gitcode.com'
  if (provider === 'gitee') return 'gitee.com'
  return override.trim() || ''
}

export function issueLinks(
  repoKey: string,
  number: string | number,
  options: { grapeBaseUrl: string; vcsHostOverride?: string }
): { grape: string; issue: string; repo: string } {
  const repo = fromRepoKey(repoKey)
  const host = vcsHostFor(repoKey, options.vcsHostOverride ?? '')
  const base = host && repo ? `https://${host}/${repo}` : ''
  const [owner, ...rest] = repo.split('/')
  const repoName = rest.join('/')
  const num = String(number || '').replace(/^#/, '')
  return {
    grape:
      options.grapeBaseUrl && owner && repoName
        ? grapeAppUrl(options.grapeBaseUrl, { view: 'pipe', owner, repo: repoName, number: num })
        : options.grapeBaseUrl || '',
    issue: base && num ? `${base}/issues/${encodeURIComponent(num)}` : '',
    repo: base
  }
}

export function statusToNum(status: string | undefined | null): GrapeStatusNum {
  if (!status) return 0
  const map: Record<string, GrapeStatusNum> = {
    pending: 0,
    running: 1,
    processing: 1,
    active: 1,
    in_progress: 1,
    takeover: 1,
    taking_over: 1,
    completed: 2,
    success: 2,
    done: 2,
    failed: 3,
    error: 3,
    cancelled: 4,
    canceled: 4,
    skipped: 5,
    pending_review: 6
  }
  return map[status.toLowerCase()] ?? 0
}

export function statusNumText(n: GrapeStatusNum): string {
  return (
    {
      0: '待处理',
      1: '进行中',
      2: '已完成',
      3: '失败',
      4: '已取消',
      5: '已跳过',
      6: '待审核'
    } as const
  )[n]
}

export interface GrapeUrlTarget {
  view: 'pipe' | 'event' | 'dash' | 'observability'
  owner?: string
  repo?: string
  number?: string | number
  seq?: number
}

function normalizeGrapeBase(baseUrl: string): string {
  return String(baseUrl || '').trim().replace(/\/+$/, '').replace(/\/app$/i, '')
}

export function grapeAppUrl(baseUrl: string, target: GrapeUrlTarget): string {
  const base = normalizeGrapeBase(baseUrl)
  if (!base) return ''
  const repoPath =
    target.owner && target.repo
      ? `/app/${encodeURIComponent(target.owner)}/${encodeURIComponent(target.repo)}/`
      : '/app/'
  const id =
    target.view === 'event'
      ? target.seq === undefined || target.seq === null
        ? ''
        : String(target.seq)
      : target.view === 'pipe'
        ? target.number === undefined || target.number === null || target.number === ''
          ? ''
          : String(target.number)
        : ''
  const route = id ? `${target.view}/${encodeURIComponent(id)}` : target.view
  return `${base}${repoPath}#${route}`
}

export function grapeIssueChatUrl(
  baseUrl: string,
  owner: string,
  repo: string,
  number: string | number,
  repoKey = ''
): string {
  const base = normalizeGrapeBase(baseUrl)
  if (!base) return ''
  const rk = repoKey || `gitcode:${owner}/${repo}`
  const param = encodeURIComponent(`issue:${String(number)}:${rk}`)
  return `${base}/app/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/#chat/${param}`
}

export function parseServerTimeMs(raw: string | null | undefined): number | null {
  const text = String(raw ?? '').trim()
  if (!text) return null
  const hasZone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(text)
  const iso = hasZone ? text : `${text.replace(' ', 'T')}Z`
  const ms = Date.parse(iso)
  return Number.isFinite(ms) ? ms : null
}
