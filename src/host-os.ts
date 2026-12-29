import { platform as osPlatform } from 'node:os'

export interface HostInfo {
  platform: NodeJS.Platform
  os: 'windows' | 'darwin' | 'linux'
  arch: string
  shell: string
  isWindows: boolean
}

/** Detect current host OS/arch/shell metadata for cross-platform scripts and feedback. */
export function detectHostInfo(
  platform: NodeJS.Platform = osPlatform(),
  arch: string = process.arch,
  env: NodeJS.ProcessEnv = process.env
): HostInfo {
  const isWindows = platform === 'win32'
  const os = isWindows ? 'windows' : platform === 'darwin' ? 'darwin' : 'linux'
  const shell = isWindows
    ? String(env.ComSpec || env.COMSPEC || 'powershell').split('\\').pop() || 'powershell'
    : String(env.SHELL || '').split('/').pop() || 'sh'
  return { platform, os, arch, shell, isWindows }
}

/** Normalize filesystem path separators for the target OS. */
export function normalizePath(p: string, isWindows = osPlatform() === 'win32'): string {
  const s = String(p || '').trim()
  return isWindows ? s.replace(/\//g, '\\') : s.replace(/\\/g, '/')
}
