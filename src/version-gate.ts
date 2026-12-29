import type { VersionGateSnapshot } from './protocol'

export type GateLevel = 'ok' | 'recommend' | 'required'
export type VersionTriple = [number, number, number]

export function parseVersion(v: unknown): VersionTriple | null {
  if (v === null || v === undefined) return null
  let s = String(v).trim()
  if (!s) return null
  if (s[0] === 'v' || s[0] === 'V') s = s.slice(1).trim()
  if (!s) return null
  const core = s.split(/[-+]/, 1)[0].trim()
  if (!core) return null
  const parts = core.split('.')
  const out: VersionTriple = [0, 0, 0]
  for (let i = 0; i < 3; i += 1) {
    const p = parts[i]
    if (p === undefined || p === '') {
      out[i] = 0
      continue
    }
    if (!/^\d+$/.test(p)) return null
    out[i] = Number(p)
  }
  return out
}

function compareTriple(a: VersionTriple, b: VersionTriple): -1 | 0 | 1 {
  for (let i = 0; i < 3; i += 1) {
    if (a[i] > b[i]) return 1
    if (a[i] < b[i]) return -1
  }
  return 0
}

export function decideGate(input: {
  installed: string
  recommendMin?: string
  requiredMin?: string
}): { level: GateLevel } {
  const installed = parseVersion(input.installed)
  if (!installed) return { level: 'ok' }
  const required = parseVersion(input.requiredMin)
  if (required && compareTriple(installed, required) < 0) return { level: 'required' }
  const recommend = parseVersion(input.recommendMin)
  if (recommend && compareTriple(installed, recommend) < 0) return { level: 'recommend' }
  return { level: 'ok' }
}

export function pickServiceGate(data: unknown): { recommendMin: string; requiredMin: string } {
  const root = data && typeof data === 'object' ? (data as Record<string, unknown>) : {}
  const services =
    root.services && typeof root.services === 'object'
      ? (root.services as Record<string, unknown>)
      : {}
  const entry = (services['grape-orca'] ?? services['grape-dsh'] ?? {}) as Record<string, unknown>
  return {
    recommendMin: typeof entry.recommend_min_version === 'string' ? entry.recommend_min_version.trim() : '',
    requiredMin: typeof entry.required_min_version === 'string' ? entry.required_min_version.trim() : ''
  }
}

export function buildVersionGateSnapshot(input: {
  installed: string
  data?: unknown
  stale?: boolean
}): VersionGateSnapshot {
  const picked = pickServiceGate(input.data)
  const { level } = decideGate({
    installed: input.installed,
    recommendMin: picked.recommendMin,
    requiredMin: picked.requiredMin
  })
  return {
    level,
    installed: input.installed,
    recommendMin: picked.recommendMin,
    requiredMin: picked.requiredMin,
    stale: input.stale === true,
    upgradeHint: 'orca plugin update local.grape-orca'
  }
}
