/**
 * Local semantic-ish search for Graphify.
 *
 * This is a compact BM25 index over node labels, paths, summaries, and bounded
 * file text. It needs no embedding service or network and works with the same
 * graph.json the rest of the plugin uses. It is lexical, not a neural embedding
 * model, and that limitation is stated in the output and README.
 */
import { readFileSync } from 'node:fs'
import { extname, join } from 'node:path'
import { extractPdfText } from './pdf.js'

const STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'into', 'are', 'was', 'were',
  'you', 'your', 'our', 'not', 'but', 'can', 'all', 'any', 'has', 'have', 'how',
  'what', 'when', 'where', 'which', 'who', 'why', 'will', 'would', 'should',
  'и', 'в', 'во', 'не', 'на', 'что', 'как', 'это', 'для', 'по', 'с', 'со', 'из',
  'к', 'от', 'до', 'или', 'если', 'то', 'же', 'бы', 'ли', 'а', 'но', 'при', 'об',
])

const K1 = 1.2
const B = 0.75
const MAX_FILE_CHARS = 24000

function pushToken(counts, token) {
  if (typeof token !== 'string') return
  const value = token.toLowerCase()
  if (value.length < 2 || value.length > 80 || STOPWORDS.has(value)) return
  counts.set(value, (counts.get(value) ?? 0) + 1)
}

export function tokenize(text) {
  const raw = String(text ?? '').match(/[\p{L}\p{N}_]+/gu) ?? []
  const counts = new Map()
  for (const token of raw) {
    pushToken(counts, token)
    const withoutUnderscore = token.replace(/_/g, ' ')
    if (withoutUnderscore !== token) {
      for (const part of withoutUnderscore.split(/\s+/)) pushToken(counts, part)
    }
    if (/[a-z][A-Z]/.test(token)) {
      for (const part of token.split(/(?=[A-Z])/)) pushToken(counts, part)
    }
  }
  return counts
}

function mergeCounts(target, source, multiplier = 1) {
  for (const [token, count] of source) {
    target.set(token, (target.get(token) ?? 0) + count * multiplier)
  }
}

function readNodeText(root, node) {
  if (node.type !== 'file' || node.indexed === false) return ''
  try {
    const buffer = readFileSync(join(root, node.path))
    const extension = extname(node.path).toLowerCase()
    if (extension === '.pdf') return extractPdfText(buffer).slice(0, MAX_FILE_CHARS)
    if (buffer.includes(0)) return ''
    return buffer.toString('utf8').slice(0, MAX_FILE_CHARS)
  } catch {
    return ''
  }
}

export function buildSemanticIndex(root, graph) {
  const documents = []
  const df = new Map()
  let totalLength = 0
  for (const node of graph.nodes ?? []) {
    const title = String(node.label ?? '') + ' ' + String(node.path ?? '') + ' ' + String(node.category ?? '')
    const content = readNodeText(root, node)
    const counts = tokenize([title, node.summary ?? '', content].join(' '))
    const titleTokens = tokenize(title)
    const boost = node.type === 'symbol' ? 2 : 1
    mergeCounts(counts, titleTokens, boost)
    let length = 0
    for (const count of counts.values()) length += count
    if (length === 0) continue
    documents.push({
      id: node.id,
      counts,
      length,
      label: node.label,
      path: node.path,
      type: node.type,
      category: node.category,
      cluster: node.cluster,
    })
    totalLength += length
    for (const token of counts.keys()) df.set(token, (df.get(token) ?? 0) + 1)
  }
  return {
    version: 1,
    builtAt: new Date().toISOString(),
    project: graph.project,
    documents,
    df,
    totalDocuments: documents.length,
    averageLength: documents.length === 0 ? 0 : totalLength / documents.length,
  }
}

export function semanticSearch(graph, index, query, limit = 12) {
  if (index === null || index === undefined || !Array.isArray(index.documents)) return []
  const queryCounts = tokenize(query)
  if (queryCounts.size === 0) return []
  const nodeById = new Map((graph.nodes ?? []).map((node) => [node.id, node]))
  const total = index.totalDocuments
  const averageLength = Math.max(1, index.averageLength)
  const scored = []
  for (const document of index.documents) {
    let score = 0
    for (const [term, queryCount] of queryCounts) {
      const frequency = document.counts.get(term) ?? 0
      if (frequency === 0) continue
      const documentFrequency = index.df.get(term) ?? 0
      const idf = Math.log(1 + (total - documentFrequency + 0.5) / (documentFrequency + 0.5))
      const denominator = frequency + K1 * (1 - B + B * (document.length / averageLength))
      score += idf * ((frequency * (K1 + 1)) / denominator) * queryCount
    }
    if (score <= 0) continue
    const node = nodeById.get(document.id)
    if (node === undefined) continue
    const lowerQuery = String(query).trim().toLowerCase()
    if (lowerQuery.length > 0 && String(node.label ?? '').toLowerCase().includes(lowerQuery)) score += 3
    scored.push({ node, score: Math.round(score * 1000) / 1000 })
  }
  scored.sort((left, right) => right.score - left.score || (right.node.connections ?? 0) - (left.node.connections ?? 0) || left.node.label.localeCompare(right.node.label))
  const cap = Math.min(Math.max(1, Number.isInteger(limit) ? limit : 12), 50)
  return scored.slice(0, cap)
}
