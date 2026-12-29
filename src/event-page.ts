import type { EventPageMeta } from './protocol'

export const EVENTS_PAGE_SIZE = 50
export const EVENTS_MAX_LIMIT = 200

export interface EventPageRequest {
  limit: number
  offset: number
}

export function sliceEvents<T>(
  events: T[],
  page: EventPageRequest
): { items: T[]; meta: EventPageMeta } {
  const total = events.length
  const offset = Math.max(0, Math.trunc(page.offset) || 0)
  const limit = Math.max(1, Math.trunc(page.limit) || 1)
  const items = events.slice(offset, offset + limit)
  return {
    items,
    meta: { limit, offset, total, hasMore: offset + items.length < total }
  }
}

export function mergeEventPages<T extends { seq?: number }>(prev: T[], next: T[]): T[] {
  const seen = new Set<number>()
  const out: T[] = []
  for (const item of [...prev, ...next]) {
    if (typeof item.seq === 'number' && Number.isFinite(item.seq)) {
      if (seen.has(item.seq)) continue
      seen.add(item.seq)
    }
    out.push(item)
  }
  return out.sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0))
}
