/**
 * Git-aware helpers for Graphify.
 *
 * All calls are local `git` invocations with a bounded timeout. A missing git
 * executable, a non-repository directory, or a failed command degrades to an
 * unavailable result rather than failing the graph build.
 */
import { execFileSync } from 'node:child_process'

const MAX_BUFFER = 8 * 1024 * 1024

function gitEnv() {
  return {
    ...process.env,
    GIT_TERMINAL_PROMPT: '0',
    GIT_OPTIONAL_LOCKS: '0',
    GIT_PAGER: 'cat',
  }
}

function runRaw(root, args, timeout = 8000) {
  try {
    return execFileSync('git', args, {
      cwd: root,
      encoding: 'utf8',
      maxBuffer: MAX_BUFFER,
      timeout,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'ignore'],
      env: gitEnv(),
    })
  } catch {
    return null
  }
}

function runTrimmed(root, args, timeout = 8000) {
  const output = runRaw(root, args, timeout)
  return output === null ? null : output.trim()
}

function statusLabel(code) {
  if (code === '??') return 'untracked'
  if (code === '!!') return 'ignored'
  if (code.includes('D')) return 'deleted'
  if (code.includes('R')) return 'renamed'
  if (code.includes('C')) return 'copied'
  if (code.includes('A')) return 'added'
  if (code === ' M' || code === 'M ') return 'modified'
  if (code.includes('M')) return 'modified'
  return 'changed'
}

function makeProjectPathMapper(root) {
  const prefix = runTrimmed(root, ['rev-parse', '--show-prefix']) ?? ''
  const normalizedPrefix = prefix.replace(/\\/g, '/').replace(/\/+$/, '')
  return (rawPath) => {
    let normalized = String(rawPath ?? '').replace(/\\/g, '/')
    if (normalizedPrefix.length > 0) {
      if (normalized === normalizedPrefix) return ''
      if (!normalized.startsWith(normalizedPrefix + '/')) return null
      normalized = normalized.slice(normalizedPrefix.length + 1)
    }
    return normalized.length > 0 ? normalized : null
  }
}

function parseStatusZ(output, mapPath) {
  if (typeof output !== 'string' || output.length === 0) return []
  const parts = output.split('\u0000')
  const changes = []
  let index = 0
  while (index < parts.length) {
    const entry = parts[index]
    index += 1
    if (typeof entry !== 'string' || entry.length < 4) continue
    const code = entry.slice(0, 2)
    let rawPath = entry.slice(3)
    if (code.includes('R') || code.includes('C')) {
      let original = parts[index]
      index += 1
      if (original === undefined) original = ''
    }
    if (code === '!!') continue
    const path = mapPath(rawPath)
    if (path === null) continue
    changes.push({ path, code, status: statusLabel(code) })
  }
  return changes
}

function parseNameStatus(output, mapPath) {
  if (typeof output !== 'string' || output.trim().length === 0) return []
  const changes = []
  for (const line of output.split(/\r?\n/)) {
    if (line.length === 0) continue
    const fields = line.split('\t')
    if (fields.length < 2) continue
    const code = fields[0].trim()
    let pathField = fields[1]
    if ((code.startsWith('R') || code.startsWith('C')) && fields.length >= 3) pathField = fields[2]
    const path = mapPath(pathField)
    if (path === null) continue
    changes.push({ path, code, status: statusLabel(code) })
  }
  return changes
}

export function isGitRepository(root) {
  const value = runTrimmed(root, ['rev-parse', '--is-inside-work-tree'])
  return value === 'true'
}

export function listGitChanges(root, since = '') {
  if (!isGitRepository(root)) {
    return { available: false, reason: 'not a git repository', changes: [] }
  }
  const mapPath = makeProjectPathMapper(root)
  const ref = typeof since === 'string' ? since.trim() : ''
  if (ref.length > 0) {
    const output = runRaw(root, ['diff', '--name-status', ref, '--'], 12000)
    if (output === null) return { available: true, error: 'git diff failed for ref: ' + ref, changes: [] }
    return { available: true, since: ref, changes: parseNameStatus(output, mapPath) }
  }
  const status = runRaw(root, ['status', '--porcelain=v1', '-z', '--untracked-files=all'])
  if (status === null) return { available: true, error: 'git status failed', changes: [] }
  return { available: true, since: '', changes: parseStatusZ(status, mapPath) }
}

export function collectGitInfo(root) {
  if (!isGitRepository(root)) {
    return { available: false, reason: 'not a git repository' }
  }
  const mapPath = makeProjectPathMapper(root)
  const branch = runTrimmed(root, ['branch', '--show-current']) || ''
  const head = runTrimmed(root, ['rev-parse', '--short', 'HEAD']) || ''
  const status = runRaw(root, ['status', '--porcelain=v1', '-z', '--untracked-files=all'])
  const changes = status === null ? [] : parseStatusZ(status, mapPath)
  const log = runRaw(root, ['log', '-n', '12', '--date=short', '--pretty=format:%h%x1f%an%x1f%ad%x1f%s'])
  const recentCommits = []
  if (typeof log === 'string') {
    for (const line of log.split(/\r?\n/)) {
      if (line.length === 0) continue
      const fields = line.split('\x1f')
      if (fields.length < 4) continue
      recentCommits.push({ hash: fields[0], author: fields[1], date: fields[2], subject: fields[3] })
    }
  }
  return {
    available: true,
    branch: branch.length > 0 ? branch : 'detached',
    head,
    changes,
    recentCommits,
    capturedAt: new Date().toISOString(),
  }
}
