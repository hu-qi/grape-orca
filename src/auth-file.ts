import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

export const AUTH_FILE_ENV = 'GRAPE_AUTH_FILE'
export const AUTH_DIR_PREFIX = 'grape-orca-tok-'
export const AUTH_FILE_NAME = 'token'
export const AUTH_DIR_STALE_MS = 24 * 60 * 60 * 1000

interface AuthEntry {
  token: string
  dir: string
  file: string
}

let activeEntry: AuthEntry | null = null

function toggleMode(target: string, mode: number): void {
  try {
    chmodSync(target, mode)
  } catch {
    // Windows chmod is limited to readonly bits; directory isolation protects the file.
  }
}

function touchDir(dir: string): void {
  try {
    const now = new Date()
    utimesSync(dir, now, now)
  } catch {
    // Ignore best-effort mtime refresh failures.
  }
}

/** Write a token string to `target` with 0700 parent creation (if missing) and 0600 file permissions. */
export function writeAuthFileAt(file: string, token: string): { file: string; dir: string } {
  const target = String(file || '')
  if (!target) throw new Error('Token file path is empty')
  const dir = dirname(target)
  let created = false
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    created = true
  }
  writeFileSync(target, String(token ?? ''), { mode: 0o600 })
  toggleMode(target, 0o600)
  if (created) toggleMode(dir, 0o700)
  return { file: target, dir }
}

/** Ensure an ephemeral 0700/0600 GRAPE_AUTH_FILE exists for the current token and clean up rotated ones. */
export function ensureAuthFile(token: string, baseDir: string = tmpdir()): string {
  const value = String(token || '').trim()
  if (!value) {
    disposeAuthFiles()
    return ''
  }
  if (activeEntry && activeEntry.token === value && existsSync(activeEntry.file)) {
    touchDir(activeEntry.dir)
    return activeEntry.file
  }
  if (activeEntry) {
    try {
      rmSync(activeEntry.dir, { recursive: true, force: true })
    } catch {
      // Already deleted.
    }
    activeEntry = null
  }
  const dir = mkdtempSync(join(baseDir, `${AUTH_DIR_PREFIX}${process.pid}-`))
  toggleMode(dir, 0o700)
  const { file } = writeAuthFileAt(join(dir, AUTH_FILE_NAME), value)
  activeEntry = { token: value, dir, file }
  return file
}

export function disposeAuthFiles(): void {
  if (!activeEntry) return
  try {
    rmSync(activeEntry.dir, { recursive: true, force: true })
  } catch {
    // Ignore cleanup errors on exit.
  }
  activeEntry = null
}

function isPidAlive(pid: number): boolean {
  if (!Number.isFinite(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

/** Sweep leftover token directories older than 24h whose owning pid is no longer alive. */
export function cleanupStaleAuthDirs(baseDir: string = tmpdir(), nowMs = Date.now()): number {
  let removed = 0
  let entries: string[]
  try {
    entries = readdirSync(baseDir)
  } catch {
    return 0
  }
  for (const name of entries) {
    if (!name.startsWith(AUTH_DIR_PREFIX)) continue
    const rest = name.slice(AUTH_DIR_PREFIX.length)
    const pid = Number.parseInt(rest.split('-', 1)[0] || '', 10)
    if (isPidAlive(pid)) continue
    const full = join(baseDir, name)
    try {
      const st = statSync(full)
      if (!st.isDirectory()) continue
      if (nowMs - st.mtimeMs < AUTH_DIR_STALE_MS) continue
      rmSync(full, { recursive: true, force: true })
      removed += 1
    } catch {
      // Skip busy/unreadable entries.
    }
  }
  return removed
}
