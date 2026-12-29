import type { RepoDiagnostics } from './protocol'

const rec = (v: unknown): Record<string, unknown> | null =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
const str = (v: unknown): string =>
  typeof v === 'string' ? v : typeof v === 'number' && Number.isFinite(v) ? String(v) : ''
const numOrNull = (v: unknown): number | null => {
  if (typeof v === 'number' && Number.isFinite(v)) return v
  if (typeof v === 'string' && /^-?\d+$/.test(v.trim())) return Number(v.trim())
  return null
}

export const REPO_EMPTY_REASONS: readonly string[] = [
  '仓库未托管到本组织',
  '组织归属未设置（org_id=0 被组织过滤）',
  '当前角色无读取权限'
]

/** Redact tokens, secrets, Authorization headers, and sensitive key=value pairs. */
export function redactSensitiveText(text: string): string {
  const sensitiveKey = 'token|key|secret|authorization|cookie|password|passwd|credential|api[_-]?key'
  const kv = new RegExp(`((?:${sensitiveKey}))(["']?)\\s*[:=]\\s*["']?[^\\s,;&"'}\\]]+`, 'gi')
  return String(text ?? '')
    .replace(/\b(?:tk_|tko_|grape_|grp_|rta_)[A-Za-z0-9_-]{4,}\b/g, '[已脱敏]')
    .replace(/\b(authorization|cookie)\s*:\s*[^\n]+/gi, '$1: [已脱敏]')
    .replace(/\b(bearer)\s+[^\s]+/gi, '$1 [已脱敏]')
    .replace(kv, '$1$2=[已脱敏]')
}

export interface RepoViewer {
  username: string
  orgs: Array<{ name: string; role: string; personal: boolean }>
  managedRepoCount: number
  adminRepoCount: number
}

export function summarizeViewer(profile: unknown, orgs: unknown): RepoViewer | null {
  const p = rec(profile)
  const orgSource = Array.isArray(orgs) ? orgs : arr(rec(orgs)?.orgs)
  const orgList = orgSource.map(rec).filter((o): o is Record<string, unknown> => !!o)
  const managed = arr(p?.managed_repos)
    .map(rec)
    .filter((o): o is Record<string, unknown> => !!o)
  if (!p && orgList.length === 0) return null

  return {
    username: str(p?.username).trim(),
    orgs: orgList.map((o) => ({
      name: str(o.name).trim() || str(o.slug).trim() || '未命名组织',
      role: str(o.role).trim() || '未知',
      personal: o.is_personal === true
    })),
    managedRepoCount: managed.length,
    adminRepoCount: managed.filter((o) => o.is_admin === true).length
  }
}

export function buildReposDiagnostics(
  data: unknown,
  opts: { viewer?: RepoViewer | null; now?: Date } = {}
): RepoDiagnostics {
  const o = rec(data)
  const repos = arr(o?.repos ?? data)
  const rawCount = repos.length
  const total = numOrNull(o?.total) ?? numOrNull(o?.total_count)
  const totalText = total === null ? '未知（接口未返回 total）' : String(total)

  const roles: Record<string, number> = {}
  for (const r of repos) {
    const role = str(rec(r)?.role).trim() || '未知'
    roles[role] = (roles[role] ?? 0) + 1
  }
  const roleEntries = Object.entries(roles)
  const rolesText = roleEntries.length
    ? roleEntries.map(([k, n]) => `${k}=${n}`).join(' · ')
    : '无'

  const orgId = str(o?.org_id ?? o?.orgId ?? o?.organization_id).trim()
  const orgIdKnown = orgId !== ''
  const orgIdText = orgIdKnown
    ? `${orgId}（接口返回${orgId === '0' ? '；0 表示组织归属未设置，可能被组织过滤' : ''}）`
    : `未知（接口未返回 org_id；${
        rawCount > 0 ? '列表非空，组织过滤未生效' : '空列表且平台确有托管时，通常意味着 org_id=0 被组织过滤'
      }）`

  const viewer = opts.viewer ?? null
  const viewerText = viewer
    ? viewer.username || '未知（账号信息缺少 username）'
    : '未知（未获取到账号信息）'
  const viewerOrgsText = !viewer
    ? '未知（未获取到账号信息）'
    : viewer.orgs.length
      ? viewer.orgs
          .map((item) => `${item.name}=${item.role}${item.personal ? '（个人空间）' : ''}`)
          .join(' · ')
      : '未知（接口未返回组织列表）'
  const viewerReposText = !viewer
    ? '未知（未获取到账号信息）'
    : viewer.managedRepoCount > 0
      ? `${viewer.managedRepoCount} 个（Admin ${viewer.adminRepoCount} / 其他 ${
          viewer.managedRepoCount - viewer.adminRepoCount
        }）`
      : '0 个（当前账号没有任何托管仓库权限）'

  const generatedAt = (opts.now ?? new Date()).toISOString()
  const endpoint = 'GET /api/repos/managed'
  const cli = 'grape repos managed --json-out'
  const reasons = [...REPO_EMPTY_REASONS]

  const lines = [
    'Grape 面板「已托管仓库」诊断',
    `生成时间: ${generatedAt}`,
    `查询端点: ${endpoint}`,
    `CLI 查询: ${cli}`,
    `原始返回条数: ${rawCount}`,
    `total: ${totalText}`,
    `角色分布: ${rolesText}`,
    `org_id 推断: ${orgIdText}`,
    `当前账号: ${viewerText}`,
    `账号组织角色: ${viewerOrgsText}`,
    `账号托管权限: ${viewerReposText}`,
    '可能原因:',
    ...reasons.map((r, i) => `  ${i + 1}) ${r}`)
  ]

  return {
    generatedAt,
    endpoint,
    cli,
    rawCount,
    total,
    totalText,
    roles,
    rolesText,
    orgId,
    orgIdKnown,
    orgIdText,
    reasons,
    viewerText,
    viewerOrgsText,
    viewerReposText,
    rendered: redactSensitiveText(lines.join('\n'))
  }
}
