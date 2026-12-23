/**
 * Graphify — Host half.
 *
 * Builds the local knowledge graph, writes graphify-out/ (interactive HTML,
 * Obsidian vault, cluster wiki, graph.json, report), serves the panel API at
 * /graphify/api, and exposes the `graphify` agent tool over the same graph.
 *
 * Graph building is local. The optional `enrich` action makes explicit model
 * requests through the DSH LLM service to summarize clusters; it is never run
 * as part of a normal build, state read, watcher rebuild, or query.
 */
import { existsSync, realpathSync, statSync, watch as fsWatch } from 'node:fs'
import { promises as fsp } from 'node:fs'
import { spawn } from 'node:child_process'
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  GENERATOR,
  analyzeImpact,
  buildProjectGraph,
  explainGraphNode,
  findGraphPath,
  normalizeConfig,
  searchGraphNodes,
} from './graphify.js'
import { listGitChanges } from './git.js'
import { buildSemanticIndex, semanticSearch } from './semantic.js'
import { normalizeStoredSettings, readSettingsSync, writeSettings } from './settings.js'
import { OUTPUT_DIR, writeGraphOutputs } from './export.js'

export const name = 'graphify'
export const inject = ['tools', 'webServer']

const API_PREFIX = '/graphify'
const PLUGIN_DIR = dirname(fileURLToPath(import.meta.url))
const MAX_BODY_BYTES = 64 * 1024
const MAX_TOOL_TEXT = 14000
const CACHE_LIMIT = 8

const DEFAULT_OUTPUT_FILES = {
  graphJson: 'graph.json',
  html: 'graph.html',
  report: 'GRAPH_REPORT.md',
  obsidian: 'obsidian/Graphify.md',
  canvas: 'obsidian/graph.canvas',
  wiki: 'wiki/index.md',
  wikiGodNodes: 'wiki/god-nodes.md',
}

const CONTENT_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.canvas': 'application/json; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
}

function messageOf(error) {
  if (error !== null && typeof error === 'object' && typeof error.message === 'string') return error.message
  return String(error)
}

function errorWithCode(message, code) {
  const error = new Error(message)
  error.code = code
  return error
}

function capText(text, limit = MAX_TOOL_TEXT) {
  if (text.length <= limit) return text
  return text.slice(0, limit - 1) + '\n… output truncated'
}

function isDirectory(path) {
  try {
    return statSync(path).isDirectory()
  } catch {
    return false
  }
}

function formatNumber(value) {
  return Number(value ?? 0).toLocaleString('en-US')
}

function listWorkspaceEntries(ctx) {
  const entries = []
  const seen = new Set()
  try {
    const registry = ctx.get('workspaceRegistry')
    if (registry === null || registry === undefined || typeof registry.list !== 'function') return entries
    const list = registry.list()
    if (!Array.isArray(list)) return entries
    for (const workspace of list) {
      if (workspace === null || typeof workspace !== 'object' || typeof workspace.path !== 'string') continue
      if (!isDirectory(workspace.path)) continue
      const path = realpathSync(workspace.path)
      const key = path.toLowerCase()
      if (seen.has(key)) continue
      seen.add(key)
      entries.push({
        id: typeof workspace.id === 'string' ? workspace.id : path,
        title: typeof workspace.title === 'string' && workspace.title.trim().length > 0 ? workspace.title : basename(path),
        path,
        updatedAt: typeof workspace.updatedAt === 'string' ? workspace.updatedAt : '',
      })
    }
  } catch {
    /* Workspace discovery is optional; the panel still accepts a typed path. */
  }
  entries.sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || left.title.localeCompare(right.title, 'en'))
  return entries
}

function readJsonBody(req) {
  return new Promise((resolvePromise, rejectPromise) => {
    const chunks = []
    let total = 0
    let failed = false
    req.on('data', (chunk) => {
      if (failed) return
      total += chunk.length
      if (total > MAX_BODY_BYTES) {
        failed = true
        rejectPromise(errorWithCode('request body is too large', 'bad-request'))
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      if (failed) return
      const text = Buffer.concat(chunks).toString('utf8').trim()
      if (text.length === 0) {
        resolvePromise({})
        return
      }
      try {
        const value = JSON.parse(text)
        resolvePromise(value !== null && typeof value === 'object' ? value : {})
      } catch {
        rejectPromise(errorWithCode('invalid JSON body', 'bad-request'))
      }
    })
    req.on('error', (error) => {
      if (failed) return
      failed = true
      rejectPromise(error)
    })
  })
}

export function apply(ctx, config) {
  const cfg = normalizeConfig(config)
  const caches = new Map()
  const inflight = new Map()
  let storedSettings = readSettingsSync()
  let lastRoot = typeof storedSettings.lastRoot === 'string' && storedSettings.lastRoot.length > 0 && isDirectory(storedSettings.lastRoot)
    ? realpathSync(storedSettings.lastRoot)
    : ''
  let settingsWrite = Promise.resolve()
  let semanticCache = { root: '', generatedAt: '', index: null }
  let watcher = null
  let watcherRoot = ''
  let watchTimer = null
  const SETTINGS_OVERRIDE_KEYS = ['maxFiles', 'maxFileBytes', 'maxSymbols', 'maxSymbolsPerFile', 'maxEdges', 'clusterThreshold', 'clusterMode']

  function effectiveConfig() {
    const merged = { ...cfg }
    for (const key of SETTINGS_OVERRIDE_KEYS) {
      if (storedSettings[key] !== undefined) merged[key] = storedSettings[key]
    }
    return normalizeConfig(merged)
  }

  function settingsView() {
    const effective = effectiveConfig()
    return {
      watch: storedSettings.watch === true,
      maxFiles: effective.maxFiles,
      maxFileBytes: effective.maxFileBytes,
      maxSymbols: effective.maxSymbols,
      maxSymbolsPerFile: effective.maxSymbolsPerFile,
      maxEdges: effective.maxEdges,
      clusterMode: effective.clusterMode,
      clusterThreshold: effective.clusterThreshold,
    }
  }

  function enqueueSettingsWrite() {
    const snapshot = { ...storedSettings }
    settingsWrite = settingsWrite.catch(() => {}).then(() => writeSettings(snapshot))
    return settingsWrite
  }

  function sanitizeSettingsPatch(patch) {
    const input = patch !== null && typeof patch === 'object' ? patch : {}
    const next = { ...storedSettings }
    if (typeof input.watch === 'boolean') next.watch = input.watch
    for (const key of ['maxFiles', 'maxFileBytes', 'maxSymbols', 'maxSymbolsPerFile', 'maxEdges', 'clusterThreshold']) {
      if (input[key] !== undefined && Number.isFinite(Number(input[key]))) next[key] = Math.trunc(Number(input[key]))
    }
    if (input.clusterMode === 'auto' || input.clusterMode === 'community' || input.clusterMode === 'directory') next.clusterMode = input.clusterMode
    if (typeof input.lastRoot === 'string' && input.lastRoot.length > 0 && isDirectory(input.lastRoot)) next.lastRoot = realpathSync(input.lastRoot)
    const normalized = normalizeStoredSettings(next)
    const effective = normalizeConfig({ ...cfg, ...normalized })
    return {
      ...normalized,
      maxFiles: effective.maxFiles,
      maxFileBytes: effective.maxFileBytes,
      maxSymbols: effective.maxSymbols,
      maxSymbolsPerFile: effective.maxSymbolsPerFile,
      maxEdges: effective.maxEdges,
      clusterThreshold: effective.clusterThreshold,
      clusterMode: effective.clusterMode,
      watch: normalized.watch === true,
      lastRoot: normalized.lastRoot ?? '',
    }
  }

  function configuredRoot() {
    if (typeof cfg.projectDir !== 'string' || cfg.projectDir.trim().length === 0) return null
    const candidate = isAbsolute(cfg.projectDir) ? cfg.projectDir : resolve(process.cwd(), cfg.projectDir)
    return isDirectory(candidate) ? realpathSync(candidate) : null
  }

  function defaultRootValue() {
    const configured = configuredRoot()
    if (configured !== null) return configured
    const workspaces = listWorkspaceEntries(ctx)
    if (workspaces.length > 0) return workspaces[0].path
    const cwd = process.cwd()
    return isDirectory(cwd) ? realpathSync(cwd) : cwd
  }

  function rememberRoot(root) {
    if (lastRoot === root) return
    lastRoot = root
    storedSettings = { ...storedSettings, lastRoot: root }
    void enqueueSettingsWrite().catch(() => {
      /* The last-root preference is a convenience; failures are non-fatal. */
    })
    maybeUpdateWatcher()
  }

  function stopWatcher() {
    if (watchTimer !== null) {
      clearTimeout(watchTimer)
      watchTimer = null
    }
    if (watcher !== null) {
      try { watcher.close() } catch { /* already closed */ }
      watcher = null
    }
    watcherRoot = ''
  }

  function startWatcher(root) {
    stopWatcher()
    if (storedSettings.watch !== true || typeof root !== 'string' || root.length === 0 || !isDirectory(root)) return
    try {
      watcher = fsWatch(root, { recursive: true }, (_event, filename) => {
        if (storedSettings.watch !== true) return
        if (filename) {
          const normalized = String(filename).replace(/\\/g, '/')
          const parts = normalized.split('/')
          if (parts.some((part) => ['graphify-out', '.git', 'node_modules', '.dsh', 'dist', 'build'].includes(part))) return
        }
        if (watchTimer !== null) clearTimeout(watchTimer)
        watchTimer = setTimeout(() => {
          watchTimer = null
          if (storedSettings.watch !== true || !isDirectory(root)) return
          buildToDisk(root).catch(() => {
            /* A transient build failure leaves the previous graph in place. */
          })
        }, 1500)
      })
      watcher.on('error', () => {
        stopWatcher()
      })
      watcherRoot = root
    } catch {
      stopWatcher()
    }
  }

  function maybeUpdateWatcher() {
    if (storedSettings.watch !== true || lastRoot.length === 0 || !isDirectory(lastRoot)) {
      stopWatcher()
      return
    }
    if (watcher !== null && watcherRoot === lastRoot) return
    startWatcher(lastRoot)
  }

  function resolveRoot(input) {
    let candidate = typeof input === 'string' ? input.trim() : ''
    if (candidate.length === 0) {
      candidate = lastRoot.length > 0 && isDirectory(lastRoot) ? lastRoot : defaultRootValue()
    } else if (!isAbsolute(candidate)) {
      const base = lastRoot.length > 0 && isDirectory(lastRoot) ? lastRoot : defaultRootValue()
      candidate = resolve(base, candidate)
    }
    const absolute = resolve(candidate)
    if (!isDirectory(absolute)) {
      throw errorWithCode('Project directory not found: ' + absolute, 'no-project')
    }
    return realpathSync(absolute)
  }

  function storeCache(root, entry) {
    caches.set(root, entry)
    if (caches.size > CACHE_LIMIT) {
      for (const key of caches.keys()) {
        if (key !== root && key !== lastRoot) {
          caches.delete(key)
          if (caches.size <= CACHE_LIMIT) break
        }
      }
    }
  }

  function outputsFor(entry) {
    if (entry !== null && typeof entry === 'object' && entry.outputs !== null && typeof entry.outputs === 'object' && entry.outputs.files !== null && typeof entry.outputs.files === 'object') {
      return entry.outputs.files
    }
    return { ...DEFAULT_OUTPUT_FILES }
  }

  function statePayload(root, entry, busy) {
    if (entry === null || entry === undefined) {
      return {
        ok: true,
        root,
        generated: false,
        busy: busy === true,
        project: { name: basename(root), root },
        outputs: { ...DEFAULT_OUTPUT_FILES },
      }
    }
    return {
      ok: true,
      root,
      generated: true,
      busy: busy === true,
      project: entry.graph.project,
      graph: entry.graph,
      outputs: outputsFor(entry),
      outputDir: join(root, OUTPUT_DIR),
    }
  }

  async function readGraphFromDisk(root) {
    const file = join(root, OUTPUT_DIR, 'graph.json')
    if (!existsSync(file)) return null
    try {
      const text = await fsp.readFile(file, 'utf8')
      const graph = JSON.parse(text)
      if (graph === null || typeof graph !== 'object' || !Array.isArray(graph.nodes) || !Array.isArray(graph.edges)) return null
      if (graph.generator !== GENERATOR) return null
      return { graph, outputs: { files: { ...DEFAULT_OUTPUT_FILES } } }
    } catch {
      return null
    }
  }

  async function loadCachedOrDisk(root) {
    const cached = caches.get(root)
    if (cached !== undefined) return cached
    if (inflight.has(root)) {
      try {
        return await inflight.get(root)
      } catch {
        /* A failed build is reported by the build request; fall through to disk. */
      }
    }
    const disk = await readGraphFromDisk(root)
    if (disk !== null) storeCache(root, disk)
    return disk
  }

  function buildToDisk(root) {
    if (inflight.has(root)) return inflight.get(root)
    const task = (async () => {
      const graph = buildProjectGraph(root, effectiveConfig(), { ignoreDirs: [PLUGIN_DIR] })
      const outputs = await writeGraphOutputs(root, graph)
      const entry = { graph, outputs }
      storeCache(root, entry)
      rememberRoot(root)
      return entry
    })().finally(() => {
      inflight.delete(root)
    })
    inflight.set(root, task)
    return task
  }

  async function ensureGraph(root) {
    const cached = caches.get(root)
    if (cached !== undefined) {
      rememberRoot(root)
      return cached
    }
    if (inflight.has(root)) return inflight.get(root)
    const disk = await readGraphFromDisk(root)
    if (disk !== null) {
      storeCache(root, disk)
      rememberRoot(root)
      return disk
    }
    return buildToDisk(root)
  }

  async function stateFor(root) {
    const entry = await loadCachedOrDisk(root)
    rememberRoot(root)
    return statePayload(root, entry, inflight.has(root))
  }

  function buildSummary(entry, root) {
    const graph = entry.graph
    const stats = graph.stats
    const files = outputsFor(entry)
    const lines = []
    lines.push('Graphify built ' + root)
    lines.push('Files: ' + formatNumber(stats.files) + ' · symbols: ' + formatNumber(stats.symbols) + ' · nodes: ' + formatNumber(stats.nodes) + ' · edges: ' + formatNumber(stats.edges) + ' · clusters: ' + formatNumber(stats.clusters))
    lines.push('Wrote:')
    lines.push('  - ' + join(OUTPUT_DIR, files.html) + ' (interactive graph)')
    lines.push('  - ' + join(OUTPUT_DIR, files.obsidian) + ' (open obsidian/ as an Obsidian vault)')
    lines.push('  - ' + join(OUTPUT_DIR, files.wiki) + ' (cluster wiki index)')
    lines.push('  - ' + join(OUTPUT_DIR, files.graphJson) + ' (persistent graph data)')
    lines.push('  - ' + join(OUTPUT_DIR, files.report) + ' (Markdown report)')
    if (graph.stats.skipped !== null && typeof graph.stats.skipped === 'object') {
      const skipped = graph.stats.skipped
      const notes = []
      if (skipped.symbolsTruncated) notes.push(formatNumber(skipped.symbolsTruncated) + ' symbols omitted by the cap')
      if (skipped.edgesTruncated) notes.push(formatNumber(skipped.edgesTruncated) + ' edges omitted by the cap')
      if (skipped.symbolsTruncated || skipped.edgesTruncated) lines.push('Limits: ' + notes.join('; ') + '.')
    }
    lines.push('Top clusters: ' + (graph.clusters ?? []).slice(0, 5).map((cluster) => cluster.name + ' (' + String(cluster.fileCount) + ' files, ' + String(cluster.symbolCount) + ' symbols)').join('; '))
    if (graph.git !== null && graph.git !== undefined && graph.git.available === true) {
      lines.push('Git: branch ' + graph.git.branch + ' · HEAD ' + (graph.git.head || '(no commits)') + ' · ' + String(graph.git.changes?.length ?? 0) + ' uncommitted change(s)')
    }
    lines.push('Next: use action "overview", "query", "semantic", "explain", "path", "changed", "impact", or "enrich".')
    return capText(lines.join('\n'))
  }

  function toolOverview(entry, root) {
    const graph = entry.graph
    const stats = graph.stats
    const lines = []
    lines.push('Graphify overview for ' + graph.project.name + ' (' + root + ')')
    lines.push('Files: ' + formatNumber(stats.files) + ' · symbols: ' + formatNumber(stats.symbols) + ' · nodes: ' + formatNumber(stats.nodes) + ' · edges: ' + formatNumber(stats.edges) + ' · clusters: ' + formatNumber(stats.clusters))
    lines.push('Generated: ' + stats.generatedAt + ' · cluster method: ' + stats.clusterMethod)
    if (graph.git !== null && graph.git !== undefined && graph.git.available === true) {
      lines.push('Git: branch ' + graph.git.branch + ' · HEAD ' + (graph.git.head || '(no commits)') + ' · ' + String(graph.git.changes?.length ?? 0) + ' uncommitted change(s)')
    }
    const clusters = graph.clusters ?? []
    lines.push('Clusters (' + String(clusters.length) + '):')
    for (const cluster of clusters.slice(0, 15)) {
      lines.push('  - ' + cluster.name + ' [' + cluster.id + '] — ' + String(cluster.fileCount) + ' files, ' + String(cluster.symbolCount) + ' symbols, ' + String(cluster.externalConnections ?? 0) + ' external links')
    }
    if (clusters.length > 15) lines.push('  … ' + String(clusters.length - 15) + ' more clusters in graph.json')
    lines.push('God nodes:')
    for (const god of (graph.godNodes ?? []).slice(0, 10)) {
      const label = god.type === 'file'
        ? god.path
        : god.label + ' (' + god.path + (god.line !== undefined ? ':' + String(god.line) : '') + ')'
      lines.push('  - ' + label + ' (' + god.type + '/' + god.category + ', cluster ' + god.cluster + ', ' + String(god.connections) + ' connections)')
    }
    if ((graph.surprisingConnections ?? []).length > 0) {
      lines.push('Cross-cluster links:')
      for (const surprise of graph.surprisingConnections.slice(0, 6)) {
        const sourceWhere = surprise.sourcePath ? ' [' + surprise.sourcePath + (surprise.sourceLine !== undefined ? ':' + String(surprise.sourceLine) : '') + ']' : ''
        const targetWhere = surprise.targetPath ? ' [' + surprise.targetPath + (surprise.targetLine !== undefined ? ':' + String(surprise.targetLine) : '') + ']' : ''
        lines.push('  - ' + surprise.sourceLabel + sourceWhere + ' (' + surprise.sourceCluster + ') -> ' + surprise.targetLabel + targetWhere + ' (' + surprise.targetCluster + ') [' + surprise.type + ', weight ' + String(surprise.weight) + ']')
      }
    }
    if ((graph.suggestedQuestions ?? []).length > 0) {
      lines.push('Suggested questions:')
      for (const question of graph.suggestedQuestions) lines.push('  - ' + question)
    }
    lines.push('Use action "query" with a term, "explain" with a node id or label, or "path" with from and to.')
    return capText(lines.join('\n'))
  }

  function toolQuery(entry, args, root) {
    const query = typeof args.query === 'string' && args.query.trim().length > 0
      ? args.query.trim()
      : (typeof args.target === 'string' ? args.target.trim() : '')
    if (query.length === 0) return 'graphify query needs a query term.'
    const limit = Number.isInteger(args.limit) && args.limit > 0 ? Math.min(args.limit, 25) : 10
    const matches = searchGraphNodes(entry.graph, query, limit)
    if (matches.length === 0) return 'Graphify search for "' + query + '" in ' + entry.graph.project.name + ' found no nodes. Try a shorter term or action "overview".'
    const lines = ['Graphify search for "' + query + '" in ' + entry.graph.project.name + ' — ' + String(matches.length) + ' shown:']
    matches.forEach((node, index) => {
      const cluster = (entry.graph.clusters ?? []).find((item) => item.id === node.cluster)
      const where = node.path + (node.line !== undefined ? ':' + String(node.line) : '')
      lines.push(String(index + 1) + '. [' + node.type + '/' + node.category + '] ' + node.label + ' — ' + where + ' · cluster ' + (cluster ? cluster.name : node.cluster) + ' · ' + String(node.connections ?? 0) + ' connections')
      lines.push('   id: ' + node.id)
      if (node.summary) lines.push('   ' + node.summary.slice(0, 220))
    })
    lines.push('Use action "explain" with a node id or label for its incoming and outgoing links.')
    return capText(lines.join('\n'))
  }

  function toolExplain(entry, args) {
    const target = typeof args.target === 'string' && args.target.trim().length > 0
      ? args.target.trim()
      : (typeof args.query === 'string' ? args.query.trim() : '')
    if (target.length === 0) return 'graphify explain needs a target node id or label.'
    const result = explainGraphNode(entry.graph, target)
    if (result.found !== true) {
      return 'Graphify could not find a node for "' + target + '". Use action "query" to search first.'
    }
    const node = result.node
    const lines = []
    lines.push('Graphify: ' + node.label)
    lines.push('id: ' + node.id)
    lines.push('type: ' + node.type + '/' + node.category + ' · path: ' + node.path + (node.line !== undefined ? ':' + String(node.line) : ''))
    lines.push('cluster: ' + (result.cluster ? result.cluster.name : node.cluster) + ' · connections: ' + String(node.connections ?? 0) + ' (in ' + String(result.incomingTotal) + ', out ' + String(result.outgoingTotal) + ')')
    if (node.summary) lines.push('summary: ' + node.summary)
    if (result.candidates.length > 0) {
      lines.push('Other candidates with this name: ' + result.candidates.slice(0, 6).map((item) => item.id).join('; '))
    }
    lines.push('Outgoing:')
    if (result.outgoing.length === 0) lines.push('  (none)')
    for (const link of result.outgoing.slice(0, 14)) {
      lines.push('  - ' + link.type + ' -> ' + link.node.label + ' (' + link.node.path + (link.node.line !== undefined ? ':' + String(link.node.line) : '') + ')' + (link.weight > 1 ? ' ×' + String(link.weight) : ''))
    }
    if (result.outgoingTotal > 14) lines.push('  … ' + String(result.outgoingTotal - 14) + ' more outgoing links')
    lines.push('Incoming:')
    if (result.incoming.length === 0) lines.push('  (none)')
    for (const link of result.incoming.slice(0, 14)) {
      lines.push('  - ' + link.type + ' <- ' + link.node.label + ' (' + link.node.path + (link.node.line !== undefined ? ':' + String(link.node.line) : '') + ')' + (link.weight > 1 ? ' ×' + String(link.weight) : ''))
    }
    if (result.incomingTotal > 14) lines.push('  … ' + String(result.incomingTotal - 14) + ' more incoming links')
    lines.push('Call and mention edges are inferred; verify them against the source before relying on them.')
    return capText(lines.join('\n'))
  }

  function toolPath(entry, args) {
    const from = typeof args.from === 'string' ? args.from.trim() : ''
    const to = typeof args.to === 'string' ? args.to.trim() : ''
    if (from.length === 0 || to.length === 0) return 'graphify path needs both "from" and "to" node ids or labels.'
    const result = findGraphPath(entry.graph, from, to)
    if (result.found !== true) return 'Graphify path from "' + from + '" to "' + to + '" failed: ' + (result.reason ?? 'not found') + '. Use action "query" to see available nodes.'
    const lines = ['Graphify path from "' + from + '" to "' + to + '" — ' + String(result.length) + ' hops:']
    result.path.forEach((step, index) => {
      const node = step.node
      lines.push(String(index + 1) + '. ' + node.label + ' [' + node.type + '/' + node.category + '] — ' + node.path + (node.line !== undefined ? ':' + String(node.line) : '') + ' · cluster ' + node.cluster)
      const edge = result.edges[index]
      if (edge !== undefined) {
        const direction = edge.source === node.id ? '->' : '<-'
        lines.push('   ' + direction + ' ' + edge.type + (edge.provenance ? ' (' + edge.provenance + ')' : ''))
      }
    })
    return capText(lines.join('\n'))
  }

  function semanticIndexFor(root, entry) {
    const generatedAt = entry?.graph?.stats?.generatedAt ?? ''
    if (semanticCache.root === root && semanticCache.generatedAt === generatedAt && semanticCache.index !== null) {
      return semanticCache.index
    }
    const index = buildSemanticIndex(root, entry.graph)
    semanticCache = { root, generatedAt, index }
    return index
  }

  function annotateGitChanges(graph, changes) {
    const files = new Map((graph.nodes ?? []).filter((node) => node.type === 'file').map((node) => [node.path, node]))
    return changes.map((change) => {
      const node = files.get(change.path)
      return { ...change, nodeId: node !== undefined ? node.id : null, cluster: node !== undefined ? node.cluster : null }
    })
  }

  function toolSemantic(entry, args, root) {
    const query = typeof args.query === 'string' && args.query.trim().length > 0
      ? args.query.trim()
      : (typeof args.target === 'string' ? args.target.trim() : '')
    if (query.length === 0) return 'graphify semantic needs a query term.'
    const limit = Number.isInteger(args.limit) && args.limit > 0 ? Math.min(args.limit, 25) : 10
    const index = semanticIndexFor(root, entry)
    const matches = semanticSearch(entry.graph, index, query, limit)
    if (matches.length === 0) {
      return 'Graphify semantic search for "' + query + '" in ' + entry.graph.project.name + ' found no nodes. This is local BM25 (labels, paths, summaries, file text), not an embedding model.'
    }
    const lines = ['Graphify semantic search (local BM25) for "' + query + '" in ' + entry.graph.project.name + ' — ' + String(matches.length) + ' shown:']
    matches.forEach((match, indexNumber) => {
      const node = match.node
      const cluster = (entry.graph.clusters ?? []).find((item) => item.id === node.cluster)
      const where = node.path + (node.line !== undefined ? ':' + String(node.line) : '')
      lines.push(String(indexNumber + 1) + '. [' + node.type + '/' + node.category + '] ' + node.label + ' — ' + where + ' · cluster ' + (cluster ? cluster.name : node.cluster) + ' · score ' + String(match.score))
      lines.push('   id: ' + node.id)
      if (node.summary) lines.push('   ' + node.summary.slice(0, 220))
    })
    lines.push('BM25 is lexical, not embedding-based. Use action "enrich" for optional LLM cluster summaries.')
    return capText(lines.join('\n'))
  }

  function toolChanged(entry, args, root) {
    const since = typeof args.since === 'string' ? args.since.trim() : ''
    let info
    if (since.length > 0) {
      const result = listGitChanges(root, since)
      if (result.available !== true) return 'Graphify git is unavailable: ' + (result.reason ?? 'not a git repository')
      if (result.error) return 'Graphify git error: ' + result.error
      info = { available: true, since, changes: annotateGitChanges(entry.graph, result.changes) }
    } else {
      info = entry.graph.git
      if (info === null || info === undefined || info.available !== true) {
        return 'Graphify git is unavailable: ' + ((info && info.reason) || 'not a git repository')
      }
    }
    const changes = Array.isArray(info.changes) ? info.changes : []
    const lines = []
    lines.push('Graphify changed files' + (since.length > 0 ? ' since ' + since : ' (uncommitted)') + ' for ' + entry.graph.project.name + ' — ' + String(changes.length) + ' change(s)')
    if (entry.graph.git && entry.graph.git.available && since.length === 0) {
      lines.push('Branch: ' + entry.graph.git.branch + ' · HEAD: ' + (entry.graph.git.head || '(no commits)'))
    }
    if (changes.length === 0) {
      lines.push(since.length > 0 ? 'No changes relative to ' + since + '.' : 'Working tree is clean.')
    }
    for (const change of changes.slice(0, 50)) {
      const cluster = change.cluster ? ' · cluster ' + change.cluster : ''
      const node = change.nodeId ? ' · node ' + change.nodeId : ' · not in graph'
      lines.push('  - ' + change.status + ' (' + change.code + ') ' + change.path + cluster + node)
    }
    if (changes.length > 50) lines.push('  … ' + String(changes.length - 50) + ' more')
    lines.push('Use action "impact" with a changed file or symbol to see what may depend on it.')
    return capText(lines.join('\n'))
  }

  function toolImpact(entry, args) {
    const target = typeof args.target === 'string' && args.target.trim().length > 0
      ? args.target.trim()
      : (typeof args.query === 'string' ? args.query.trim() : '')
    if (target.length === 0) return 'graphify impact needs a target node id, label, or path.'
    const depth = Number.isInteger(args.depth) ? Math.min(6, Math.max(1, args.depth)) : 3
    const result = analyzeImpact(entry.graph, target, { depth })
    if (result.found !== true) {
      const candidates = (result.candidates ?? []).map((item) => item.id).join('; ')
      return 'Graphify could not find a node for "' + target + '".' + (candidates.length > 0 ? ' Candidates: ' + candidates : ' Use action "query" to search.')
    }
    const node = result.node
    const lines = []
    lines.push('Graphify impact for ' + node.label + ' [' + node.type + '/' + node.category + '] — ' + node.path + (node.line !== undefined ? ':' + String(node.line) : ''))
    lines.push('Up to depth ' + String(depth) + ': ' + String(result.affectedCount) + ' affected node(s) across ' + String(result.files.length) + ' file(s).')
    if (result.affectedCount === 0) lines.push('No dependents were found in the traced directions.')
    for (const item of result.affected.slice(0, 60)) {
      const other = item.node
      lines.push('  - depth ' + String(item.distance) + ': [' + other.type + '/' + other.category + '] ' + other.label + ' — ' + other.path + (other.line !== undefined ? ':' + String(other.line) : '') + ' · cluster ' + other.cluster)
    }
    if (result.affectedCount > 60) lines.push('  … ' + String(result.affectedCount - 60) + ' more')
    if (result.clusters.length > 0) {
      lines.push('Clusters touched: ' + result.clusters.slice(0, 10).map((cluster) => cluster.name + ' (' + String(cluster.count) + ')').join(', '))
    }
    lines.push('Impact follows reverse non-containment edges (call/include/import/link/reference), starting from the target and its contained symbols when it is a file. Inferred call edges are heuristic; verify important dependents.')
    return capText(lines.join('\n'))
  }

  function clusterPrompt(graph, cluster) {
    const nodeById = new Map((graph.nodes ?? []).map((node) => [node.id, node]))
    const files = (graph.nodes ?? [])
      .filter((node) => node.type === 'file' && node.cluster === cluster.id)
      .sort((left, right) => (right.connections ?? 0) - (left.connections ?? 0) || left.path.localeCompare(right.path))
      .slice(0, 8)
    const symbols = (graph.nodes ?? [])
      .filter((node) => node.type === 'symbol' && node.cluster === cluster.id && ['function', 'class', 'method', 'struct', 'interface', 'label'].includes(node.category))
      .sort((left, right) => (right.connections ?? 0) - (left.connections ?? 0) || left.label.localeCompare(right.label))
      .slice(0, 10)
    const cross = []
    for (const edge of graph.edges ?? []) {
      if (edge.type === 'contains') continue
      const source = nodeById.get(edge.source)
      const target = nodeById.get(edge.target)
      if (source === undefined || target === undefined || source.cluster === target.cluster) continue
      if (source.cluster !== cluster.id && target.cluster !== cluster.id) continue
      cross.push({ edge, source, target })
    }
    cross.sort((left, right) => (right.edge.weight ?? 1) - (left.edge.weight ?? 1) || (right.source.connections ?? 0) + (right.target.connections ?? 0) - ((left.source.connections ?? 0) + (left.target.connections ?? 0)))
    const lines = []
    lines.push('Project: ' + graph.project.name)
    lines.push('Cluster: ' + cluster.name + ' (' + cluster.id + ') — ' + String(cluster.fileCount) + ' files, ' + String(cluster.symbolCount) + ' symbols, ' + String(cluster.externalConnections ?? 0) + ' external links')
    lines.push('Key files:')
    for (const file of files) lines.push('- ' + file.path + (file.summary ? ' — ' + file.summary.slice(0, 180) : ''))
    lines.push('Key symbols:')
    for (const symbol of symbols) lines.push('- ' + symbol.label + ' (' + symbol.category + ') in ' + symbol.path + (symbol.line !== undefined ? ':' + String(symbol.line) : '') + (symbol.summary ? ' — ' + symbol.summary.slice(0, 140) : ''))
    lines.push('Cross-cluster links:')
    for (const { edge, source, target } of cross.slice(0, 10)) {
      lines.push('- ' + source.label + ' -> ' + target.label + ' (' + edge.type + ')')
    }
    lines.push('')
    lines.push('Write 2-4 concise, factual sentences for an engineer that explain what this area owns, how it connects to other clusters, and the best file or symbol to inspect first. Use plain text without Markdown, headings, or bullet lists. Do not invent behavior that is not shown above.')
    return lines.join('\n').slice(0, 7000)
  }

  async function streamLlmText(llm, selection, prompt, maxTokens = 600) {
    if (llm === null || llm === undefined || typeof llm.stream !== 'function') {
      throw errorWithCode('LLM service is unavailable in this profile', 'llm-unavailable')
    }
    if (selection === null || selection === undefined || typeof selection.provider !== 'string' || selection.provider.length === 0 || typeof selection.model !== 'string' || selection.model.length === 0) {
      throw errorWithCode('No default model selection is available for Graphify enrichment', 'llm-unavailable')
    }
    const options = {
      provider: selection.provider,
      model: selection.model,
      maxTokens,
      temperature: 0.2,
      messages: [{ role: 'user', content: [{ type: 'text', text: prompt }] }],
    }
    if (selection.reasoningEffort !== undefined) options.reasoningEffort = selection.reasoningEffort
    const chunks = []
    for await (const chunk of llm.stream(options)) {
      if (chunk !== null && typeof chunk === 'object' && chunk.type === 'text-delta' && typeof chunk.text === 'string') {
        chunks.push(chunk.text)
      }
    }
    const text = chunks.join('').replace(/^```[a-zA-Z]*\n?/, '').replace(/```\s*$/, '').replace(/\s+/g, ' ').trim()
    if (text.length === 0) throw errorWithCode('The model returned no summary text', 'llm-failed')
    return text
  }

  async function enrichEntry(root, entry, args = {}) {
    const graph = entry.graph
    const clusters = Array.isArray(graph.clusters) ? graph.clusters : []
    const limit = Number.isInteger(args.limit) && args.limit > 0 ? Math.min(12, args.limit) : 3
    const force = args.force === true
    const targets = clusters
      .filter((cluster) => force || typeof cluster.summary !== 'string' || cluster.summary.length === 0)
      .sort((left, right) => (right.fileCount + right.symbolCount) - (left.fileCount + left.symbolCount) || left.name.localeCompare(right.name))
      .slice(0, limit)
    if (targets.length === 0) return { enriched: 0, skipped: true, reason: 'All clusters already have summaries.', results: [] }
    const llm = ctx.get('llm')
    let selection = null
    try {
      const selector = ctx.get('agentDefaultModel')
      if (selector !== null && selector !== undefined && typeof selector.currentSelection === 'function') selection = selector.currentSelection()
    } catch {
      selection = null
    }
    const summaries = []
    for (const cluster of targets) {
      const text = await streamLlmText(llm, selection, clusterPrompt(graph, cluster), 600)
      summaries.push({ cluster, text })
    }
    const generatedAt = new Date().toISOString()
    for (const { cluster, text } of summaries) {
      cluster.summary = text
      cluster.summaryGeneratedAt = generatedAt
      cluster.summaryProvider = selection.provider
      cluster.summaryModel = selection.model
    }
    graph.semantic = {
      ...(graph.semantic !== null && typeof graph.semantic === 'object' ? graph.semantic : {}),
      llm: {
        generatedAt,
        provider: selection.provider,
        model: selection.model,
        enrichedCount: summaries.length,
        totalSummaries: clusters.filter((cluster) => typeof cluster.summary === 'string' && cluster.summary.length > 0).length,
      },
    }
    entry.outputs = await writeGraphOutputs(root, graph)
    storeCache(root, entry)
    return {
      enriched: summaries.length,
      skipped: false,
      provider: selection.provider,
      model: selection.model,
      results: summaries.map(({ cluster }) => ({ id: cluster.id, name: cluster.name })),
    }
  }

  function graphPromptContext() {
    if (lastRoot.length === 0) return ''
    const entry = caches.get(lastRoot)
    if (entry === undefined || entry === null) return ''
    const graph = entry.graph
    const clusters = (graph.clusters ?? []).slice(0, 5).map((cluster) => cluster.name + ' (' + String(cluster.fileCount) + ' files/' + String(cluster.symbolCount) + ' symbols)').join(', ')
    const gods = (graph.godNodes ?? []).slice(0, 5).map((god) => (god.type === 'file' ? god.path : god.label)).join(', ')
    const git = graph.git !== null && graph.git !== undefined && graph.git.available === true
      ? ' Git: branch ' + graph.git.branch + ', HEAD ' + (graph.git.head || 'none') + ', ' + String(graph.git.changes?.length ?? 0) + ' uncommitted change(s).'
      : ''
    return 'Current Graphify graph for ' + (graph.project?.name ?? basename(lastRoot)) + ': ' + String(graph.stats?.files ?? 0) + ' files, ' + String(graph.stats?.symbols ?? 0) + ' symbols, ' + String(graph.stats?.clusters ?? 0) + ' clusters. Top clusters: ' + clusters + '. Key nodes: ' + gods + '.' + git
  }

  function parseCommandInput(rawInput) {
    let text = String(rawInput ?? '').trim()
    let root = ''
    const rootMatch = text.match(/(?:^|\s)--root(?:=|\s+)(?:"([^"]+)"|'([^']+)'|(\S+))/)
    if (rootMatch) {
      root = rootMatch[1] ?? rootMatch[2] ?? rootMatch[3] ?? ''
      text = (text.slice(0, rootMatch.index) + ' ' + text.slice(rootMatch.index + rootMatch[0].length)).trim()
    }
    const actions = ['build', 'overview', 'query', 'semantic', 'ask', 'explain', 'path', 'changed', 'impact', 'enrich', 'help']
    let action = 'overview'
    let rest = text
    const lower = text.toLowerCase()
    for (const candidate of actions) {
      if (lower === candidate || lower.startsWith(candidate + ' ')) {
        action = candidate
        rest = text.slice(candidate.length).trim()
        break
      }
    }
    if (lower.length > 0 && !actions.some((candidate) => lower === candidate || lower.startsWith(candidate + ' '))) {
      action = 'query'
      rest = text
    }
    if (action === 'ask') action = 'semantic'
    return { action, rest, root }
  }

  function commandHelp() {
    return [
      'Graphify command:',
      '  /graphify [overview]',
      '  /graphify build',
      '  /graphify query <text>',
      '  /graphify semantic <text>   (or: ask <text>; local BM25)',
      '  /graphify explain <node>',
      '  /graphify path <from> -> <to>',
      '  /graphify changed [since-ref]',
      '  /graphify impact <node>',
      '  /graphify enrich [limit] [--force]   (makes model requests)',
      'Add --root <path> to target another project; otherwise the last Graphify workspace is used.',
    ].join('\n')
  }

  async function handleGraphifyCommand(rawInput) {
    try {
      const parsed = parseCommandInput(rawInput)
      if (parsed.action === 'help') return { kind: 'success', text: commandHelp() }
      const root = resolveRoot(parsed.root)
      if (parsed.action === 'build') {
        const entry = await buildToDisk(root)
        return { kind: 'success', text: buildSummary(entry, root) }
      }
      const entry = await ensureGraph(root)
      if (parsed.action === 'enrich') {
        const limitMatch = parsed.rest.match(/\d+/)
        const limit = limitMatch === null ? 3 : Number(limitMatch[0])
        const force = /--force\b/.test(parsed.rest)
        const info = await enrichEntry(root, entry, { limit, force })
        if (info.skipped === true) return { kind: 'success', text: 'Graphify enrichment skipped: ' + info.reason }
        return { kind: 'success', text: 'Graphify enriched ' + String(info.enriched) + ' cluster(s) with ' + info.provider + '/' + info.model + '. Rebuilt wiki, Obsidian notes, graph.json, graph.html, and report.' }
      }
      let text
      if (parsed.action === 'query') text = toolQuery(entry, { query: parsed.rest }, root)
      else if (parsed.action === 'semantic') text = toolSemantic(entry, { query: parsed.rest }, root)
      else if (parsed.action === 'explain') text = toolExplain(entry, { target: parsed.rest })
      else if (parsed.action === 'path') {
        const parts = parsed.rest.split(/\s*(?:->|\|)\s*/)
        if (parts.length < 2) return { kind: 'error', text: 'graphify path needs: /graphify path <from> -> <to>' }
        text = toolPath(entry, { from: parts[0], to: parts.slice(1).join(' -> ') })
      } else if (parsed.action === 'changed') text = toolChanged(entry, { since: parsed.rest }, root)
      else if (parsed.action === 'impact') text = toolImpact(entry, { target: parsed.rest })
      else text = toolOverview(entry, root)
      return { kind: 'success', text }
    } catch (error) {
      return { kind: 'error', text: 'graphify: ' + messageOf(error) }
    }
  }

  function toolTextForError(error) {
    const code = error !== null && typeof error === 'object' ? error.code : undefined
    if (code === 'no-project') return 'graphify failed: ' + messageOf(error)
    return 'graphify failed: ' + messageOf(error)
  }

  const graphifyTool = {
    name: 'graphify',
    description:
      'Build and query a local knowledge graph of a project: files, symbols, includes/imports, links, mentions, and inferred call edges. '
      + 'Actions: "build" scans a project and writes graphify-out/ (interactive graph.html, Obsidian vault, cluster wiki, graph.json, GRAPH_REPORT.md); '
      + '"overview" returns stats, clusters, god nodes, git state, and suggested questions; "query" searches labels, paths, and summaries; '
      + '"semantic" performs local BM25 search over labels, paths, summaries, and file text; "explain" returns a node with incoming and outgoing connections; '
      + '"path" finds a route between two nodes; "changed" lists uncommitted changes or changes since a git ref; '
      + '"impact" finds reverse dependencies that may break when a node changes; "enrich" optionally asks the default model for concise cluster summaries, which makes model requests and may cost tokens. '
      + 'Use "root" for the project directory; it defaults to the workspace last used in the Graphify panel. Non-build actions build the graph automatically when no graph exists. '
      + 'Edges are local textual heuristics, not an LLM analysis; verify inferred call edges against source.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        action: { type: 'string', enum: ['build', 'overview', 'query', 'semantic', 'explain', 'path', 'changed', 'impact', 'enrich'], description: 'Operation to perform; default overview.' },
        root: { type: 'string', description: 'Project directory. Relative paths resolve against the last workspace used by Graphify.' },
        query: { type: 'string', description: 'Search text for "query" or "semantic"; also accepted as a fallback target for "explain" or "impact".' },
        target: { type: 'string', description: 'Node id, label, or path for "explain" or "impact".' },
        from: { type: 'string', description: 'Start node id, label, or path for action "path".' },
        to: { type: 'string', description: 'End node id, label, or path for action "path".' },
        since: { type: 'string', description: 'Git ref for action "changed"; omit for uncommitted changes.' },
        depth: { type: 'integer', minimum: 1, maximum: 6, description: 'Reverse-dependency depth for action "impact" (default 3).' },
        force: { type: 'boolean', description: 'For action "enrich", regenerate summaries even for clusters that already have one.' },
        limit: { type: 'integer', minimum: 1, maximum: 25, description: 'Result cap for "query"/"semantic" (default 10), or cluster cap for "enrich" (default 3).' },
      },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          ok: { type: 'boolean' },
          text: { type: 'string' },
        },
        required: ['ok', 'text'],
      },
      render(_args, value) {
        return [{ type: 'text', text: value !== null && typeof value === 'object' && typeof value.text === 'string' ? value.text : 'graphify returned no text' }]
      },
    },
    isConcurrencySafe: () => false,
    async execute(rawArgs) {
      const args = rawArgs !== null && typeof rawArgs === 'object' ? rawArgs : {}
      try {
        const action = ['build', 'overview', 'query', 'semantic', 'explain', 'path', 'changed', 'impact', 'enrich'].includes(args.action) ? args.action : 'overview'
        const root = resolveRoot(args.root)
        if (action === 'build') {
          const entry = await buildToDisk(root)
          return { ok: true, text: buildSummary(entry, root) }
        }
        const entry = await ensureGraph(root)
        if (action === 'enrich') {
          const info = await enrichEntry(root, entry, args)
          if (info.skipped === true) return { ok: true, text: 'Graphify enrichment skipped: ' + info.reason }
          return { ok: true, text: 'Graphify enriched ' + String(info.enriched) + ' cluster(s) with ' + info.provider + '/' + info.model + ': ' + info.results.map((item) => item.name).join(', ') + '. Wiki, Obsidian notes, graph.json, graph.html, and report were rebuilt.' }
        }
        let text
        if (action === 'query') text = toolQuery(entry, args, root)
        else if (action === 'semantic') text = toolSemantic(entry, args, root)
        else if (action === 'explain') text = toolExplain(entry, args)
        else if (action === 'path') text = toolPath(entry, args)
        else if (action === 'changed') text = toolChanged(entry, args, root)
        else if (action === 'impact') text = toolImpact(entry, args)
        else text = toolOverview(entry, root)
        return { ok: true, text }
      } catch (error) {
        return { ok: false, text: toolTextForError(error) }
      }
    },
  }

  ctx.effect(() => ctx.tools.register(graphifyTool), 'graphify: agent tool')

  const systemPrompt = ctx.get('systemPrompt')
  if (systemPrompt !== null && systemPrompt !== undefined && typeof systemPrompt.section === 'function') {
    ctx.effect(() => systemPrompt.section({
      name: 'graphify:graph',
      order: 690,
      text: () => {
        const lines = [
          'Graphify is available as the `graphify` tool for project comprehension.',
          'For broad architecture or "where is this / what connects these" questions, prefer `graphify` actions ("overview", "query", "semantic", "explain", "path", "changed", "impact") before reading many raw files.',
          '`action: "build"` refreshes graphify-out/ with graph.html, an Obsidian vault, a cluster wiki, graph.json, and GRAPH_REPORT.md. Non-build actions build automatically when the graph is missing.',
          '`action: "changed"` reads git status/ diffs, `"impact"` finds reverse dependencies, `"semantic"` is local BM25 search, and `"enrich"` is an optional model-call action for cluster summaries.',
          'Graphify call and document-mention edges are inferred heuristics; verify important claims against the source files.',
        ]
        const context = graphPromptContext()
        if (context.length > 0) lines.push(context)
        return lines.join(' ')
      },
    }), 'graphify: system prompt')
  }

  const commands = ctx.get('commands')
  if (commands !== null && commands !== undefined && typeof commands.register === 'function') {
    ctx.effect(() => commands.register({
      name: 'graphify',
      description: 'Build, search, explain, or inspect the local Graphify knowledge graph.',
      input: { hint: '[build|overview|query <text>|semantic <text>|explain <node>|path <a> -> <b>|changed [since]|impact <node>|enrich [n] [--force]] [--root <path>]' },
      handler: ({ rawInput }) => handleGraphifyCommand(rawInput),
    }), 'graphify: command')
  }

  maybeUpdateWatcher()
  if (lastRoot.length > 0 && isDirectory(lastRoot)) {
    void loadCachedOrDisk(lastRoot).catch(() => {
      /* Preload lets the prompt context include an existing graph without
         triggering a build on plugin startup. */
    })
  }

  ctx.effect(() => {
    const dispose = ctx.webServer.register({
      kind: 'prefix',
      path: API_PREFIX,
      async handler(req, res) {
        const send = (status, payload, headers = {}) => {
          res.writeHead(status, {
            'content-type': 'application/json; charset=utf-8',
            'cache-control': 'no-store',
            'x-content-type-options': 'nosniff',
            ...headers,
          })
          res.end(JSON.stringify(payload))
        }
        const sendFile = (content, contentType) => {
          res.writeHead(200, {
            'content-type': contentType,
            'cache-control': 'no-store',
            'x-content-type-options': 'nosniff',
          })
          res.end(content)
        }
        try {
          const url = new URL(String(req.url ?? '/'), 'http://localhost')
          const pathname = url.pathname.replace(/\/+$/, '')
          const method = req.method ?? 'GET'

          if (pathname.endsWith('/api/workspaces')) {
            if (method !== 'GET') {
              send(405, { ok: false, error: 'method not allowed' }, { allow: 'GET' })
              return
            }
            let defaultRoot = ''
            try {
              defaultRoot = lastRoot.length > 0 && isDirectory(lastRoot) ? lastRoot : defaultRootValue()
            } catch {
              defaultRoot = ''
            }
            send(200, {
              ok: true,
              defaultRoot,
              lastRoot,
              workspaces: listWorkspaceEntries(ctx),
              configuredRoot: configuredRoot() ?? '',
              cwd: process.cwd(),
              settings: settingsView(),
              watch: { enabled: storedSettings.watch === true, active: watcher !== null, root: watcherRoot },
            })
            return
          }

          if (pathname.endsWith('/api/state')) {
            if (method !== 'GET') {
              send(405, { ok: false, error: 'method not allowed' }, { allow: 'GET' })
              return
            }
            const root = resolveRoot(url.searchParams.get('root') ?? '')
            send(200, await stateFor(root))
            return
          }

          if (pathname.endsWith('/api/settings')) {
            if (method === 'GET') {
              send(200, {
                ok: true,
                settings: settingsView(),
                defaults: cfg,
                watch: { enabled: storedSettings.watch === true, active: watcher !== null, root: watcherRoot },
              })
              return
            }
            if (method !== 'POST') {
              send(405, { ok: false, error: 'method not allowed' }, { allow: 'GET, POST' })
              return
            }
            let body = {}
            try {
              body = await readJsonBody(req)
            } catch (error) {
              send(400, { ok: false, error: messageOf(error) })
              return
            }
            const previous = { ...storedSettings }
            const next = sanitizeSettingsPatch(body)
            storedSettings = next
            try {
              await enqueueSettingsWrite()
              maybeUpdateWatcher()
            } catch (error) {
              storedSettings = previous
              maybeUpdateWatcher()
              send(500, { ok: false, error: 'settings could not be saved: ' + messageOf(error) })
              return
            }
            send(200, {
              ok: true,
              settings: settingsView(),
              watch: { enabled: storedSettings.watch === true, active: watcher !== null, root: watcherRoot },
            })
            return
          }

          if (pathname.endsWith('/api/semantic')) {
            if (method !== 'GET') {
              send(405, { ok: false, error: 'method not allowed' }, { allow: 'GET' })
              return
            }
            const query = (url.searchParams.get('q') ?? '').trim()
            if (query.length === 0) {
              send(400, { ok: false, error: 'q is required' })
              return
            }
            const root = resolveRoot(url.searchParams.get('root') ?? '')
            const limitValue = Number.parseInt(url.searchParams.get('limit') ?? '', 10)
            const entry = await ensureGraph(root)
            const index = semanticIndexFor(root, entry)
            const matches = semanticSearch(entry.graph, index, query, Number.isFinite(limitValue) ? limitValue : 12)
            send(200, {
              ok: true,
              query,
              engine: 'bm25-local',
              results: matches.map((match) => ({
                id: match.node.id, label: match.node.label, type: match.node.type, category: match.node.category,
                path: match.node.path, line: match.node.line, cluster: match.node.cluster, score: match.score,
              })),
            })
            return
          }

          if (pathname.endsWith('/api/impact')) {
            if (method !== 'GET') {
              send(405, { ok: false, error: 'method not allowed' }, { allow: 'GET' })
              return
            }
            const target = (url.searchParams.get('target') ?? '').trim()
            if (target.length === 0) {
              send(400, { ok: false, error: 'target is required' })
              return
            }
            const root = resolveRoot(url.searchParams.get('root') ?? '')
            const depthValue = Number.parseInt(url.searchParams.get('depth') ?? '', 10)
            const entry = await ensureGraph(root)
            const result = analyzeImpact(entry.graph, target, { depth: Number.isFinite(depthValue) ? depthValue : 3 })
            if (result.found !== true) {
              send(404, { ok: false, error: 'node not found', candidates: result.candidates ?? [] })
              return
            }
            send(200, {
              ok: true,
              target: { id: result.node.id, label: result.node.label, path: result.node.path, line: result.node.line, type: result.node.type, category: result.node.category },
              depth: result.depth,
              affectedCount: result.affectedCount,
              affected: result.affected.map((item) => ({
                id: item.node.id, label: item.node.label, type: item.node.type, category: item.node.category,
                path: item.node.path, line: item.node.line, cluster: item.node.cluster, distance: item.distance,
              })),
              clusters: result.clusters,
              files: result.files,
              truncated: result.truncated,
            })
            return
          }

          if (pathname.endsWith('/api/enrich')) {
            if (method !== 'POST') {
              send(405, { ok: false, error: 'method not allowed' }, { allow: 'POST' })
              return
            }
            let body = {}
            try {
              body = await readJsonBody(req)
            } catch (error) {
              send(400, { ok: false, error: messageOf(error) })
              return
            }
            const root = resolveRoot(body.root)
            const entry = await ensureGraph(root)
            const args = {}
            if (Number.isInteger(body.limit)) args.limit = body.limit
            if (body.force === true) args.force = true
            const info = await enrichEntry(root, entry, args)
            send(200, { ...statePayload(root, entry, false), enrichment: info })
            return
          }

          if (pathname.endsWith('/api/build')) {
            if (method !== 'POST') {
              send(405, { ok: false, error: 'method not allowed' }, { allow: 'POST' })
              return
            }
            let body = {}
            try {
              body = await readJsonBody(req)
            } catch (error) {
              send(400, { ok: false, error: messageOf(error) })
              return
            }
            const root = resolveRoot(body.root)
            const entry = await buildToDisk(root)
            send(200, statePayload(root, entry, false))
            return
          }

          if (pathname.endsWith('/api/reveal')) {
            if (method !== 'POST') {
              send(405, { ok: false, error: 'method not allowed' }, { allow: 'POST' })
              return
            }
            let body = {}
            try {
              body = await readJsonBody(req)
            } catch (error) {
              send(400, { ok: false, error: messageOf(error) })
              return
            }
            if (body.target !== undefined && body.target !== 'output' && body.target !== 'obsidian' && body.target !== 'wiki') {
              send(400, { ok: false, error: 'target must be output, obsidian, or wiki' })
              return
            }
            const root = resolveRoot(body.root)
            const target = body.target === 'obsidian' ? 'obsidian' : body.target === 'wiki' ? 'wiki' : 'output'
            const directory = target === 'output'
              ? join(root, OUTPUT_DIR)
              : join(root, OUTPUT_DIR, target)
            if (!isDirectory(directory)) {
              send(404, { ok: false, error: 'output folder not found; build the graph first' })
              return
            }
            const command = process.platform === 'win32' ? 'explorer.exe' : process.platform === 'darwin' ? 'open' : 'xdg-open'
            try {
              const child = spawn(command, [directory], { detached: true, stdio: 'ignore', windowsHide: true })
              child.on('error', () => {
                /* The response has already been sent; the file manager is an OS convenience. */
              })
              child.unref()
            } catch (error) {
              send(500, { ok: false, error: 'could not open the folder: ' + messageOf(error) })
              return
            }
            send(200, { ok: true, target, path: directory })
            return
          }

          if (pathname.endsWith('/api/file')) {
            if (method !== 'GET') {
              send(405, { ok: false, error: 'method not allowed' }, { allow: 'GET' })
              return
            }
            const root = resolveRoot(url.searchParams.get('root') ?? '')
            const requested = url.searchParams.get('path') ?? ''
            if (requested.length === 0) {
              send(400, { ok: false, error: 'path is required' })
              return
            }
            const base = resolve(root, OUTPUT_DIR)
            const target = resolve(base, requested.replace(/[\\/]+/g, sep))
            const relation = relative(base, target)
            if (relation.length === 0 || relation.startsWith('..') || isAbsolute(relation)) {
              send(400, { ok: false, error: 'path must stay inside graphify-out/' })
              return
            }
            let stat
            try {
              stat = await fsp.stat(target)
            } catch {
              send(404, { ok: false, error: 'output file not found' })
              return
            }
            if (!stat.isFile()) {
              send(404, { ok: false, error: 'output file not found' })
              return
            }
            const content = await fsp.readFile(target)
            sendFile(content, CONTENT_TYPES[extname(target).toLowerCase()] ?? 'application/octet-stream')
            return
          }

          send(404, { ok: false, error: 'unknown graphify endpoint' })
        } catch (error) {
          const code = error !== null && typeof error === 'object' ? error.code : undefined
          send(code === 'no-project' || code === 'bad-request' ? 400 : 500, { ok: false, error: messageOf(error) })
        }
      },
    })
    return () => {
      dispose()
      stopWatcher()
      caches.clear()
      inflight.clear()
      semanticCache = { root: '', generatedAt: '', index: null }
    }
  }, 'graphify: API')
}
