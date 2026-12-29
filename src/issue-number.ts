// Unified validation/normalization for GitCode integer and Gitee alphanumeric issue numbers,
// plus issue search query sanitization.

export const ISSUE_NUMBER_RE = /^(?:[1-9]\d{0,15}|(?=.*[A-Za-z])[A-Za-z0-9]{1,32})$/
export const ISSUE_SEARCH_MAX = 64
export const ISSUE_SEARCH_PER_PAGE = 50

/** Normalize an issue number (rejects empty, `"0"`, whitespace, invalid chars). */
export function normalizeIssueNumber(raw: unknown): string {
  if (typeof raw === 'number') {
    return Number.isSafeInteger(raw) && raw > 0 ? String(raw) : ''
  }
  if (typeof raw !== 'string') return ''
  const s = raw.trim().replace(/^#/, '')
  return ISSUE_NUMBER_RE.test(s) ? s : ''
}

export function isValidIssueNumber(raw: unknown): boolean {
  return normalizeIssueNumber(raw) !== ''
}

/** Normalize search query for issue title/number filtering. */
export function normalizeIssueSearchQ(raw: unknown): string {
  return typeof raw === 'string' ? raw.trim() : ''
}

/** Reject control characters, overly long queries, or leading `-` (CLI flag smuggling). */
export function isValidIssueSearchQ(q: string): boolean {
  if (!q) return true
  if ([...q].length > ISSUE_SEARCH_MAX) return false
  if (q.startsWith('-')) return false
  return !/[\u0000-\u001f\u007f]/.test(q)
}
