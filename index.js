/**
 * Graphify — Host half.
 *
 * Builds the local knowledge graph, writes graphify-out/ (interactive HTML,
 * Obsidian vault, cluster wiki, graph.json, report), serves the panel API at
 * /graphify/api, and exposes the `graphify` agent tool over the same graph.
 *
 * No model calls, network requests, or Session writes are made by this plugin.
 */
import { existsSync, realpathSync, statSync } from 'node:fs'
import { promises as fsp } from 'node:fs'
import { spawn } from 'node:child_process'
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  GENERATOR,
  buildProjectGraph,
  explainGraphNode,
  findGraphPath,
  normalizeConfig,
  searchGraphNodes,
} from './graphify.js'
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
  let lastRoot = ''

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
    lastRoot = root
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
      const graph = buildProjectGraph(root, cfg, { ignoreDirs: [PLUGIN_DIR] })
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
    if (cached !== undefined) return cached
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
    lines.push('Next: use action "overview", "query", "explain", or "path".')
    return capText(lines.join('\n'))
  }

  function toolOverview(entry, root) {
    const graph = entry.graph
    const stats = graph.stats
    const lines = []
    lines.push('Graphify overview for ' + graph.project.name + ' (' + root + ')')
    lines.push('Files: ' + formatNumber(stats.files) + ' · symbols: ' + formatNumber(stats.symbols) + ' · nodes: ' + formatNumber(stats.nodes) + ' · edges: ' + formatNumber(stats.edges) + ' · clusters: ' + formatNumber(stats.clusters))
    lines.push('Generated: ' + stats.generatedAt + ' · cluster method: ' + stats.clusterMethod)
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
      + '"overview" returns stats, clusters, god nodes, and suggested questions; "query" searches nodes; "explain" returns a node with its incoming and outgoing connections; "path" finds a route between two nodes. '
      + 'Use "root" for the project directory; it defaults to the workspace last used in the Graphify panel. Overview/query/explain/path build the graph automatically when no graph exists. '
      + 'Edges are local textual heuristics, not an LLM analysis; verify inferred call edges against source.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        action: { type: 'string', enum: ['build', 'overview', 'query', 'explain', 'path'], description: 'Operation to perform; default overview.' },
        root: { type: 'string', description: 'Project directory. Relative paths resolve against the last workspace used by Graphify.' },
        query: { type: 'string', description: 'Search text for action "query"; also accepted as a fallback target for "explain".' },
        target: { type: 'string', description: 'Node id, label, or path for action "explain".' },
        from: { type: 'string', description: 'Start node id, label, or path for action "path".' },
        to: { type: 'string', description: 'End node id, label, or path for action "path".' },
        limit: { type: 'integer', minimum: 1, maximum: 25, description: 'Result cap for action "query" (default 10).' },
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
        const action = ['build', 'overview', 'query', 'explain', 'path'].includes(args.action) ? args.action : 'overview'
        const root = resolveRoot(args.root)
        if (action === 'build') {
          const entry = await buildToDisk(root)
          return { ok: true, text: buildSummary(entry, root) }
        }
        const entry = await ensureGraph(root)
        let text
        if (action === 'query') text = toolQuery(entry, args, root)
        else if (action === 'explain') text = toolExplain(entry, args)
        else if (action === 'path') text = toolPath(entry, args)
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
      text: () => [
        'Graphify is available as the `graphify` tool for project comprehension.',
        'For broad architecture or "where is this / what connects these" questions, prefer `graphify` actions ("overview", "query", "explain", "path") before reading many raw files.',
        '`action: "build"` refreshes graphify-out/ with graph.html, an Obsidian vault, a cluster wiki, graph.json, and GRAPH_REPORT.md. Overview/query/explain/path build automatically when the graph is missing.',
        'Graphify call and document-mention edges are inferred heuristics; verify important claims against the source files.',
      ].join(' '),
    }), 'graphify: system prompt')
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
      caches.clear()
      inflight.clear()
    }
  }, 'graphify: API')
}
