/**
 * Durable plugin-owned settings for Graphify.
 *
 * The file lives in the installation's DSH storage area, not in a project or
 * browser local storage. It keeps the last selected workspace, watcher
 * preference, and optional build-limit overrides.
 */
import { promises as fsp, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

const FILE_NAME = 'graphify_settings.json'
const NUMERIC_KEYS = ['maxFiles', 'maxFileBytes', 'maxSymbols', 'maxSymbolsPerFile', 'maxEdges', 'clusterThreshold']

export function storageDirectory() {
  const home = typeof process.env.DSH_HOME === 'string' && process.env.DSH_HOME.length > 0
    ? process.env.DSH_HOME
    : join(homedir(), '.dsh')
  return join(home, 'storages')
}

export function settingsFile() {
  return join(storageDirectory(), FILE_NAME)
}

export function normalizeStoredSettings(raw) {
  const input = raw !== null && typeof raw === 'object' ? raw : {}
  const output = {}
  if (typeof input.watch === 'boolean') output.watch = input.watch
  for (const key of NUMERIC_KEYS) {
    const value = Number(input[key])
    if (Number.isFinite(value)) output[key] = Math.trunc(value)
  }
  if (input.clusterMode === 'auto' || input.clusterMode === 'community' || input.clusterMode === 'directory') {
    output.clusterMode = input.clusterMode
  }
  if (typeof input.lastRoot === 'string' && input.lastRoot.length > 0) output.lastRoot = input.lastRoot
  return output
}

export function readSettingsSync() {
  try {
    const parsed = JSON.parse(readFileSync(settingsFile(), 'utf8'))
    return normalizeStoredSettings(parsed?.data ?? parsed)
  } catch {
    return {}
  }
}

export async function writeSettings(settings) {
  const file = settingsFile()
  const temp = file + '.tmp-' + process.pid + '-' + Date.now()
  await fsp.mkdir(dirname(file), { recursive: true, mode: 0o700 })
  try {
    await fsp.writeFile(temp, JSON.stringify({ v: 1, data: settings }, null, 2), { encoding: 'utf8', mode: 0o600 })
    await fsp.rename(temp, file)
  } catch (error) {
    try { await fsp.unlink(temp) } catch { /* nothing to clean */ }
    throw error
  }
}
