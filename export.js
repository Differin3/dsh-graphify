/**
 * Graphify — output writers.
 *
 * Renders graph.json, a self-contained interactive graph.html, a Markdown
 * report, an Obsidian vault (notes + canvas), and a cluster-oriented wiki.
 */
import { promises as fs } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const OUTPUT_DIR = 'graphify-out'

const WEB_DIR = fileURLToPath(new URL('./web/', import.meta.url))
const EDGE_LABELS = {
  contains: 'contains',
  includes: 'includes',
  imports: 'imports',
  links: 'links',
  references: 'references',
  calls: 'calls',
  requires: 'imports',
}

function safeSegment(input, fallback = 'item') {
  let value = String(input ?? '')
    .replace(/[<>:"/\\|?*#^[\]\x00-\x1f]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[. ]+$/g, '')
  if (value.length === 0) value = fallback
  if (/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(value)) value = '_' + value
  if (value.length > 78) value = value.slice(0, 78)
  return value
}

function slugify(input, fallback = 'cluster') {
  const value = String(input ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return value.length > 0 ? value.slice(0, 60) : fallback
}

function yamlValue(value) {
  return JSON.stringify(String(value ?? ''))
}

function mdCode(text) {
  return '`' + String(text ?? '').replace(/`/g, 'ˋ').replace(/\r?\n/g, ' ') + '`'
}

function mdLabel(text) {
  return String(text ?? '')
    .replace(/[\r\n]+/g, ' ')
    .replace(/[\[\]]/g, (character) => (character === '[' ? '(' : ')'))
    .replace(/\|/g, '/')
    .replace(/`/g, "'")
    .trim()
}

function mdText(text, max = 0) {
  let value = String(text ?? '').replace(/\s+/g, ' ').trim()
  if (max > 0 && value.length > max) value = value.slice(0, max - 1) + '…'
  return value.replace(/([\\`*_{}\[\]<>|])/g, '\\$1')
}

function mdTableCell(text, max = 0) {
  let value = String(text ?? '').replace(/\s+/g, ' ').trim()
  if (max > 0 && value.length > max) value = value.slice(0, max - 1) + '…'
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\|/g, '\\|')
    .replace(/`/g, 'ˋ')
}

function encodeRelativeUrl(path) {
  return path.split('/').map((part) => encodeURIComponent(part)).join('/')
}

function mdLink(text, path) {
  return '[' + mdLabel(text) + '](<' + encodeRelativeUrl(path) + '>)'
}

function escapeHtml(text) {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function capitalize(text) {
  const value = String(text ?? '')
  return value.length > 0 ? value[0].toUpperCase() + value.slice(1) : value
}

function formatDate(iso) {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return String(iso ?? '')
  return date.toISOString().replace('T', ' ').replace(/\.\d{3}Z$/, ' UTC')
}

function edgeTypeLabel(type) {
  return EDGE_LABELS[type] ?? type ?? 'related'
}

function buildIndexes(graph) {
  const nodeById = new Map()
  const outgoing = new Map()
  const incoming = new Map()
  for (const node of graph.nodes ?? []) {
    nodeById.set(node.id, node)
    outgoing.set(node.id, [])
    incoming.set(node.id, [])
  }
  for (const edge of graph.edges ?? []) {
    if (!nodeById.has(edge.source) || !nodeById.has(edge.target)) continue
    outgoing.get(edge.source).push(edge)
    incoming.get(edge.target).push(edge)
  }
  const sortEdges = (list) => [...list].sort((left, right) => (right.weight ?? 1) - (left.weight ?? 1) || (nodeById.get(right.target)?.connections ?? 0) - (nodeById.get(left.target)?.connections ?? 0))
  for (const [id, list] of outgoing) outgoing.set(id, sortEdges(list))
  for (const [id, list] of incoming) incoming.set(id, sortEdges(list))
  return { nodeById, outgoing, incoming }
}

function clusterWikiFile(cluster) {
  return 'clusters/' + cluster.id + '-' + slugify(cluster.name, cluster.id) + '.md'
}

// ---------------------------------------------------------------------------
// Obsidian vault
// ---------------------------------------------------------------------------

function makeObsidianPaths(graph, clusters) {
  const notePath = new Map()
  const used = new Set()
  const clusterPaths = new Map()
  for (const cluster of clusters) {
    let path = 'clusters/' + cluster.id + '-' + safeSegment(cluster.name, cluster.id) + '.md'
    while (used.has(path.toLowerCase())) path = path.replace(/\.md$/, '') + '-x.md'
    used.add(path.toLowerCase())
    clusterPaths.set(cluster.id, path)
  }
  const ordered = [...graph.nodes].sort((left, right) => (left.type === right.type ? 0 : left.type === 'file' ? -1 : 1) || left.path.localeCompare(right.path) || (left.line ?? 0) - (right.line ?? 0))
  for (const node of ordered) {
    let base
    if (node.type === 'file') {
      base = 'files/' + node.path.split('/').map((part) => safeSegment(part, 'file')).join('/') + '.md'
    } else {
      const parts = node.path.split('/')
      const fileName = parts.pop()
      base = 'symbols/' + [...parts.map((part) => safeSegment(part, 'dir')), safeSegment(fileName, 'file'), safeSegment(node.label, node.category || 'symbol')].join('/') + '.md'
    }
    let path = base
    if (used.has(path.toLowerCase())) path = base.replace(/\.md$/, '') + '--' + safeSegment(node.category, 'node') + '.md'
    let suffix = 2
    while (used.has(path.toLowerCase())) {
      path = base.replace(/\.md$/, '') + '--' + safeSegment(node.category, 'node') + '-' + String(suffix) + '.md'
      suffix += 1
    }
    used.add(path.toLowerCase())
    notePath.set(node.id, path)
  }
  return { notePath, clusterPaths }
}

function obsidianLink(path, display) {
  const target = path.replace(/\.md$/i, '').replace(/\\/g, '/')
  return '[[' + target + '|' + mdLabel(display) + ']]'
}

function obsidianTags(node) {
  const tags = ['graphify', 'graphify/' + safeSegment(node.type, 'node'), 'graphify/' + safeSegment(node.type, 'node') + '/' + safeSegment(node.category, 'other')]
  if (node.cluster) tags.push('graphify/cluster/' + safeSegment(node.cluster, 'cluster'))
  return tags
}

function renderObsidianNodeNote(node, graph, indexes, paths, clusters) {
  const cluster = clusters.find((item) => item.id === node.cluster)
  const lines = []
  lines.push('---')
  lines.push('graphify_id: ' + yamlValue(node.id))
  lines.push('type: ' + yamlValue(node.type))
  lines.push('category: ' + yamlValue(node.category))
  lines.push('path: ' + yamlValue(node.path))
  if (node.line !== undefined) lines.push('line: ' + String(node.line))
  if (node.language) lines.push('language: ' + yamlValue(node.language))
  lines.push('cluster: ' + yamlValue(cluster ? cluster.name : node.cluster))
  lines.push('connections: ' + String(node.connections ?? 0))
  lines.push('tags:')
  for (const tag of obsidianTags(node)) lines.push('  - ' + tag)
  lines.push('---')
  lines.push('')
  lines.push('# ' + mdCode(node.type === 'file' ? node.path : node.label))
  lines.push('')
  if (node.type === 'file') {
    const parts = []
    parts.push(capitalize(node.category))
    if (node.language && node.language !== node.category) parts.push(node.language)
    if (node.lines) parts.push(String(node.lines) + ' lines')
    if (node.indexed === false) parts.push('not parsed')
    lines.push('*' + parts.join(' · ') + '*')
  } else {
    lines.push('*' + capitalize(node.category) + ' · ' + mdCode(node.path + (node.line !== undefined ? ':' + String(node.line) : '')) + '*')
  }
  if (node.summary) {
    lines.push('')
    lines.push('> ' + mdText(node.summary, 500))
  }
  lines.push('')
  lines.push('Back to [[Graphify]]' + (cluster !== undefined ? ' · ' + obsidianLink(paths.clusterPaths.get(cluster.id), cluster.name) : ''))
  lines.push('')

  const contains = (node.type === 'file' ? indexes.outgoing.get(node.id) ?? [] : []).filter((edge) => edge.type === 'contains')
  if (node.type === 'file') {
    lines.push('## Symbols')
    if (contains.length === 0) {
      lines.push('')
      lines.push('No symbols were extracted from this file.')
    } else {
      const symbols = contains
        .map((edge) => indexes.nodeById.get(edge.target))
        .filter((item) => item !== undefined)
        .sort((left, right) => (left.line ?? 0) - (right.line ?? 0) || left.label.localeCompare(right.label))
      lines.push('')
      for (const symbol of symbols) {
        const line = symbol.line !== undefined ? ' · line ' + String(symbol.line) : ''
        lines.push('- ' + obsidianLink(paths.notePath.get(symbol.id), symbol.label) + ' — ' + mdText(symbol.category) + line)
      }
    }
    lines.push('')
  }

  const renderLinks = (title, edges, direction) => {
    const filtered = edges.filter((edge) => edge.type !== 'contains')
    lines.push('## ' + title)
    if (filtered.length === 0) {
      lines.push('')
      lines.push('No ' + title.toLowerCase() + '.')
      lines.push('')
      return
    }
    lines.push('')
    for (const edge of filtered.slice(0, 70)) {
      const otherId = direction === 'outgoing' ? edge.target : edge.source
      const other = indexes.nodeById.get(otherId)
      if (other === undefined) continue
      const weight = (edge.weight ?? 1) > 1 ? ' ×' + String(edge.weight) : ''
      lines.push('- ' + obsidianLink(paths.notePath.get(other.id), other.label) + ' — ' + mdCode(edgeTypeLabel(edge.type)) + weight)
    }
    if (filtered.length > 70) lines.push('- … ' + String(filtered.length - 70) + ' more')
    lines.push('')
  }
  renderLinks('Outgoing links', indexes.outgoing.get(node.id) ?? [], 'outgoing')
  renderLinks('Incoming links', indexes.incoming.get(node.id) ?? [], 'incoming')
  return lines.join('\n')
}

function renderObsidianClusterNote(cluster, graph, indexes, paths, clusters) {
  const nodeById = indexes.nodeById
  const files = graph.nodes
    .filter((node) => node.cluster === cluster.id && node.type === 'file')
    .sort((left, right) => (right.connections ?? 0) - (left.connections ?? 0) || left.path.localeCompare(right.path))
  const symbols = graph.nodes
    .filter((node) => node.cluster === cluster.id && node.type === 'symbol')
    .sort((left, right) => (right.connections ?? 0) - (left.connections ?? 0) || left.label.localeCompare(right.label))
  const lines = []
  lines.push('# ' + mdCode(cluster.name))
  lines.push('')
  lines.push('*Cluster ' + cluster.id + ' · ' + String(cluster.fileCount) + ' files · ' + String(cluster.symbolCount) + ' symbols · ' + String(cluster.externalConnections ?? 0) + ' external connections*')
  lines.push('')
  if (typeof cluster.summary === 'string' && cluster.summary.length > 0) {
    lines.push('## Summary')
    lines.push('')
    lines.push(mdText(cluster.summary, 1200))
    if (cluster.summaryModel) lines.push('', '*Generated with ' + mdText(cluster.summaryProvider + '/' + cluster.summaryModel) + '; verify against sources.*')
    lines.push('')
  }
  lines.push('Back to [[Graphify]]')
  lines.push('')
  lines.push('## Files')
  lines.push('')
  if (files.length === 0) lines.push('No files.')
  for (const file of files) {
    lines.push('- ' + obsidianLink(paths.notePath.get(file.id), file.path) + (file.summary ? ' — ' + mdText(file.summary, 180) : ''))
  }
  lines.push('')
  lines.push('## Key symbols')
  lines.push('')
  if (symbols.length === 0) lines.push('No symbols were extracted in this cluster.')
  for (const symbol of symbols.slice(0, 40)) {
    const line = symbol.line !== undefined ? ':' + String(symbol.line) : ''
    lines.push('- ' + obsidianLink(paths.notePath.get(symbol.id), symbol.label) + ' — ' + mdText(symbol.category) + ', ' + mdCode(symbol.path + line) + ', ' + String(symbol.connections ?? 0) + ' connections')
  }
  if (symbols.length > 40) lines.push('- … ' + String(symbols.length - 40) + ' more symbols')
  lines.push('')

  const cross = []
  for (const edge of graph.edges ?? []) {
    if (edge.type === 'contains') continue
    const source = nodeById.get(edge.source)
    const target = nodeById.get(edge.target)
    if (source === undefined || target === undefined) continue
    if (source.cluster === target.cluster) continue
    if (source.cluster !== cluster.id && target.cluster !== cluster.id) continue
    cross.push({ edge, source, target })
  }
  cross.sort((left, right) => (right.edge.weight ?? 1) - (left.edge.weight ?? 1) || (right.source.connections ?? 0) + (right.target.connections ?? 0) - ((left.source.connections ?? 0) + (left.target.connections ?? 0)))
  lines.push('## Bridges to other clusters')
  lines.push('')
  if (cross.length === 0) lines.push('No cross-cluster connections were found.')
  for (const { edge, source, target } of cross.slice(0, 50)) {
    lines.push('- ' + obsidianLink(paths.notePath.get(source.id), source.label) + ' → ' + obsidianLink(paths.notePath.get(target.id), target.label) + ' — ' + mdCode(edgeTypeLabel(edge.type)))
  }
  if (cross.length > 50) lines.push('- … ' + String(cross.length - 50) + ' more bridges')
  lines.push('')
  return lines.join('\n')
}

function renderObsidianIndex(graph, clusters, paths) {
  const nodeById = new Map(graph.nodes.map((node) => [node.id, node]))
  const lines = []
  lines.push('# Graphify')
  lines.push('')
  lines.push('Knowledge graph of **' + mdText(graph.project.name) + '**.')
  lines.push('')
  lines.push('Generated ' + formatDate(graph.stats.generatedAt) + ' · ' + String(graph.stats.files) + ' files · ' + String(graph.stats.symbols) + ' symbols · ' + String(graph.stats.edges) + ' edges · ' + String(graph.stats.clusters) + ' clusters')
  lines.push('')
  if (graph.git !== null && graph.git !== undefined && graph.git.available === true) {
    lines.push('Git: branch `' + mdText(graph.git.branch) + '` · HEAD `' + mdText(graph.git.head || 'none') + '` · ' + String(graph.git.changes?.length ?? 0) + ' uncommitted change(s)')
    lines.push('')
  }
  lines.push('## Start here')
  lines.push('')
  for (const cluster of clusters) {
    lines.push('- ' + obsidianLink(paths.clusterPaths.get(cluster.id), cluster.name) + ' — ' + String(cluster.fileCount) + ' files, ' + String(cluster.symbolCount) + ' symbols')
  }
  lines.push('')
  if ((graph.godNodes ?? []).length > 0) {
    lines.push('## God nodes')
    lines.push('')
    for (const god of graph.godNodes.slice(0, 10)) {
      const node = nodeById.get(god.id)
      if (node === undefined) continue
      const cluster = graph.clusters.find((item) => item.id === node.cluster)
      lines.push('- ' + obsidianLink(paths.notePath.get(node.id), node.label) + ' — ' + String(god.connections) + ' connections · ' + mdText(cluster ? cluster.name : node.cluster))
    }
    lines.push('')
  }
  if ((graph.suggestedQuestions ?? []).length > 0) {
    lines.push('## Suggested questions')
    lines.push('')
    for (const question of graph.suggestedQuestions) lines.push('- ' + mdText(question))
    lines.push('')
  }
  if (graph.git !== null && graph.git !== undefined && graph.git.available === true && (graph.git.changes ?? []).length > 0) {
    lines.push('## Git changes')
    lines.push('')
    for (const change of graph.git.changes.slice(0, 20)) {
      lines.push('- `' + mdText(change.status) + '` ' + mdCode(change.path) + (change.cluster ? ' — cluster ' + mdText(change.cluster) : ''))
    }
    if (graph.git.changes.length > 20) lines.push('- … ' + String(graph.git.changes.length - 20) + ' more')
    lines.push('')
  }
  lines.push('## Outputs')
  lines.push('')
  lines.push('- Interactive graph: [graph.html](../graph.html)')
  lines.push('- Persistent data: [graph.json](../graph.json)')
  lines.push('- Cluster wiki: [wiki index](../wiki/index.md)')
  lines.push('- Report: [GRAPH_REPORT.md](../GRAPH_REPORT.md)')
  lines.push('')
  lines.push('## How to read this vault')
  lines.push('')
  lines.push('- `files/` mirrors the project tree. Each note lists extracted symbols and outgoing/incoming links.')
  lines.push('- `symbols/` contains one note per extracted function, method, class, macro, or Markdown section.')
  lines.push('- `clusters/` groups files by area. `graph.canvas` lays out file nodes by cluster and draws cross-file links.')
  lines.push('- `graph.html` is standalone and interactive: search, filter by type or cluster, drag nodes, and click a node for its connections.')
  lines.push('- The graph is built locally from textual structure. Call edges are inferred from name matches and should be verified before relying on them.')
  lines.push('')
  return lines.join('\n')
}

function obsidianColorToRgb(hex) {
  const match = /^#([0-9a-f]{6})$/i.exec(hex ?? '')
  if (match === null) return { r: 127, g: 140, b: 141 }
  return { r: Number.parseInt(match[1].slice(0, 2), 16), g: Number.parseInt(match[1].slice(2, 4), 16), b: Number.parseInt(match[1].slice(4, 6), 16) }
}

function renderObsidianCanvas(graph, clusters, paths, nodeById) {
  const fileNodes = graph.nodes.filter((node) => node.type === 'file')
  const orderedFiles = [...fileNodes].sort((left, right) => (right.connections ?? 0) - (left.connections ?? 0) || left.path.localeCompare(right.path))
  const included = orderedFiles.slice(0, 320)
  const includedIds = new Set(included.map((node) => node.id))
  const cardWidth = 260
  const cardHeight = 84
  const gapX = 24
  const gapY = 18
  const groupPadding = 28
  const groupHeader = 34
  const shelfWidth = 1800
  const shelfGap = 48
  const groupEntries = []
  const cardEntries = []
  const cardById = new Map()
  let shelfX = 0
  let shelfY = 0
  let shelfHeight = 0

  for (const cluster of clusters) {
    const files = graph.nodes
      .filter((node) => node.type === 'file' && node.cluster === cluster.id && includedIds.has(node.id))
      .sort((left, right) => (right.connections ?? 0) - (left.connections ?? 0) || left.path.localeCompare(right.path))
    if (files.length === 0) continue
    const columns = Math.max(1, Math.min(5, Math.ceil(Math.sqrt(files.length * 1.25))))
    const rows = Math.ceil(files.length / columns)
    const width = groupPadding * 2 + columns * cardWidth + (columns - 1) * gapX
    const height = groupPadding * 2 + groupHeader + rows * cardHeight + (rows - 1) * gapY
    if (shelfX > 0 && shelfX + width > shelfWidth) {
      shelfX = 0
      shelfY += shelfHeight + shelfGap
      shelfHeight = 0
    }
    const groupX = shelfX
    const groupY = shelfY
    groupEntries.push({
      id: 'group-' + cluster.id,
      type: 'group',
      label: cluster.name + (included.length < fileNodes.length ? ' · ' + String(cluster.fileCount) + ' files' : ''),
      x: groupX,
      y: groupY,
      width,
      height,
      color: cluster.color,
    })
    files.forEach((node, index) => {
      const column = index % columns
      const row = Math.floor(index / columns)
      const card = {
        id: 'file-' + String(cardEntries.length),
        type: 'text',
        text: '**' + mdLabel(node.path) + '**\n' + mdLabel(node.summary || node.category),
        x: groupX + groupPadding + column * (cardWidth + gapX),
        y: groupY + groupPadding + groupHeader + row * (cardHeight + gapY),
        width: cardWidth,
        height: cardHeight,
      }
      cardEntries.push(card)
      cardById.set(node.id, card)
    })
    shelfX += width + shelfGap
    shelfHeight = Math.max(shelfHeight, height)
  }

  const edgeEntries = []
  const seen = new Set()
  for (const edge of graph.edges ?? []) {
    if (edge.type === 'contains') continue
    if (!includedIds.has(edge.source) || !includedIds.has(edge.target)) continue
    const source = nodeById.get(edge.source)
    const target = nodeById.get(edge.target)
    if (source === undefined || target === undefined || source.type !== 'file' || target.type !== 'file') continue
    const key = edge.source + '|' + edge.target + '|' + edge.type
    if (seen.has(key)) continue
    seen.add(key)
    const from = cardById.get(edge.source)
    const to = cardById.get(edge.target)
    if (from === undefined || to === undefined) continue
    edgeEntries.push({
      id: 'edge-' + String(edgeEntries.length),
      fromNode: from.id,
      fromSide: 'right',
      toNode: to.id,
      toSide: 'left',
      toEnd: 'arrow',
      label: edgeTypeLabel(edge.type),
    })
    if (edgeEntries.length >= 320) break
  }
  return JSON.stringify({ nodes: [...groupEntries, ...cardEntries], edges: edgeEntries }, null, 2)
}

// ---------------------------------------------------------------------------
// Wiki
// ---------------------------------------------------------------------------

function wikiClusterPage(cluster, graph, indexes) {
  const nodeById = indexes.nodeById
  const files = graph.nodes
    .filter((node) => node.cluster === cluster.id && node.type === 'file')
    .sort((left, right) => (right.connections ?? 0) - (left.connections ?? 0) || left.path.localeCompare(right.path))
  const symbols = graph.nodes
    .filter((node) => node.cluster === cluster.id && node.type === 'symbol')
    .sort((left, right) => (right.connections ?? 0) - (left.connections ?? 0) || left.label.localeCompare(right.label))
  const links = []
  const cross = []
  for (const edge of graph.edges ?? []) {
    if (edge.type === 'contains') continue
    const source = nodeById.get(edge.source)
    const target = nodeById.get(edge.target)
    if (source === undefined || target === undefined) continue
    if (source.cluster === cluster.id && target.cluster === cluster.id) links.push({ edge, source, target })
    else if (source.cluster === cluster.id || target.cluster === cluster.id) cross.push({ edge, source, target })
  }
  links.sort((left, right) => (right.edge.weight ?? 1) - (left.edge.weight ?? 1))
  cross.sort((left, right) => (right.edge.weight ?? 1) - (left.edge.weight ?? 1) || (right.source.connections ?? 0) + (right.target.connections ?? 0) - ((left.source.connections ?? 0) + (left.target.connections ?? 0)))
  const lines = []
  lines.push('# ' + mdText(cluster.name))
  lines.push('')
  lines.push('*Cluster ' + cluster.id + ' · ' + String(cluster.fileCount) + ' files · ' + String(cluster.symbolCount) + ' symbols · ' + String(cluster.externalConnections ?? 0) + ' external connections*')
  lines.push('')
  lines.push('[Back to wiki index](../index.md) · [God nodes](../god-nodes.md)')
  lines.push('')
  if (typeof cluster.summary === 'string' && cluster.summary.length > 0) {
    lines.push('## Summary')
    lines.push('')
    lines.push(mdText(cluster.summary, 1200))
    if (cluster.summaryModel) lines.push('', '*Generated with ' + mdText(cluster.summaryProvider + '/' + cluster.summaryModel) + '; verify against the linked sources.*')
    lines.push('')
  }
  lines.push('## Overview')
  lines.push('')
  lines.push('This cluster covers ' + String(cluster.fileCount) + ' files and ' + String(cluster.symbolCount) + ' extracted symbols' + (cluster.externalConnections ? ', with ' + String(cluster.externalConnections) + ' connections leaving the cluster.' : '.'))
  lines.push('')
  lines.push('## Files')
  lines.push('')
  lines.push('| File | Kind | Lines | Connections | Summary |')
  lines.push('| --- | --- | ---: | ---: | --- |')
  for (const file of files) {
    lines.push('| ' + mdLink(file.path, '../../../' + file.path) + ' | ' + mdTableCell(file.category + (file.language && file.language !== file.category ? ' · ' + file.language : '')) + ' | ' + String(file.lines ?? 0) + ' | ' + String(file.connections ?? 0) + ' | ' + mdTableCell(file.summary ?? '', 160) + ' |')
  }
  lines.push('')
  lines.push('## Key symbols')
  lines.push('')
  if (symbols.length === 0) lines.push('No symbols were extracted in this cluster.')
  else {
    lines.push('| Symbol | Kind | Source | Connections |')
    lines.push('| --- | --- | --- | ---: |')
    for (const symbol of symbols.slice(0, 40)) {
      const source = symbol.path + (symbol.line !== undefined ? ':' + String(symbol.line) : '')
      lines.push('| ' + mdCode(symbol.label) + ' | ' + mdTableCell(symbol.category) + ' | ' + mdLink(source, '../../../' + symbol.path) + ' | ' + String(symbol.connections ?? 0) + ' |')
    }
    if (symbols.length > 40) lines.push('', '… ' + String(symbols.length - 40) + ' more symbols are listed in graph.json.')
  }
  lines.push('')
  lines.push('## Internal connections')
  lines.push('')
  if (links.length === 0) lines.push('No internal non-containment connections were found.')
  for (const { edge, source, target } of links.slice(0, 40)) {
    lines.push('- ' + mdCode(source.label) + ' → ' + mdCode(target.label) + ' — ' + mdCode(edgeTypeLabel(edge.type)) + (edge.weight > 1 ? ' ×' + String(edge.weight) : ''))
  }
  if (links.length > 40) lines.push('- … ' + String(links.length - 40) + ' more internal connections')
  lines.push('')
  lines.push('## Bridges to other clusters')
  lines.push('')
  if (cross.length === 0) lines.push('No cross-cluster connections were found.')
  for (const { edge, source, target } of cross.slice(0, 50)) {
    const sourceCluster = graph.clusters.find((item) => item.id === source.cluster)
    const targetCluster = graph.clusters.find((item) => item.id === target.cluster)
    lines.push('- ' + mdCode(source.label) + ' (' + mdText(sourceCluster ? sourceCluster.name : source.cluster) + ') → ' + mdCode(target.label) + ' (' + mdText(targetCluster ? targetCluster.name : target.cluster) + ') — ' + mdCode(edgeTypeLabel(edge.type)))
  }
  if (cross.length > 50) lines.push('- … ' + String(cross.length - 50) + ' more bridges')
  lines.push('')
  return lines.join('\n')
}

function wikiIndexPage(graph, clusters) {
  const lines = []
  lines.push('# ' + mdText(graph.project.name) + ' — Graphify wiki')
  lines.push('')
  lines.push('Local knowledge-graph wiki generated ' + formatDate(graph.stats.generatedAt) + '.')
  lines.push('')
  lines.push('Start with a cluster below, then follow its files and bridge links. The full graph lives in [graph.json](../graph.json) and can be explored visually in [graph.html](../graph.html).')
  lines.push('')
  lines.push('## At a glance')
  lines.push('')
  lines.push('| Files | Symbols | Edges | Clusters |')
  lines.push('| ---: | ---: | ---: | ---: |')
  lines.push('| ' + String(graph.stats.files) + ' | ' + String(graph.stats.symbols) + ' | ' + String(graph.stats.edges) + ' | ' + String(graph.stats.clusters) + ' |')
  lines.push('')
  if (graph.git !== null && graph.git !== undefined && graph.git.available === true) {
    lines.push('## Git')
    lines.push('')
    lines.push('Branch `' + mdText(graph.git.branch) + '` · HEAD `' + mdText(graph.git.head || 'none') + '` · ' + String(graph.git.changes?.length ?? 0) + ' uncommitted change(s).')
    lines.push('')
  }
  lines.push('## Clusters')
  lines.push('')
  lines.push('| Cluster | Files | Symbols | Bridges | Wiki article |')
  lines.push('| --- | ---: | ---: | ---: | --- |')
  for (const cluster of clusters) {
    lines.push('| ' + mdText(cluster.name) + ' | ' + String(cluster.fileCount) + ' | ' + String(cluster.symbolCount) + ' | ' + String(cluster.externalConnections ?? 0) + ' | ' + mdLink('Open', clusterWikiFile(cluster)) + ' |')
  }
  lines.push('')
  const summarized = clusters.filter((cluster) => typeof cluster.summary === 'string' && cluster.summary.length > 0)
  if (summarized.length > 0) {
    lines.push('## Cluster summaries')
    lines.push('')
    for (const cluster of summarized) {
      lines.push('### ' + mdText(cluster.name))
      lines.push('')
      lines.push(mdText(cluster.summary, 1200))
      lines.push('')
      lines.push('[Read the cluster article](' + encodeRelativeUrl(clusterWikiFile(cluster)) + ')')
      lines.push('')
    }
  }
  if ((graph.godNodes ?? []).length > 0) {
    lines.push('## God nodes')
    lines.push('')
    lines.push('| # | Node | Cluster | Connections |')
    lines.push('| ---: | --- | --- | ---: |')
    graph.godNodes.forEach((god, index) => {
      const cluster = graph.clusters.find((item) => item.id === god.cluster)
      const label = god.type === 'file' ? god.path : god.label
      lines.push('| ' + String(index + 1) + ' | ' + mdCode(label) + ' | ' + mdText(cluster ? cluster.name : god.cluster) + ' | ' + String(god.connections) + ' |')
    })
    lines.push('')
  }
  if ((graph.surprisingConnections ?? []).length > 0) {
    lines.push('## Surprising connections')
    lines.push('')
    for (const surprising of graph.surprisingConnections) {
      const sourceWhere = surprising.sourcePath ? ' ' + mdCode(surprising.sourcePath + (surprising.sourceLine !== undefined ? ':' + String(surprising.sourceLine) : '')) : ''
      const targetWhere = surprising.targetPath ? ' ' + mdCode(surprising.targetPath + (surprising.targetLine !== undefined ? ':' + String(surprising.targetLine) : '')) : ''
      lines.push('- ' + mdCode(surprising.sourceLabel) + sourceWhere + ' (' + mdText(surprising.sourceCluster) + ') → ' + mdCode(surprising.targetLabel) + targetWhere + ' (' + mdText(surprising.targetCluster) + ') — ' + mdCode(surprising.type) + ', weight ' + String(surprising.weight))
    }
    lines.push('')
  }
  if ((graph.suggestedQuestions ?? []).length > 0) {
    lines.push('## Suggested questions')
    lines.push('')
    for (const question of graph.suggestedQuestions) lines.push('- ' + mdText(question))
    lines.push('')
  }
  lines.push('## More')
  lines.push('')
  lines.push('- [God nodes](god-nodes.md)')
  lines.push('- [Report](../GRAPH_REPORT.md)')
  lines.push('- [Obsidian vault](../obsidian/Graphify.md)')
  lines.push('')
  lines.push('## Method and limitations')
  lines.push('')
  lines.push('Files and symbols are extracted locally with language-aware text parsing. Includes, imports, Markdown links, literal file mentions, and symbol mentions are extracted or inferred from the text; call edges are inferred from identifiers followed by parentheses inside a symbol body. Clusters are reference communities when a stable split exists, otherwise directory groups. Images are listed as nodes but not parsed; PDF text is extracted best-effort from literal/Flate content streams, so scanned or encrypted PDFs may be empty. Cluster summaries marked as generated by a model are optional and must be verified; the rest of the wiki is computed locally. Verify edge claims against the source links.')
  lines.push('')
  return lines.join('\n')
}

function wikiGodNodesPage(graph) {
  const lines = []
  lines.push('# God nodes')
  lines.push('')
  lines.push('[Back to wiki index](index.md)')
  lines.push('')
  lines.push('God nodes are the graph nodes with the most non-containment connections. They are a starting point for understanding what the project is organized around.')
  lines.push('')
  lines.push('| # | Node | Kind | Cluster | Connections | Source |')
  lines.push('| ---: | --- | --- | --- | ---: | --- |')
  ;(graph.godNodes ?? []).forEach((god, index) => {
    const cluster = graph.clusters.find((item) => item.id === god.cluster)
    const sourcePath = god.path + (god.line !== undefined ? ':' + String(god.line) : '')
    lines.push('| ' + String(index + 1) + ' | ' + mdCode(god.type === 'file' ? god.path : god.label) + ' | ' + mdTableCell(god.type + ' · ' + god.category) + ' | ' + mdText(cluster ? cluster.name : god.cluster) + ' | ' + String(god.connections) + ' | ' + mdLink(sourcePath, '../../' + god.path) + ' |')
  })
  lines.push('')
  return lines.join('\n')
}

// ---------------------------------------------------------------------------
// Report
// ---------------------------------------------------------------------------

function renderReport(graph) {
  const skipped = graph.stats.skipped ?? {}
  const llmInfo = graph.semantic !== null && typeof graph.semantic === 'object' && graph.semantic.llm !== null && typeof graph.semantic.llm === 'object' ? graph.semantic.llm : null
  const provenance = {}
  for (const edge of graph.edges ?? []) provenance[edge.provenance ?? 'EXTRACTED'] = (provenance[edge.provenance ?? 'EXTRACTED'] ?? 0) + 1
  const lines = []
  lines.push('# ' + mdText(graph.project.name) + ' — Graphify report')
  lines.push('')
  lines.push('Generated ' + formatDate(graph.stats.generatedAt) + ' in ' + String(graph.stats.durationMs) + ' ms. '
    + (llmInfo !== null
      ? 'Graph structure was computed locally; optional cluster summaries were generated with ' + mdText(llmInfo.provider + '/' + llmInfo.model) + ' at ' + formatDate(llmInfo.generatedAt) + '.'
      : 'Everything in this report was computed locally from project files; no model or network requests were made.'))
  lines.push('')
  lines.push('## At a glance')
  lines.push('')
  lines.push('| Metric | Value |')
  lines.push('| --- | ---: |')
  lines.push('| Files | ' + String(graph.stats.files) + ' |')
  lines.push('| Extracted symbols | ' + String(graph.stats.symbols) + ' |')
  lines.push('| Graph nodes | ' + String(graph.stats.nodes) + ' |')
  lines.push('| Graph edges | ' + String(graph.stats.edges) + ' |')
  lines.push('| Clusters | ' + String(graph.stats.clusters) + ' |')
  lines.push('| Cluster method | ' + mdTableCell(graph.stats.clusterMethod) + ' |')
  lines.push('| Unresolved imports/includes | ' + String(graph.stats.unresolvedImports ?? 0) + ' |')
  if (graph.git !== null && graph.git !== undefined && graph.git.available === true) {
    lines.push('| Git branch | ' + mdCode(graph.git.branch) + ' |')
    lines.push('| Uncommitted changes | ' + String(graph.git.changes?.length ?? 0) + ' |')
  }
  if (llmInfo !== null) {
    lines.push('| LLM cluster summaries | ' + String(llmInfo.enrichedCount ?? 0) + ' via ' + mdTableCell(llmInfo.provider + '/' + llmInfo.model) + ' |')
  }
  lines.push('')
  lines.push('## Outputs')
  lines.push('')
  lines.push('- `graph.json` — persistent nodes, edges, clusters, and metadata.')
  lines.push('- `graph.html` — standalone interactive graph (search, filters, cluster visibility, node details).')
  lines.push('- `obsidian/Graphify.md` — open the `obsidian/` folder as an Obsidian vault. Notes live in `files/`, `symbols/`, and `clusters/`; `graph.canvas` lays out file nodes.')
  lines.push('- `wiki/index.md` — cluster articles, god nodes, and suggested questions.')
  lines.push('')
  lines.push('## God nodes')
  lines.push('')
  if ((graph.godNodes ?? []).length === 0) lines.push('No connected nodes were found.')
  else {
    lines.push('| # | Node | Kind | Cluster | Connections |')
    lines.push('| ---: | --- | --- | --- | ---: |')
    graph.godNodes.forEach((god, index) => {
      const cluster = graph.clusters.find((item) => item.id === god.cluster)
      lines.push('| ' + String(index + 1) + ' | ' + mdCode(god.type === 'file' ? god.path : god.label) + ' | ' + mdText(god.type + ' · ' + god.category) + ' | ' + mdText(cluster ? cluster.name : god.cluster) + ' | ' + String(god.connections) + ' |')
    })
  }
  lines.push('')
  lines.push('## Clusters')
  lines.push('')
  lines.push('| Cluster | Files | Symbols | External connections |')
  lines.push('| --- | ---: | ---: | ---: |')
  for (const cluster of graph.clusters) {
    lines.push('| ' + mdText(cluster.name) + ' | ' + String(cluster.fileCount) + ' | ' + String(cluster.symbolCount) + ' | ' + String(cluster.externalConnections ?? 0) + ' |')
  }
  lines.push('')
  if (graph.git !== null && graph.git !== undefined && graph.git.available === true) {
    lines.push('## Git')
    lines.push('')
    lines.push('Branch `' + mdText(graph.git.branch) + '` · HEAD `' + mdText(graph.git.head || 'none') + '`')
    lines.push('')
    if ((graph.git.changes ?? []).length > 0) {
      lines.push('| Status | File | Cluster | In graph |')
      lines.push('| --- | --- | --- | --- |')
      for (const change of graph.git.changes.slice(0, 30)) {
        lines.push('| ' + mdTableCell(change.status) + ' | ' + mdCode(change.path) + ' | ' + mdText(change.cluster ?? '') + ' | ' + (change.nodeId !== null ? 'yes' : 'no') + ' |')
      }
      if (graph.git.changes.length > 30) lines.push('', '… ' + String(graph.git.changes.length - 30) + ' more changed files')
    } else {
      lines.push('No uncommitted changes.')
    }
    lines.push('')
    if ((graph.git.recentCommits ?? []).length > 0) {
      lines.push('Recent commits:')
      lines.push('')
      for (const commit of graph.git.recentCommits.slice(0, 10)) {
        lines.push('- `' + mdText(commit.hash) + '` ' + mdText(commit.date) + ' — ' + mdText(commit.subject) + ' (' + mdText(commit.author) + ')')
      }
      lines.push('')
    }
  }
  const summarized = (graph.clusters ?? []).filter((cluster) => typeof cluster.summary === 'string' && cluster.summary.length > 0)
  if (summarized.length > 0) {
    lines.push('## Cluster summaries')
    lines.push('')
    for (const cluster of summarized) {
      lines.push('### ' + mdText(cluster.name))
      lines.push('')
      lines.push(mdText(cluster.summary, 1200))
      if (cluster.summaryModel) lines.push('', '*Generated with ' + mdText(cluster.summaryProvider + '/' + cluster.summaryModel) + '; verify against the source.*')
      lines.push('')
    }
  }
  lines.push('## Surprising connections')
  lines.push('')
  if ((graph.surprisingConnections ?? []).length === 0) lines.push('No cross-cluster connections were found.')
  for (const surprising of graph.surprisingConnections) {
    const sourceWhere = surprising.sourcePath ? ' (' + mdCode(surprising.sourcePath + (surprising.sourceLine !== undefined ? ':' + String(surprising.sourceLine) : '')) + ')' : ''
    const targetWhere = surprising.targetPath ? ' (' + mdCode(surprising.targetPath + (surprising.targetLine !== undefined ? ':' + String(surprising.targetLine) : '')) + ')' : ''
    lines.push('- **' + mdCode(surprising.sourceLabel) + '**' + sourceWhere + ' → **' + mdCode(surprising.targetLabel) + '**' + targetWhere + ' — ' + mdText(surprising.type) + ' link between ' + mdText(surprising.sourceCluster) + ' and ' + mdText(surprising.targetCluster) + ' (weight ' + String(surprising.weight) + ').')
  }
  lines.push('')
  lines.push('## Suggested questions')
  lines.push('')
  for (const question of graph.suggestedQuestions ?? []) lines.push('- ' + mdText(question))
  lines.push('')
  lines.push('## Edge provenance')
  lines.push('')
  for (const [key, count] of Object.entries(provenance)) lines.push('- ' + mdCode(key) + ': ' + String(count))
  lines.push('')
  lines.push('## Extraction limits and skipped input')
  lines.push('')
  lines.push('- `EXTRACTED`: includes, imports, links, literal file mentions, and file → symbol containment.')
  lines.push('- `INFERRED`: call edges found by matching names inside a parsed body, and document → symbol mentions. Treat these as leads and check the source.')
  lines.push('- Images are listed as file nodes but not parsed. PDFs are text-extracted best-effort from literal or Flate-compressed content streams; scanned, encrypted, or custom-encoded PDFs may have no extracted text.')
  lines.push('- Local semantic search uses BM25 over labels, paths, summaries, and bounded file text; it is not an embedding model. Optional cluster summaries generated by the model through `enrich` are marked with their provider/model and should be verified.')
  const categories = Object.entries(graph.stats.fileCategories ?? {})
  if (categories.length > 0) lines.push('- File categories: ' + categories.map(([key, value]) => key + ' ' + String(value)).join(', ') + '.')
  if (skipped.unsupported) lines.push('- Unsupported files skipped: ' + String(skipped.unsupported) + '.')
  if (skipped.ignoredFiles || skipped.ignoredDirs) lines.push('- Ignored by rules or hidden-file policy: ' + String(skipped.ignoredFiles ?? 0) + ' files, ' + String(skipped.ignoredDirs ?? 0) + ' directories.')
  if (skipped.tooLarge) lines.push('- Files over the size limit: ' + String(skipped.tooLarge) + ' (listed but not parsed).')
  if (skipped.binary) lines.push('- Binary files treated as text candidates: ' + String(skipped.binary) + '.')
  if (skipped.symbolsTruncated) lines.push('- Symbols omitted by the configured cap: ' + String(skipped.symbolsTruncated) + '.')
  if (skipped.edgesTruncated) lines.push('- Edges omitted by the configured cap: ' + String(skipped.edgesTruncated) + '.')
  if (skipped.fileLimit) lines.push('- The file cap was reached; some files were not visited.')
  if (skipped.unreadable) lines.push('- Unreadable entries: ' + String(skipped.unreadable) + '.')
  lines.push('')
  lines.push('## How clustering works')
  lines.push('')
  if (graph.stats.clusterMethod === 'community') {
    lines.push('Clusters are label-propagation communities over file-level reference edges, with a weak same-directory prior. The split passed a sanity check on community count and largest-cluster size.')
  } else {
    lines.push('Clusters follow directories, split by the configured threshold until each group is small enough (or the directory tree ends). A reference-community pass is attempted first and discarded when it does not produce a stable split.')
  }
  lines.push('')
  lines.push('## Reproduce')
  lines.push('')
  lines.push('Open Graphify in the DeepSeek Harness left sidebar, choose this workspace, and press **Build graph**. In the agent tool, call `graphify` with `action: "build"` and the same root. Rebuilding replaces `graphify-out/`.')
  lines.push('')
  return lines.join('\n')
}

// ---------------------------------------------------------------------------
// Standalone HTML
// ---------------------------------------------------------------------------

function renderStandaloneHtml(graph, css, js) {
  const title = escapeHtml(graph.project.name + ' · Graphify')
  const projectName = escapeHtml(graph.project.name)
  const json = JSON.stringify(graph)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029')
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>${title}</title>
<style>
${css}
</style>
</head>
<body>
<div class="gf-app">
  <header class="gf-topbar">
    <div class="gf-brand">
      <span class="gf-brand-mark" aria-hidden="true">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none"><path d="M7 7.6 12 11.8M17.2 7 12 11.8M12 11.8v6.4M7.5 19h9" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><circle cx="6.2" cy="6.8" r="2.7" fill="currentColor"/><circle cx="17.7" cy="6.2" r="2.5" fill="currentColor"/><circle cx="12" cy="12" r="2.8" fill="currentColor"/><circle cx="7" cy="19.2" r="2.5" fill="currentColor"/><circle cx="17" cy="19.2" r="2.5" fill="currentColor"/></svg>
      </span>
      <div class="gf-brand-text">
        <span class="gf-brand-name">Graphify</span>
        <span class="gf-brand-project" id="gf-project">${projectName}</span>
      </div>
    </div>
    <div class="gf-search">
      <span class="gf-search-icon" aria-hidden="true"><svg width="15" height="15" viewBox="0 0 24 24" fill="none"><circle cx="10.5" cy="10.5" r="6.2" stroke="currentColor" stroke-width="1.9"/><path d="m15.2 15.2 4.2 4.2" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/></svg></span>
      <input id="gf-search" type="search" placeholder="Search nodes by name, path, or summary" aria-label="Search graph nodes" autocomplete="off" spellcheck="false">
      <span class="gf-search-count" id="gf-search-count" aria-live="polite"></span>
    </div>
    <div class="gf-top-actions">
      <button class="gf-btn gf-btn-icon gf-side-toggle" id="gf-toggle-side" type="button" title="Show filters and clusters" aria-label="Show filters and clusters" aria-expanded="false" aria-controls="gf-side"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg></button>
      <button class="gf-btn" id="gf-fit" type="button" title="Fit graph to the window (0)">Fit</button>
      <button class="gf-btn gf-btn-icon" id="gf-zoom-in" type="button" title="Zoom in (+)" aria-label="Zoom in">+</button>
      <button class="gf-btn gf-btn-icon" id="gf-zoom-out" type="button" title="Zoom out (-)" aria-label="Zoom out">−</button>
    </div>
  </header>
  <main class="gf-main" id="gf-main">
    <aside class="gf-side" id="gf-side" aria-label="Graph overview">
      <div class="gf-stats" id="gf-stats"></div>
      <section class="gf-side-section">
        <h2>Node type</h2>
        <div class="gf-seg" id="gf-types" role="group" aria-label="Filter by node type"></div>
        <label class="gf-toggle-row"><input type="checkbox" id="gf-show-contains"> Show containment edges</label>
      </section>
      <section class="gf-side-section">
        <div class="gf-side-head">
          <h2>Clusters</h2>
          <button class="gf-mini-btn" id="gf-show-all" type="button">Show all</button>
        </div>
        <ul class="gf-clusters" id="gf-clusters"></ul>
      </section>
      <section class="gf-side-section">
        <h2>God nodes</h2>
        <ol class="gf-god" id="gf-god"></ol>
      </section>
      <p class="gf-side-foot" id="gf-side-foot"></p>
    </aside>
    <section class="gf-stage" id="gf-stage">
      <canvas id="gf-canvas" tabindex="0" role="img" aria-label="Interactive knowledge graph. Drag to pan, scroll to zoom, click a node for details, or use the arrow keys to step through nodes."></canvas>
      <div class="gf-tooltip" id="gf-tooltip" hidden></div>
      <div class="gf-empty" id="gf-empty" hidden></div>
    </section>
    <aside class="gf-detail" id="gf-detail" aria-label="Selected node details" hidden></aside>
  </main>
</div>
<noscript>Graphify needs JavaScript to render the interactive graph. Open graph.json, wiki/index.md, or the Obsidian vault instead.</noscript>
<script>window.__GRAPHIFY_DATA__ = ${json};</script>
<script>
${js}
</script>
</body>
</html>
`
}

// ---------------------------------------------------------------------------
// Writing
// ---------------------------------------------------------------------------

async function writeInPool(items, worker, concurrency = 24) {
  let next = 0
  async function run() {
    for (;;) {
      const index = next
      next += 1
      if (index >= items.length) return
      await worker(items[index], index)
    }
  }
  const lanes = Math.min(concurrency, items.length)
  await Promise.all(Array.from({ length: lanes }, () => run()))
}

export async function writeGraphOutputs(root, graph) {
  const outputDir = join(root, OUTPUT_DIR)
  await fs.rm(outputDir, { recursive: true, force: true })
  await fs.mkdir(outputDir, { recursive: true })

  const [css, browserJs] = await Promise.all([
    fs.readFile(join(WEB_DIR, 'graph-view.css'), 'utf8'),
    fs.readFile(join(WEB_DIR, 'graph-view.js'), 'utf8'),
  ])

  const indexes = buildIndexes(graph)
  const clusters = graph.clusters ?? []
  const paths = makeObsidianPaths(graph, clusters)

  await Promise.all([
    fs.writeFile(join(outputDir, 'graph.json'), JSON.stringify(graph, null, 2)),
    fs.writeFile(join(outputDir, 'graph.html'), renderStandaloneHtml(graph, css, browserJs)),
    fs.writeFile(join(outputDir, 'GRAPH_REPORT.md'), renderReport(graph)),
  ])

  const obsidianDir = join(outputDir, 'obsidian')
  const wikiDir = join(outputDir, 'wiki')
  await fs.mkdir(join(obsidianDir, '.obsidian'), { recursive: true })
  await fs.mkdir(join(obsidianDir, 'files'), { recursive: true })
  await fs.mkdir(join(obsidianDir, 'symbols'), { recursive: true })
  await fs.mkdir(join(obsidianDir, 'clusters'), { recursive: true })
  await fs.mkdir(join(wikiDir, 'clusters'), { recursive: true })

  const writes = []
  writes.push({ file: join(obsidianDir, '.obsidian', 'app.json'), content: JSON.stringify({ alwaysUpdateLinks: true, newLinkFormat: 'relative', useMarkdownLinks: false }, null, 2) })
  writes.push({ file: join(obsidianDir, 'Graphify.md'), content: renderObsidianIndex(graph, clusters, paths) })
  writes.push({ file: join(obsidianDir, 'graph.canvas'), content: renderObsidianCanvas(graph, clusters, paths, indexes.nodeById) })
  for (const node of graph.nodes) {
    const path = paths.notePath.get(node.id)
    if (path === undefined) continue
    writes.push({ file: join(obsidianDir, path), content: renderObsidianNodeNote(node, graph, indexes, paths, clusters) })
  }
  for (const cluster of clusters) {
    writes.push({ file: join(obsidianDir, paths.clusterPaths.get(cluster.id)), content: renderObsidianClusterNote(cluster, graph, indexes, paths, clusters) })
  }
  await writeInPool(writes, async (item) => {
    await fs.mkdir(dirname(item.file), { recursive: true })
    await fs.writeFile(item.file, item.content)
  }, 24)

  const wikiWrites = []
  wikiWrites.push({ file: join(wikiDir, 'index.md'), content: wikiIndexPage(graph, clusters) })
  wikiWrites.push({ file: join(wikiDir, 'god-nodes.md'), content: wikiGodNodesPage(graph) })
  for (const cluster of clusters) {
    wikiWrites.push({ file: join(wikiDir, clusterWikiFile(cluster)), content: wikiClusterPage(cluster, graph, indexes) })
  }
  await writeInPool(wikiWrites, async (item) => {
    await fs.mkdir(dirname(item.file), { recursive: true })
    await fs.writeFile(item.file, item.content)
  }, 12)

  return {
    outputDir,
    relativeDir: OUTPUT_DIR,
    graphJson: OUTPUT_DIR + '/graph.json',
    html: OUTPUT_DIR + '/graph.html',
    report: OUTPUT_DIR + '/GRAPH_REPORT.md',
    obsidian: OUTPUT_DIR + '/obsidian/Graphify.md',
    obsidianCanvas: OUTPUT_DIR + '/obsidian/graph.canvas',
    wiki: OUTPUT_DIR + '/wiki/index.md',
    wikiGodNodes: OUTPUT_DIR + '/wiki/god-nodes.md',
    files: {
      graphJson: 'graph.json',
      html: 'graph.html',
      report: 'GRAPH_REPORT.md',
      obsidian: 'obsidian/Graphify.md',
      canvas: 'obsidian/graph.canvas',
      wiki: 'wiki/index.md',
      wikiGodNodes: 'wiki/god-nodes.md',
    },
  }
}
