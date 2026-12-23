/**
 * Graphify — local knowledge-graph builder.
 *
 * Scans a project directory, extracts files, symbols, imports, links, mentions,
 * and heuristic call edges, groups files into clusters, computes a readable
 * layout, and returns a plain JSON-serializable graph. No network or model
 * calls are made here.
 */
import { existsSync, readFileSync, readdirSync, realpathSync, statSync } from 'node:fs'
import { basename, dirname, extname, join, posix, resolve } from 'node:path'
import { collectGitInfo } from './git.js'
import { extractPdfText } from './pdf.js'

export const GENERATOR = 'dsh-graphify'
export const GRAPH_VERSION = 1

export const DEFAULT_CONFIG = {
  projectDir: '',
  maxFiles: 1500,
  maxFileBytes: 1024 * 1024,
  maxSymbols: 2200,
  maxSymbolsPerFile: 80,
  maxEdges: 16000,
  clusterMode: 'auto',
  clusterThreshold: 28,
}

const CLUSTER_COLORS = [
  '#4f8ef7', '#3d9970', '#e07a5f', '#b07cc6', '#d4a017', '#2a9d8f',
  '#e76f51', '#6c7bd9', '#7aa35a', '#c77dff', '#f4a261', '#4ea8de',
  '#9c6644', '#2ec4b6', '#ef476f', '#7f8c8d',
]

const CODE_EXTS = new Map([
  ['.c', 'c'], ['.h', 'c'], ['.cpp', 'cpp'], ['.cc', 'cpp'], ['.cxx', 'cpp'], ['.c++', 'cpp'],
  ['.hpp', 'cpp'], ['.hh', 'cpp'], ['.hxx', 'cpp'], ['.ipp', 'cpp'],
  ['.cs', 'csharp'], ['.java', 'java'], ['.kt', 'kotlin'], ['.kts', 'kotlin'],
  ['.js', 'javascript'], ['.mjs', 'javascript'], ['.cjs', 'javascript'], ['.jsx', 'javascript'],
  ['.ts', 'typescript'], ['.tsx', 'typescript'], ['.mts', 'typescript'], ['.cts', 'typescript'],
  ['.py', 'python'], ['.pyw', 'python'], ['.go', 'go'], ['.rs', 'rust'], ['.rb', 'ruby'],
  ['.php', 'php'], ['.swift', 'swift'], ['.scala', 'scala'], ['.sc', 'scala'],
  ['.lua', 'lua'], ['.sh', 'shell'], ['.bash', 'shell'], ['.zsh', 'shell'], ['.fish', 'shell'],
  ['.ps1', 'powershell'], ['.psm1', 'powershell'], ['.bat', 'batch'], ['.cmd', 'batch'],
  ['.asm', 'assembly'], ['.s', 'assembly'], ['.inc', 'assembly'], ['.ld', 'linker'],
  ['.sql', 'sql'], ['.vue', 'vue'], ['.svelte', 'svelte'], ['.dart', 'dart'],
  ['.r', 'r'], ['.pl', 'perl'], ['.pm', 'perl'], ['.zig', 'zig'], ['.nim', 'nim'],
  ['.m', 'objc'], ['.mm', 'objc'], ['.html', 'html'], ['.htm', 'html'],
  ['.css', 'css'], ['.scss', 'scss'], ['.sass', 'sass'], ['.less', 'less'],
  ['.hbs', 'handlebars'], ['.ejs', 'ejs'],
])

const DOC_EXTS = new Map([
  ['.md', 'markdown'], ['.markdown', 'markdown'], ['.mdx', 'markdown'],
  ['.txt', 'text'], ['.rst', 'rst'], ['.adoc', 'asciidoc'], ['.asciidoc', 'asciidoc'],
])

const CONFIG_EXTS = new Map([
  ['.json', 'json'], ['.jsonc', 'json'], ['.json5', 'json'],
  ['.yaml', 'yaml'], ['.yml', 'yaml'], ['.toml', 'toml'], ['.xml', 'xml'],
  ['.ini', 'ini'], ['.cfg', 'ini'], ['.conf', 'text'], ['.properties', 'properties'],
  ['.gradle', 'groovy'], ['.mk', 'makefile'], ['.cmake', 'cmake'], ['.nix', 'nix'],
])

const DATA_EXTS = new Map([
  ['.csv', 'csv'], ['.tsv', 'tsv'],
])

const IMAGE_EXTS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.bmp', '.ico', '.avif',
])

const DOCUMENT_EXTS = new Set([
  '.pdf', '.doc', '.docx', '.odt', '.rtf', '.epub',
])

const SKIP_DIRS = new Set([
  '.git', '.svn', '.hg', '.dsh', 'node_modules', 'graphify-out', '.pnpm-store',
  'dist', 'build', 'builds', 'target', 'out', 'vendor', 'third_party', 'third-party',
  '.venv', 'venv', 'env', '__pycache__', '.pytest_cache', '.mypy_cache', '.ruff_cache',
  '.next', '.nuxt', '.svelte-kit', '.turbo', '.parcel-cache', '.cache', '.gradle',
  '.idea', '.vscode', '.vs', 'coverage', '.nyc_output', 'logs', 'tmp', 'temp',
  '.terraform', 'Pods', 'DerivedData', 'obj', '.gitlab', '.hgcheck',
])

const CONTROL_NAMES = new Set([
  'if', 'for', 'while', 'switch', 'catch', 'return', 'sizeof', 'alignof', 'decltype',
  'static_assert', 'noexcept', 'requires', 'do', 'else', 'try', 'throw', 'new', 'delete',
  'typeof', 'namespace', 'class', 'struct', 'enum', 'union', 'typedef', 'using', 'template',
  'operator', 'constexpr', 'const', 'volatile', 'extern', 'public', 'private', 'protected',
  'case', 'default', 'goto', 'break', 'continue', 'await', 'import', 'export', 'from',
  'with', 'assert', 'yield', 'lambda', 'print', 'echo', 'match',
])

const ATTRIBUTE_NAMES = new Set([
  '__attribute__', '__declspec', 'alignas', 'alignof', 'decltype', 'noexcept',
  'requires', 'static_assert', 'sizeof', 'typeof',
])

function messageOf(error) {
  if (error !== null && typeof error === 'object' && typeof error.message === 'string') return error.message
  return String(error)
}

export function normalizeConfig(raw) {
  const value = raw !== null && typeof raw === 'object' ? raw : {}
  const int = (input, fallback, min, max) => {
    const parsed = Number(input)
    if (!Number.isFinite(parsed)) return fallback
    return Math.min(max, Math.max(min, Math.trunc(parsed)))
  }
  const mode = value.clusterMode === 'community' || value.clusterMode === 'directory'
    ? value.clusterMode
    : 'auto'
  return {
    projectDir: typeof value.projectDir === 'string' ? value.projectDir : '',
    maxFiles: int(value.maxFiles, DEFAULT_CONFIG.maxFiles, 10, 20000),
    maxFileBytes: int(value.maxFileBytes, DEFAULT_CONFIG.maxFileBytes, 4096, 20 * 1024 * 1024),
    maxSymbols: int(value.maxSymbols, DEFAULT_CONFIG.maxSymbols, 20, 20000),
    maxSymbolsPerFile: int(value.maxSymbolsPerFile, DEFAULT_CONFIG.maxSymbolsPerFile, 5, 500),
    maxEdges: int(value.maxEdges, DEFAULT_CONFIG.maxEdges, 50, 100000),
    clusterMode: mode,
    clusterThreshold: int(value.clusterThreshold, DEFAULT_CONFIG.clusterThreshold, 4, 500),
  }
}

export function resolveProjectRoot(candidate, config = {}, fallbacks = []) {
  const list = [
    typeof candidate === 'string' ? candidate.trim() : '',
    config.projectDir ?? '',
    ...fallbacks,
  ].filter((item) => typeof item === 'string' && item.trim().length > 0)
  const selected = list.length > 0 ? list[0] : process.cwd()
  return resolve(selected)
}

// ---------------------------------------------------------------------------
// File classification, ignore rules, and collection
// ---------------------------------------------------------------------------

function classifyFile(fileName) {
  const lower = fileName.toLowerCase()
  if (/^(makefile|gnumakefile)(\..*)?$/.test(lower)) return { category: 'config', language: 'makefile' }
  if (lower === 'cmakelists.txt' || lower.endsWith('.cmake')) return { category: 'config', language: 'cmake' }
  if (/^(dockerfile|containerfile)(\..*)?$/.test(lower)) return { category: 'config', language: 'dockerfile' }
  if (/^(kconfig|kbuild)(\..*)?$/.test(lower)) return { category: 'config', language: 'kconfig' }
  if (/^(justfile|procfile|requirements\.txt|constraints\.txt)$/.test(lower)) return { category: 'config', language: 'text' }
  if (/^(gemfile|rakefile|vagrantfile|podfile)$/.test(lower)) return { category: 'code', language: 'ruby' }
  if (/^(readme|license|licence|copying|authors|changelog|changes|notice|contributing|install|todo)(\.[a-z0-9]+)?$/.test(lower)) {
    if (lower.endsWith('.md') || lower.endsWith('.markdown')) return { category: 'doc', language: 'markdown' }
    return { category: 'doc', language: 'text' }
  }
  const ext = extname(lower)
  if (CODE_EXTS.has(ext)) return { category: 'code', language: CODE_EXTS.get(ext) }
  if (DOC_EXTS.has(ext)) return { category: 'doc', language: DOC_EXTS.get(ext) }
  if (CONFIG_EXTS.has(ext)) return { category: 'config', language: CONFIG_EXTS.get(ext) }
  if (DATA_EXTS.has(ext)) return { category: 'data', language: DATA_EXTS.get(ext) }
  if (IMAGE_EXTS.has(ext)) return { category: 'image', language: 'image' }
  if (DOCUMENT_EXTS.has(ext)) return { category: 'document', language: 'document' }
  return null
}

function escapeRegex(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function globBody(pattern) {
  let out = ''
  for (let i = 0; i < pattern.length; i += 1) {
    const ch = pattern[i]
    if (ch === '*') {
      if (pattern[i + 1] === '*') {
        i += 1
        if (pattern[i + 1] === '/') {
          i += 1
          out += '(?:.*/)?'
        } else {
          out += '.*'
        }
      } else {
        out += '[^/]*'
      }
    } else if (ch === '?') {
      out += '[^/]'
    } else if (ch === '[') {
      const end = pattern.indexOf(']', i + 1)
      if (end > i) {
        out += pattern.slice(i, end + 1)
        i = end
      } else {
        out += '\\['
      }
    } else {
      out += escapeRegex(ch)
    }
  }
  return out
}

function loadIgnorePatterns(root) {
  const file = join(root, '.graphifyignore')
  if (!existsSync(file)) return []
  let text
  try {
    text = readFileSync(file, 'utf8')
  } catch {
    return []
  }
  const patterns = []
  for (const rawLine of text.split(/\r?\n/)) {
    let line = rawLine.trim()
    if (line.length === 0 || line.startsWith('#')) continue
    let negative = false
    if (line.startsWith('!')) {
      negative = true
      line = line.slice(1).trim()
    }
    if (line.length === 0) continue
    let dirOnly = line.endsWith('/')
    if (dirOnly) line = line.replace(/\/+$/, '')
    line = line.replace(/^\.\//, '')
    const anchored = line.startsWith('/')
    if (anchored) line = line.replace(/^\/+/, '')
    if (line.length === 0) continue
    const body = globBody(line)
    const hasSlash = line.includes('/') || anchored
    let expression
    if (hasSlash) {
      expression = '^' + body + (dirOnly ? '(?:/|$)' : '$')
    } else {
      expression = '(?:^|/)' + body + (dirOnly ? '(?:/|$)' : '$')
    }
    try {
      patterns.push({ negative, dirOnly, regex: new RegExp(expression) })
    } catch {
      /* Invalid ignore pattern is skipped. */
    }
  }
  return patterns
}

function isIgnoredPath(rel, patterns) {
  let ignored = false
  for (const pattern of patterns) {
    if (pattern.regex.test(rel)) ignored = !pattern.negative
  }
  return ignored
}

function readSource(abs, maxBytes, category, fileName = '') {
  let stat
  try {
    stat = statSync(abs)
  } catch (error) {
    return { bytes: 0, text: null, indexed: false, reason: 'unreadable', message: messageOf(error) }
  }
  const isPdf = category === 'document' && fileName.toLowerCase().endsWith('.pdf')
  if (isPdf && stat.size <= maxBytes) {
    try {
      const buffer = readFileSync(abs)
      const text = extractPdfText(buffer)
      if (text.length >= 8) return { bytes: stat.size, text, indexed: true, reason: '' }
    } catch {
      /* Fall through to the binary document result. */
    }
  }
  if (category === 'image' || category === 'document') {
    if (stat.size > maxBytes) return { bytes: stat.size, text: null, indexed: false, reason: 'too-large' }
    return { bytes: stat.size, text: null, indexed: false, reason: 'binary' }
  }
  if (stat.size > maxBytes) {
    return { bytes: stat.size, text: null, indexed: false, reason: 'too-large' }
  }
  let buffer
  try {
    buffer = readFileSync(abs)
  } catch (error) {
    return { bytes: stat.size, text: null, indexed: false, reason: 'unreadable', message: messageOf(error) }
  }
  if (buffer.includes(0)) {
    return { bytes: stat.size, text: null, indexed: false, reason: 'binary' }
  }
  return {
    bytes: stat.size,
    text: buffer.toString('utf8').replace(/^\uFEFF/, ''),
    indexed: true,
    reason: '',
  }
}

function collectProjectFiles(root, config, options = {}) {
  const patterns = loadIgnorePatterns(root)
  const skipAbsolute = new Set((options.ignoreDirs ?? []).filter((item) => typeof item === 'string').map((item) => resolve(item).toLowerCase()))
  const skipped = {
    ignoredDirs: 0,
    ignoredFiles: 0,
    unsupported: 0,
    symlinks: 0,
    tooLarge: 0,
    binary: 0,
    unreadable: 0,
    fileLimit: false,
  }
  const files = []

  function walk(directory, relDir) {
    if (files.length >= config.maxFiles) {
      skipped.fileLimit = true
      return
    }
    let entries
    try {
      entries = readdirSync(directory, { withFileTypes: true })
    } catch (error) {
      skipped.unreadable += 1
      return
    }
    entries.sort((left, right) => left.name.localeCompare(right.name, 'en'))
    for (const entry of entries) {
      if (files.length >= config.maxFiles) {
        skipped.fileLimit = true
        break
      }
      const rel = relDir.length > 0 ? relDir + '/' + entry.name : entry.name
      if (entry.isSymbolicLink()) {
        skipped.symlinks += 1
        continue
      }
      if (entry.isDirectory()) {
        if (entry.name.startsWith('.') && entry.name !== '.github') {
          skipped.ignoredDirs += 1
          continue
        }
        const absoluteDirectory = join(directory, entry.name)
        if (skipAbsolute.has(resolve(absoluteDirectory).toLowerCase()) || SKIP_DIRS.has(entry.name) || isIgnoredPath(rel, patterns)) {
          skipped.ignoredDirs += 1
          continue
        }
        walk(absoluteDirectory, rel)
        continue
      }
      if (!entry.isFile()) continue
      if (entry.name.startsWith('.')) {
        skipped.ignoredFiles += 1
        continue
      }
      if (isIgnoredPath(rel, patterns)) {
        skipped.ignoredFiles += 1
        continue
      }
      const kind = classifyFile(entry.name)
      if (kind === null) {
        skipped.unsupported += 1
        continue
      }
      const abs = join(directory, entry.name)
      const source = readSource(abs, config.maxFileBytes, kind.category, entry.name)
      if (source.reason === 'too-large') skipped.tooLarge += 1
      else if (source.reason === 'binary' && kind.category !== 'image' && kind.category !== 'document') skipped.binary += 1
      else if (source.reason === 'unreadable') skipped.unreadable += 1
      files.push({
        rel,
        abs,
        name: entry.name,
        category: kind.category,
        language: kind.language,
        bytes: source.bytes,
        text: source.text,
        indexed: source.indexed,
        reason: source.reason,
      })
    }
  }

  walk(root, '')
  return { files, skipped, patterns }
}

// ---------------------------------------------------------------------------
// Text masking and small source helpers
// ---------------------------------------------------------------------------

function maskCode(text, options = {}) {
  const lineComments = options.lineComments ?? ['//']
  const blankStrings = options.blankStrings !== false
  const blockComments = options.blockComments !== false
  const htmlComments = options.htmlComments === true
  const triple = options.triple === true
  const quotes = options.quotes ?? ["'", '"']
  const chars = text.split('')
  const length = text.length
  const blank = (start, end) => {
    const limit = Math.min(end, length)
    for (let index = start; index < limit; index += 1) {
      if (chars[index] !== '\n' && chars[index] !== '\r') chars[index] = ' '
    }
  }
  let index = 0
  while (index < length) {
    const ch = text[index]
    let lineComment = null
    for (const token of lineComments) {
      if (text.startsWith(token, index)) {
        lineComment = token
        break
      }
    }
    if (lineComment !== null) {
      let end = index + lineComment.length
      while (end < length && text[end] !== '\n') end += 1
      blank(index, end)
      index = end
      continue
    }
    if (blockComments && ch === '/' && text[index + 1] === '*') {
      let end = text.indexOf('*/', index + 2)
      end = end < 0 ? length : end + 2
      blank(index, end)
      index = end
      continue
    }
    if (htmlComments && text.startsWith('<!--', index)) {
      let end = text.indexOf('-->', index + 4)
      end = end < 0 ? length : end + 3
      blank(index, end)
      index = end
      continue
    }
    if (quotes.includes(ch)) {
      const tripleMode = triple && text.startsWith(ch.repeat(3), index)
      const quote = tripleMode ? ch.repeat(3) : ch
      let end = index + quote.length
      while (end < length) {
        if (text[end] === '\\') {
          end += 2
          continue
        }
        if (tripleMode) {
          if (text.startsWith(quote, end)) {
            end += 3
            break
          }
        } else if (text[end] === quote) {
          end += 1
          break
        }
        end += 1
      }
      end = Math.min(end, length)
      if (blankStrings) blank(index, end)
      index = end
      continue
    }
    index += 1
  }
  return chars.join('')
}

function buildLineIndex(text) {
  const starts = [0]
  for (let index = 0; index < text.length; index += 1) {
    if (text[index] === '\n') starts.push(index + 1)
  }
  return {
    starts,
    count: starts.length,
    lineAt(offset) {
      let low = 0
      let high = starts.length - 1
      while (low < high) {
        const middle = (low + high + 1) >> 1
        if (starts[middle] <= offset) low = middle
        else high = middle - 1
      }
      return low + 1
    },
    lineStart(line) {
      return starts[Math.max(0, Math.min(starts.length - 1, line - 1))] ?? 0
    },
    lineText(textValue, line) {
      const start = starts[Math.max(0, Math.min(starts.length - 1, line - 1))] ?? 0
      let end = textValue.indexOf('\n', start)
      if (end < 0) end = textValue.length
      return textValue.slice(start, end).replace(/\r$/, '')
    },
  }
}

function snippetAt(text, lines, offset, max = 180) {
  const line = lines.lineAt(offset)
  const raw = lines.lineText(text, line).trim()
  const summary = raw.length > max ? raw.slice(0, max - 1) + '…' : raw
  return { line, summary }
}

function findMatching(text, openIndex, openChar, closeChar) {
  let depth = 0
  for (let index = openIndex; index < text.length; index += 1) {
    const ch = text[index]
    if (ch === openChar) depth += 1
    else if (ch === closeChar) {
      depth -= 1
      if (depth === 0) return index
    }
  }
  return -1
}

function collapseWhitespace(text) {
  return text.replace(/\s+/g, ' ').trim()
}

function truncateText(text, max) {
  const value = collapseWhitespace(text)
  return value.length > max ? value.slice(0, max - 1) + '…' : value
}

function plainInline(text) {
  return collapseWhitespace(
    text
      .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      .replace(/`([^`]+)`/g, '$1')
      .replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_match, target, alias) => alias || target)
      .replace(/[*_~]+/g, '')
      .replace(/<[^>]+>/g, ' '),
  )
}

function markdownFenceMask(text) {
  const parts = text.split(/(?<=\n)/)
  const output = []
  let inFence = false
  let fenceChar = ''
  let fenceLength = 0
  for (const part of parts) {
    const match = /^\s*(`{3,}|~{3,})/.exec(part)
    if (!inFence && match !== null) {
      inFence = true
      fenceChar = match[1][0]
      fenceLength = match[1].length
      output.push(part.replace(/[^\r\n]/g, ' '))
      continue
    }
    if (inFence) {
      if (match !== null && match[1][0] === fenceChar && match[1].length >= fenceLength) {
        inFence = false
      }
      output.push(part.replace(/[^\r\n]/g, ' '))
      continue
    }
    output.push(part)
  }
  return output.join('')
}

function makeSymbolList() {
  const seen = new Set()
  const symbols = []
  return {
    symbols,
    add(item) {
      const key = item.dedupeKey ?? (item.category + '\0' + item.name + (item.category === 'section' ? '\0' + item.line : ''))
      if (seen.has(key)) return
      seen.add(key)
      symbols.push(item)
    },
  }
}

// ---------------------------------------------------------------------------
// Language parsers
// ---------------------------------------------------------------------------

function functionCandidate(segment) {
  let search = 0
  for (let open = segment.indexOf('(', search); open !== -1; open = segment.indexOf('(', open + 1)) {
    const before = segment.slice(0, open)
    const match = /([~A-Za-z_]\w*|operator\s*[^\s(]+)\s*$/.exec(before)
    if (match === null) continue
    const rawName = match[1]
    const name = rawName.replace(/\s+/g, '')
    if (CONTROL_NAMES.has(name) || ATTRIBUTE_NAMES.has(name)) continue
    if (name === 'operator') continue
    const close = findMatching(segment, open, '(', ')')
    if (close < 0) continue
    const nameStart = match.index
    const prefixRaw = before.slice(0, nameStart)
    const prefix = prefixRaw.trim()
    if (/[.@]$/.test(prefix) || prefix.endsWith('->')) continue
    if (/\b(?:if|for|while|switch|catch|return|else|do|try|throw|new|delete|sizeof|typeof|alignof|decltype|noexcept|requires)\b/.test(prefix)) continue
    if (/(^|[^=!<>+\-*/%&|^])=(?!=|>)/.test(prefix)) continue
    if (prefix.endsWith(']')) continue
    const cleanPrefix = prefix.replace(/^(?:template\s*<[\s\S]*?>\s*)+/, '').trim()
    if (cleanPrefix.length === 0 && !/^[A-Z_~]/.test(name)) continue
    return { name, offset: nameStart }
  }
  return null
}

function stripPreprocessor(code) {
  return code.replace(/^[ \t]*#.*$/gm, (line) => line.replace(/[^\r\n]/g, ' '))
}

function scanBraceFunctions(code, original, lines, symbols) {
  let segmentStart = 0
  for (let index = 0; index < code.length; index += 1) {
    const ch = code[index]
    if (ch === '{') {
      const segment = code.slice(segmentStart, index)
      const candidate = functionCandidate(segment)
      if (candidate !== null) {
        const location = snippetAt(original, lines, segmentStart + candidate.offset)
        symbols.add({
          name: candidate.name,
          category: 'function',
          line: location.line,
          bodyStart: index,
          bodyEnd: Math.max(index, findMatching(code, index, '{', '}')),
          summary: location.summary,
        })
      }
      segmentStart = index + 1
    } else if (ch === ';' || ch === '}') {
      segmentStart = index + 1
    }
  }
}

function parseCLike(text) {
  const masked = maskCode(text, { lineComments: ['//'], quotes: ["'", '"'], blankStrings: true })
  const keepStrings = maskCode(text, { lineComments: ['//'], quotes: ["'", '"'], blankStrings: false })
  const code = stripPreprocessor(masked)
  const lines = buildLineIndex(text)
  const list = makeSymbolList()
  const imports = []

  for (const match of keepStrings.matchAll(/^[ \t]*#[ \t]*include[ \t]*[<"]([^>"]+)[>"]/gm)) {
    imports.push({ type: 'includes', spec: match[1] })
  }
  for (const match of masked.matchAll(/^[ \t]*#[ \t]*define[ \t]+([A-Za-z_]\w*)([^\r\n]*)/gm)) {
    const rest = match[2].trim()
    if (rest.length === 0 || /^\([^)]*\)\s*$/.test(rest)) continue
    const location = snippetAt(text, lines, (match.index ?? 0) + match[0].indexOf(match[1]))
    list.add({
      name: match[1],
      category: 'macro',
      line: location.line,
      bodyStart: -1,
      bodyEnd: -1,
      summary: location.summary,
    })
  }

  const classRe = /\b(class|struct|enum(?:\s+class)?|union|interface|record)\s+([A-Za-z_]\w*)\b/g
  for (const match of code.matchAll(classRe)) {
    const keyword = match[1].startsWith('enum') ? 'enum' : match[1]
    const after = match.index + match[0].length
    const brace = code.indexOf('{', after)
    if (brace < 0) continue
    const between = code.slice(after, brace)
    if (between.includes(';') || between.length > 400) continue
    const location = snippetAt(text, lines, match.index)
    list.add({
      name: match[2],
      category: keyword,
      line: location.line,
      bodyStart: brace,
      bodyEnd: Math.max(brace, findMatching(code, brace, '{', '}')),
      summary: location.summary,
    })
  }
  scanBraceFunctions(code, text, lines, list)
  return { symbols: list.symbols, imports, masked: code }
}

function findBodyBrace(code, from, limit = 400) {
  const end = Math.min(code.length, from + limit)
  for (let index = from; index < end; index += 1) {
    if (code[index] === '{') return index
    if (code[index] === ';') return -1
  }
  return -1
}

function parseJavaScript(text) {
  const masked = maskCode(text, { lineComments: ['//'], quotes: ["'", '"', '`'], blankStrings: true })
  const keepStrings = maskCode(text, { lineComments: ['//'], quotes: ["'", '"', '`'], blankStrings: false })
  const lines = buildLineIndex(text)
  const list = makeSymbolList()
  const imports = []

  for (const match of keepStrings.matchAll(/\bfrom\s*['"]([^'"]+)['"]/g)) imports.push({ type: 'imports', spec: match[1] })
  for (const match of keepStrings.matchAll(/\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/g)) imports.push({ type: 'imports', spec: match[1] })
  for (const match of keepStrings.matchAll(/\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g)) imports.push({ type: 'imports', spec: match[1] })
  for (const match of keepStrings.matchAll(/\bimport\s+['"]([^'"]+)['"]/g)) imports.push({ type: 'imports', spec: match[1] })

  for (const match of masked.matchAll(/\b(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)\s*\(/g)) {
    const brace = findBodyBrace(masked, match.index + match[0].length)
    if (brace < 0) continue
    const location = snippetAt(text, lines, match.index + match[0].indexOf(match[1]))
    list.add({
      name: match[1],
      category: 'function',
      line: location.line,
      bodyStart: brace,
      bodyEnd: Math.max(brace, findMatching(masked, brace, '{', '}')),
      summary: location.summary,
    })
  }

  for (const match of masked.matchAll(/\bclass\s+([A-Za-z_$][\w$]*)/g)) {
    const brace = findBodyBrace(masked, match.index + match[0].length)
    if (brace < 0) continue
    const end = Math.max(brace, findMatching(masked, brace, '{', '}'))
    const location = snippetAt(text, lines, match.index + match[0].indexOf(match[1]))
    list.add({
      name: match[1],
      category: 'class',
      line: location.line,
      bodyStart: brace,
      bodyEnd: end,
      summary: location.summary,
    })
    const body = masked.slice(brace + 1, end)
    const methodRe = /(?:^|[^\w$])(?:public\s+|private\s+|protected\s+|static\s+|async\s+|get\s+|set\s+|readonly\s+|override\s+|abstract\s+)*([A-Za-z_$][\w$]*)\s*\([^()]*\)\s*(?::\s*[^={\n]+)?\{/g
    for (const method of body.matchAll(methodRe)) {
      const name = method[1]
      if (CONTROL_NAMES.has(name) || name === 'function') continue
      const braceOffset = brace + 1 + method.index + method[0].lastIndexOf('{')
      const locationMethod = snippetAt(text, lines, brace + 1 + method.index + method[0].lastIndexOf(name))
      list.add({
        name,
        category: 'method',
        line: locationMethod.line,
        bodyStart: braceOffset,
        bodyEnd: Math.max(braceOffset, findMatching(masked, braceOffset, '{', '}')),
        summary: locationMethod.summary,
      })
    }
  }

  const assignmentRe = /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?(?:function\b|\([^()]*\)\s*=>|[A-Za-z_$][\w$]*\s*=>)/g
  for (const match of masked.matchAll(assignmentRe)) {
    const after = match.index + match[0].length
    let cursor = after
    while (cursor < masked.length && /\s/.test(masked[cursor])) cursor += 1
    let bodyStart = cursor
    let bodyEnd = cursor
    if (masked[cursor] === '{') {
      bodyStart = cursor
      bodyEnd = Math.max(cursor, findMatching(masked, cursor, '{', '}'))
    } else if (match[0].includes('=>')) {
      let depth = 0
      let index = cursor
      while (index < masked.length) {
        const ch = masked[index]
        if (ch === '(' || ch === '[' || ch === '{') depth += 1
        else if (ch === ')' || ch === ']' || ch === '}') {
          if (depth === 0) break
          depth -= 1
        } else if (depth === 0 && (ch === ';' || ch === '\n')) break
        index += 1
      }
      bodyEnd = index
    } else {
      const brace = findBodyBrace(masked, after)
      if (brace < 0) continue
      bodyStart = brace
      bodyEnd = Math.max(brace, findMatching(masked, brace, '{', '}'))
    }
    const location = snippetAt(text, lines, match.index + match[0].indexOf(match[1]))
    list.add({
      name: match[1],
      category: 'function',
      line: location.line,
      bodyStart,
      bodyEnd,
      summary: location.summary,
    })
  }

  for (const match of masked.matchAll(/\binterface\s+([A-Za-z_$][\w$]*)/g)) {
    const brace = findBodyBrace(masked, match.index + match[0].length)
    const location = snippetAt(text, lines, match.index + match[0].indexOf(match[1]))
    list.add({
      name: match[1],
      category: 'interface',
      line: location.line,
      bodyStart: brace,
      bodyEnd: brace < 0 ? -1 : Math.max(brace, findMatching(masked, brace, '{', '}')),
      summary: location.summary,
    })
  }
  for (const match of masked.matchAll(/\btype\s+([A-Za-z_$][\w$]*)\s*=/g)) {
    const location = snippetAt(text, lines, match.index + match[0].indexOf(match[1]))
    list.add({ name: match[1], category: 'type', line: location.line, bodyStart: -1, bodyEnd: -1, summary: location.summary })
  }
  for (const match of masked.matchAll(/\benum\s+([A-Za-z_$][\w$]*)/g)) {
    const brace = findBodyBrace(masked, match.index + match[0].length)
    const location = snippetAt(text, lines, match.index + match[0].indexOf(match[1]))
    list.add({
      name: match[1],
      category: 'enum',
      line: location.line,
      bodyStart: brace,
      bodyEnd: brace < 0 ? -1 : Math.max(brace, findMatching(masked, brace, '{', '}')),
      summary: location.summary,
    })
  }

  return { symbols: list.symbols, imports, masked }
}

function parsePython(text) {
  const masked = maskCode(text, { lineComments: ['#'], quotes: ["'", '"'], triple: true, blankStrings: true })
  const keepStrings = maskCode(text, { lineComments: ['#'], quotes: ["'", '"'], triple: true, blankStrings: false })
  const lines = buildLineIndex(text)
  const list = makeSymbolList()
  const imports = []
  const rawLines = masked.split('\n')
  const rows = []
  let offset = 0
  for (let index = 0; index < rawLines.length; index += 1) {
    rows.push({ text: rawLines[index], start: offset, index })
    offset += rawLines[index].length + 1
  }

  for (const match of keepStrings.split(/\r?\n/)) {
    const fromMatch = /^\s*from\s+([.\w]+)\s+import\s+(.+?)\s*$/.exec(match)
    if (fromMatch !== null) {
      const moduleName = fromMatch[1]
      imports.push({ type: 'imports', spec: moduleName })
      const names = fromMatch[2].replace(/[()]/g, '').split(',')
      for (const raw of names) {
        const name = raw.trim().split(/\s+as\s+/)[0].trim()
        if (!/^[A-Za-z_]\w*$/.test(name)) continue
        imports.push({ type: 'imports', spec: moduleName.endsWith('.') ? moduleName + name : moduleName + '.' + name })
      }
      continue
    }
    const importMatch = /^\s*import\s+(.+?)\s*$/.exec(match)
    if (importMatch !== null) {
      for (const raw of importMatch[1].split(',')) {
        const name = raw.trim().split(/\s+as\s+/)[0].trim()
        if (name.length > 0) imports.push({ type: 'imports', spec: name })
      }
    }
  }

  function bodyEndAfter(rowIndex, indent) {
    for (let index = rowIndex + 1; index < rows.length; index += 1) {
      const row = rows[index]
      if (row.text.trim().length === 0) continue
      const rowIndent = /^\s*/.exec(row.text)[0].length
      if (rowIndent <= indent) return row.start
    }
    return masked.length
  }

  for (let index = 0; index < rows.length; index += 1) {
    const row = rows[index]
    const match = /^(\s*)((?:async\s+)?def|class)\s+([A-Za-z_]\w*)\s*[(:]/.exec(row.text)
    if (match === null) continue
    const indent = match[1].length
    const keyword = match[2]
    const name = match[3]
    const isClass = keyword === 'class'
    const line = index + 1
    const bodyStart = row.start + row.text.length + 1
    const bodyEnd = bodyEndAfter(index, indent)
    const rawLine = lines.lineText(text, line).trim()
    list.add({
      name,
      category: isClass ? 'class' : 'function',
      line,
      bodyStart,
      bodyEnd: Math.max(bodyStart, bodyEnd),
      summary: rawLine,
    })
  }

  return { symbols: list.symbols, imports, masked }
}

function parseGo(text) {
  const masked = maskCode(text, { lineComments: ['//'], quotes: ["'", '"', '`'], blankStrings: true })
  const keepStrings = maskCode(text, { lineComments: ['//'], quotes: ["'", '"', '`'], blankStrings: false })
  const lines = buildLineIndex(text)
  const list = makeSymbolList()
  const imports = []
  for (const match of keepStrings.matchAll(/\bimport\s+(?:\(([\s\S]*?)\)|"([^"]+)")/g)) {
    if (match[2] !== undefined) imports.push({ type: 'imports', spec: match[2] })
    else {
      for (const inner of match[1].matchAll(/"([^"]+)"/g)) imports.push({ type: 'imports', spec: inner[1] })
    }
  }
  for (const match of masked.matchAll(/\bfunc\s+(?:\([^)]*\)\s*)?([A-Za-z_]\w*)\s*\(/g)) {
    const brace = findBodyBrace(masked, match.index + match[0].length)
    if (brace < 0) continue
    const location = snippetAt(text, lines, match.index + match[0].indexOf(match[1]))
    list.add({
      name: match[1], category: 'function', line: location.line,
      bodyStart: brace, bodyEnd: Math.max(brace, findMatching(masked, brace, '{', '}')), summary: location.summary,
    })
  }
  for (const match of masked.matchAll(/\btype\s+([A-Za-z_]\w*)\s+(struct|interface)\b/g)) {
    const brace = findBodyBrace(masked, match.index + match[0].length)
    const location = snippetAt(text, lines, match.index + match[0].indexOf(match[1]))
    list.add({
      name: match[1], category: match[2], line: location.line,
      bodyStart: brace, bodyEnd: brace < 0 ? -1 : Math.max(brace, findMatching(masked, brace, '{', '}')), summary: location.summary,
    })
  }
  return { symbols: list.symbols, imports, masked }
}

function parseRust(text) {
  const masked = maskCode(text, { lineComments: ['//'], quotes: ["'", '"'], blankStrings: true })
  const keepStrings = maskCode(text, { lineComments: ['//'], quotes: ["'", '"'], blankStrings: false })
  const lines = buildLineIndex(text)
  const list = makeSymbolList()
  const imports = []
  for (const match of keepStrings.matchAll(/\buse\s+([^;]+);/g)) {
    const spec = match[1].trim().split(/\s+as\s+/)[0].replace(/\{.*$/, '').trim()
    if (spec.length > 0) imports.push({ type: 'imports', spec })
  }
  for (const match of masked.matchAll(/\b(?:pub(?:\([^)]*\))?\s+)?(?:async\s+)?fn\s+([A-Za-z_]\w*)\s*\(/g)) {
    const brace = findBodyBrace(masked, match.index + match[0].length)
    if (brace < 0) continue
    const location = snippetAt(text, lines, match.index + match[0].indexOf(match[1]))
    list.add({
      name: match[1], category: 'function', line: location.line,
      bodyStart: brace, bodyEnd: Math.max(brace, findMatching(masked, brace, '{', '}')), summary: location.summary,
    })
  }
  for (const match of masked.matchAll(/\b(?:pub(?:\([^)]*\))?\s+)?(struct|enum|trait|union|type)\s+([A-Za-z_]\w*)/g)) {
    const brace = findBodyBrace(masked, match.index + match[0].length)
    const location = snippetAt(text, lines, match.index + match[0].indexOf(match[2]))
    list.add({
      name: match[2], category: match[1] === 'union' ? 'struct' : match[1], line: location.line,
      bodyStart: brace, bodyEnd: brace < 0 ? -1 : Math.max(brace, findMatching(masked, brace, '{', '}')), summary: location.summary,
    })
  }
  return { symbols: list.symbols, imports, masked }
}

function parseRuby(text) {
  const masked = maskCode(text, { lineComments: ['#'], quotes: ["'", '"'], blankStrings: true })
  const keepStrings = maskCode(text, { lineComments: ['#'], quotes: ["'", '"'], blankStrings: false })
  const lines = buildLineIndex(text)
  const list = makeSymbolList()
  const imports = []
  for (const match of keepStrings.matchAll(/\brequire_relative\s+['"]([^'"]+)['"]/g)) imports.push({ type: 'requires', spec: match[1] })
  for (const match of masked.matchAll(/^[ \t]*(?:def|def self\.)\s+([A-Za-z_]\w*[!?=]?)/gm)) {
    const location = snippetAt(text, lines, match.index)
    list.add({ name: match[1], category: 'function', line: location.line, bodyStart: -1, bodyEnd: -1, summary: location.summary })
  }
  for (const match of masked.matchAll(/^[ \t]*(class|module)\s+([A-Za-z_]\w*)/gm)) {
    const location = snippetAt(text, lines, match.index)
    list.add({ name: match[2], category: match[1] === 'module' ? 'module' : 'class', line: location.line, bodyStart: -1, bodyEnd: -1, summary: location.summary })
  }
  return { symbols: list.symbols, imports, masked }
}

function parseShell(text) {
  const masked = maskCode(text, { lineComments: ['#'], quotes: ["'", '"'], blankStrings: true })
  const lines = buildLineIndex(text)
  const list = makeSymbolList()
  const patterns = [
    /^[ \t]*function\s+([A-Za-z_][\w-]*)\s*(?:\(\))?\s*\{/gm,
    /^[ \t]*([A-Za-z_][\w-]*)\s*\(\)\s*\{/gm,
  ]
  for (const pattern of patterns) {
    for (const match of masked.matchAll(pattern)) {
      const brace = masked.indexOf('{', match.index)
      if (brace < 0) continue
      const location = snippetAt(text, lines, match.index)
      list.add({
        name: match[1], category: 'function', line: location.line,
        bodyStart: brace, bodyEnd: Math.max(brace, findMatching(masked, brace, '{', '}')), summary: location.summary,
      })
    }
  }
  return { symbols: list.symbols, imports: [], masked }
}

function parseAssembly(text) {
  const masked = maskCode(text, { lineComments: [';', '#', '//'], quotes: ["'", '"'], blankStrings: true })
  const lines = buildLineIndex(text)
  const list = makeSymbolList()
  const labels = []
  for (const match of masked.matchAll(/^[ \t]*([A-Za-z_][\w.$]*):/gm)) {
    labels.push({ name: match[1], start: match.index, line: lines.lineAt(match.index) })
  }
  for (let index = 0; index < labels.length; index += 1) {
    const label = labels[index]
    const next = labels[index + 1]
    const bodyStart = masked.indexOf('\n', label.start)
    const bodyEnd = next !== undefined ? next.start : masked.length
    list.add({
      name: label.name,
      category: 'label',
      line: label.line,
      bodyStart: bodyStart < 0 ? masked.length : bodyStart + 1,
      bodyEnd: Math.max(bodyStart < 0 ? masked.length : bodyStart + 1, bodyEnd),
      summary: lines.lineText(text, label.line).trim(),
      callStyle: 'asm',
    })
  }
  return { symbols: list.symbols, imports: [], masked }
}

function parseMarkdown(text) {
  const masked = markdownFenceMask(text)
  const lines = buildLineIndex(text)
  const list = makeSymbolList()
  const rows = []
  let offset = 0
  for (const part of masked.split('\n')) {
    rows.push({ text: part, start: offset })
    offset += part.length + 1
  }
  const headingPattern = /^(#{1,6})[ \t]+(.+?)[ \t]*#*[ \t]*$/
  const headings = []
  for (let index = 0; index < rows.length; index += 1) {
    const match = headingPattern.exec(rows[index].text)
    if (match === null) continue
    const title = plainInline(match[2])
    if (title.length === 0) continue
    headings.push({ rowIndex: index, level: match[1].length, title, line: index + 1 })
  }
  for (let index = 0; index < headings.length; index += 1) {
    const heading = headings[index]
    const row = rows[heading.rowIndex]
    const bodyStart = row.start + row.text.length + 1
    let bodyEnd = masked.length
    for (let next = index + 1; next < headings.length; next += 1) {
      if (headings[next].level <= heading.level) {
        bodyEnd = rows[headings[next].rowIndex].start
        break
      }
    }
    const body = masked.slice(Math.min(bodyStart, bodyEnd), bodyEnd)
    list.add({
      name: heading.title,
      category: 'section',
      line: heading.line,
      bodyStart: bodyStart,
      bodyEnd,
      level: heading.level,
      summary: truncateText(plainInline(body), 180),
    })
  }

  const imports = []
  for (const match of masked.matchAll(/!?\[[^\]]*\]\(([^)]+)\)/g)) {
    const target = match[1].trim().replace(/^<|>$/g, '').split(/\s+/)[0]
    if (target.length > 0) imports.push({ type: 'links', spec: target })
  }
  for (const match of masked.matchAll(/\[\[([^\]]+)\]\]/g)) {
    const target = match[1].split('|')[0].trim()
    if (target.length > 0) imports.push({ type: 'links', spec: target })
  }

  let fileSummary = ''
  const front = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text)
  if (front !== null) {
    const match = /^(?:description|summary|title):[ \t]*(.+)$/m.exec(front[1])
    if (match !== null) fileSummary = plainInline(match[1].replace(/^['"]|['"]$/g, ''))
  }
  if (fileSummary.length === 0 && headings.length > 0) fileSummary = headings[0].title
  if (fileSummary.length === 0) {
    const paragraph = text.split(/\r?\n/).map((line) => line.trim()).find((line) => line.length > 0 && !line.startsWith('#') && !line.startsWith('---'))
    if (paragraph !== undefined) fileSummary = truncateText(plainInline(paragraph), 200)
  }
  return { symbols: list.symbols, imports, masked, fileSummary: truncateText(fileSummary, 200) }
}

function parseGenericDoc(text) {
  const rows = text.split(/\r?\n/).map((line) => line.trim()).filter((line) => line.length > 0)
  return {
    symbols: [],
    imports: [],
    masked: text,
    fileSummary: rows.length > 0 ? truncateText(plainInline(rows[0]), 200) : '',
  }
}

function analyzeFile(file) {
  if (!file.indexed || typeof file.text !== 'string') {
    return {
      symbols: [],
      imports: [],
      masked: '',
      fileSummary: file.reason === 'too-large'
        ? 'Large file; content was not parsed.'
        : file.reason === 'binary'
          ? (file.category === 'image' ? 'Image file.' : file.category === 'document' ? 'Document file; text was not extracted.' : 'Binary file; content was not parsed.')
          : 'File content was not read.',
    }
  }
  const text = file.text
  const language = file.language
  let result
  if (language === 'markdown') result = parseMarkdown(text)
  else if (['c', 'cpp', 'java', 'csharp', 'objc', 'php', 'kotlin', 'scala'].includes(language)) {
    result = parseCLike(text)
  } else if (['javascript', 'typescript', 'vue', 'svelte'].includes(language)) result = parseJavaScript(text)
  else if (language === 'python') result = parsePython(text)
  else if (language === 'go') result = parseGo(text)
  else if (language === 'rust') result = parseRust(text)
  else if (language === 'ruby') result = parseRuby(text)
  else if (language === 'shell') result = parseShell(text)
  else if (language === 'assembly') result = parseAssembly(text)
  else if (file.category === 'document' || ['text', 'rst', 'asciidoc'].includes(language)) result = parseGenericDoc(text)
  else result = { symbols: [], imports: [], masked: text, fileSummary: '' }

  if (language === 'markdown' && result.imports.length === 0) {
    // Markdown without links still contributes via basename and symbol mentions.
  }
  return result
}

// ---------------------------------------------------------------------------
// Import / link resolution
// ---------------------------------------------------------------------------

function extsForLanguage(language) {
  if (language === 'javascript') return ['', '.js', '.jsx', '.mjs', '.cjs', '/index.js', '/index.jsx']
  if (language === 'typescript') return ['', '.ts', '.tsx', '.js', '.jsx', '/index.ts', '/index.tsx']
  if (language === 'python') return ['', '.py', '/__init__.py']
  if (language === 'ruby') return ['', '.rb']
  if (language === 'vue' || language === 'svelte') return ['', '.' + language, '.js', '.ts']
  return ['']
}

function exactRel(rel, fileByRel) {
  let normalized = posix.normalize(rel.replace(/\\/g, '/'))
  while (normalized.startsWith('./')) normalized = normalized.slice(2)
  if (normalized === '.' || normalized === '' || normalized.startsWith('../')) return null
  return fileByRel.has(normalized) ? normalized : null
}

function findBySuffix(spec, fileRels) {
  const normalized = spec.replace(/\\/g, '/').replace(/^\.\//, '')
  if (normalized.length === 0) return null
  let fallback = null
  for (const rel of fileRels) {
    if (rel === normalized || rel.endsWith('/' + normalized)) return rel
    if (fallback === null && rel.endsWith('/' + normalized.split('/').pop())) fallback = rel
  }
  return fallback
}

function resolveImport(file, item, fileByRel, fileRels, basenameMap) {
  const { type, spec } = item
  if (typeof spec !== 'string' || spec.length === 0) return null
  if (type === 'includes') {
    const relative = exactRel(posix.join(posix.dirname(file.rel), spec), fileByRel)
    if (relative !== null) return relative
    const root = exactRel(spec, fileByRel)
    if (root !== null) return root
    return findBySuffix(spec, fileRels)
  }
  if (type === 'links') {
    if (/^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(spec)) return null
    let target = spec
    try {
      target = decodeURIComponent(target)
    } catch {
      /* use raw target */
    }
    target = target.split('#')[0].split('?')[0]
    if (target.length === 0) return null
    const relative = exactRel(posix.join(posix.dirname(file.rel), target), fileByRel)
    if (relative !== null) return relative
    const root = exactRel(target.replace(/^\//, ''), fileByRel)
    if (root !== null) return root
    const withMd = exactRel(posix.join(posix.dirname(file.rel), target + '.md'), fileByRel)
    if (withMd !== null) return withMd
    const base = target.split('/').pop() ?? target
    const candidates = basenameMap.get(base) ?? []
    if (candidates.length === 1) return candidates[0]
    const named = basenameMap.get(base + '.md') ?? []
    if (named.length === 1) return named[0]
    return findBySuffix(target, fileRels)
  }
  if (type === 'requires') {
    const relative = exactRel(posix.join(posix.dirname(file.rel), spec + (spec.endsWith('.rb') ? '' : '.rb')), fileByRel)
    if (relative !== null) return relative
    return findBySuffix(spec.endsWith('.rb') ? spec : spec + '.rb', fileRels)
  }
  if (type === 'imports') {
    if (spec.startsWith('.')) {
      if (file.language === 'python') {
        let dots = 0
        while (spec[dots] === '.') dots += 1
        const rest = spec.slice(dots)
        let directory = posix.dirname(file.rel)
        if (directory === '.') directory = ''
        for (let index = 1; index < dots; index += 1) {
          directory = directory.includes('/') ? directory.slice(0, directory.lastIndexOf('/')) : ''
        }
        const base = rest.length > 0
          ? (directory.length > 0 ? directory + '/' + rest.replace(/\./g, '/') : rest.replace(/\./g, '/'))
          : directory
        for (const candidate of [base + '.py', base + '/__init__.py', base]) {
          const found = exactRel(candidate, fileByRel)
          if (found !== null) return found
        }
        return null
      }
      const base = posix.join(posix.dirname(file.rel), spec)
      for (const suffix of extsForLanguage(file.language)) {
        const found = exactRel(base + suffix, fileByRel)
        if (found !== null) return found
      }
      if (file.language === 'typescript' && /\.(?:js|jsx|mjs|cjs)$/.test(spec)) {
        const stem = spec.replace(/\.(?:js|jsx|mjs|cjs)$/, '')
        for (const suffix of ['.ts', '.tsx']) {
          const found = exactRel(posix.join(posix.dirname(file.rel), stem + suffix), fileByRel)
          if (found !== null) return found
        }
      }
      return null
    }
    if (file.language === 'python') {
      const dotted = spec.replace(/\./g, '/')
      for (const prefix of ['', 'src/', 'lib/']) {
        for (const suffix of ['.py', '/__init__.py']) {
          const found = exactRel(prefix + dotted + suffix, fileByRel)
          if (found !== null) return found
        }
      }
      const last = dotted.split('/').pop()
      const candidates = [...(basenameMap.get(last + '.py') ?? []), ...(basenameMap.get(last) ?? [])]
      return candidates.length === 1 ? candidates[0] : null
    }
    if (file.language === 'rust') {
      const cleaned = spec.replace(/^crate::/, '').replace(/^self::/, '').replace(/^super::/, '').split('::').join('/').replace(/\{[^}]*\}$/, '')
      if (cleaned.length === 0) return null
      const directory = posix.dirname(file.rel)
      for (const base of [directory + '/' + cleaned, 'src/' + cleaned, cleaned]) {
        for (const suffix of ['.rs', '/mod.rs']) {
          const found = exactRel(base + suffix, fileByRel)
          if (found !== null) return found
        }
      }
      return null
    }
    if (file.language === 'go') {
      const parts = spec.split('/')
      const last = parts[parts.length - 1]
      const candidates = fileRels.filter((rel) => rel.endsWith('/' + spec + '.go') || rel === spec + '.go' || rel.startsWith(spec + '/') || rel.includes('/' + last + '/'))
      return candidates.length === 1 ? candidates[0] : null
    }
    // Bare JS/TS package names are external; try no filesystem lookup.
    return null
  }
  return null
}

// ---------------------------------------------------------------------------
// Clustering
// ---------------------------------------------------------------------------

function directoryClusterKey(rel) {
  const directory = posix.dirname(rel)
  return directory === '.' ? '' : directory
}

function directoryClusterGroups(fileRels, threshold) {
  const assignment = new Map()
  function assign(items, prefix, depth) {
    const groups = new Map()
    for (const rel of items) {
      const parts = rel.split('/')
      const key = parts.length > depth + 1 ? parts[depth] : '__root__'
      if (!groups.has(key)) groups.set(key, [])
      groups.get(key).push(rel)
    }
    for (const [segment, members] of [...groups.entries()].sort(([a], [b]) => a.localeCompare(b))) {
      const nextPrefix = segment === '__root__' ? prefix : (prefix.length > 0 ? prefix + '/' + segment : segment)
      if (segment === '__root__' || members.length <= threshold || nextPrefix.split('/').length >= 6) {
        const name = nextPrefix.length > 0 ? nextPrefix : 'root'
        for (const rel of members) assignment.set(rel, name)
      } else {
        assign(members, nextPrefix, depth + 1)
      }
    }
  }
  assign([...fileRels].sort(), '', 0)
  return assignment
}

function labelPropagation(fileRels, adjacency) {
  const labels = new Map(fileRels.map((rel) => [rel, rel]))
  const order = [...fileRels].sort()
  for (let iteration = 0; iteration < 40; iteration += 1) {
    let changed = 0
    for (const rel of order) {
      const scores = new Map()
      for (const [neighbor, weight] of adjacency.get(rel) ?? []) {
        const label = labels.get(neighbor)
        scores.set(label, (scores.get(label) ?? 0) + weight)
      }
      if (scores.size === 0) continue
      const current = labels.get(rel)
      scores.set(current, (scores.get(current) ?? 0) + 0.001)
      let best = current
      let bestScore = -Infinity
      for (const [label, score] of scores) {
        if (score > bestScore + 1e-12 || (Math.abs(score - bestScore) <= 1e-12 && label < best)) {
          best = label
          bestScore = score
        }
      }
      if (best !== current) {
        labels.set(rel, best)
        changed += 1
      }
    }
    if (changed === 0) break
  }
  return labels
}

function clusterNameFromPaths(paths, fallbackIndex) {
  if (paths.length === 0) return 'Area ' + String(fallbackIndex + 1)
  const directories = paths.map((rel) => dirname(rel)).map((directory) => (directory === '.' ? '' : directory))
  const count = (values) => {
    const counts = new Map()
    for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1)
    return [...counts.entries()].sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]))
  }
  const fullDirs = count(directories.filter((directory) => directory.length > 0))
  if (fullDirs.length > 0 && fullDirs[0][1] >= paths.length * 0.6) return fullDirs[0][0]
  const topLevels = count(paths.map((rel) => rel.includes('/') ? rel.split('/')[0] : '(root files)'))
  if (topLevels.length > 0 && topLevels[0][1] >= paths.length * 0.55) return topLevels[0][0]
  if (fullDirs.length > 0 && fullDirs[0][1] >= paths.length * 0.4) return fullDirs[0][0]
  return 'Area ' + String(fallbackIndex + 1)
}

function computeClusters(fileRels, fileEdges, config) {
  if (fileRels.length === 0) return { groups: [], assignment: new Map(), method: 'empty' }
  const directoryGroups = directoryClusterGroups(fileRels, config.clusterThreshold)
  let groups = null
  let method = 'directory'

  if (config.clusterMode !== 'directory' && fileRels.length >= 5) {
    const adjacency = new Map(fileRels.map((rel) => [rel, new Map()]))
    const add = (a, b, weight) => {
      if (a === b || !adjacency.has(a) || !adjacency.has(b)) return
      const mapA = adjacency.get(a)
      mapA.set(b, (mapA.get(b) ?? 0) + weight)
      const mapB = adjacency.get(b)
      mapB.set(a, (mapB.get(a) ?? 0) + weight)
    }
    for (const edge of fileEdges) {
      if (edge.source === edge.target) continue
      add(edge.source, edge.target, Math.max(0.2, Math.min(4, edge.weight)))
    }
    const byDirectory = new Map()
    for (const rel of fileRels) {
      const key = directoryClusterKey(rel)
      if (!byDirectory.has(key)) byDirectory.set(key, [])
      byDirectory.get(key).push(rel)
    }
    for (const members of byDirectory.values()) {
      for (let left = 0; left < members.length; left += 1) {
        for (let right = left + 1; right < members.length; right += 1) add(members[left], members[right], 0.35)
      }
    }
    const labels = labelPropagation(fileRels, adjacency)
    const communityMap = new Map()
    for (const rel of fileRels) {
      const label = labels.get(rel)
      if (!communityMap.has(label)) communityMap.set(label, [])
      communityMap.get(label).push(rel)
    }
    const communityGroups = [...communityMap.values()]
    const largest = Math.max(...communityGroups.map((group) => group.length))
    const maxCommunities = Math.min(28, Math.max(2, Math.ceil(fileRels.length / 3)))
    const valid = communityGroups.length >= 2
      && communityGroups.length <= maxCommunities
      && largest <= Math.max(4, Math.floor(fileRels.length * 0.55))
      && (fileRels.length < 8 || communityGroups.filter((group) => group.length > 1).length >= 2)
    const named = communityGroups.map((members, index) => ({ name: clusterNameFromPaths(members, index), members }))
    const names = named.map((group) => group.name)
    const uniqueNames = new Set(names).size === names.length
    const genericNames = names.filter((name) => /^Area \d+$/.test(name)).length
    const distinctNames = uniqueNames && genericNames <= Math.floor(names.length / 3)
    if ((valid && distinctNames) || config.clusterMode === 'community') {
      groups = named
      method = 'community'
    }
  }

  if (groups === null) {
    const byName = new Map()
    for (const rel of fileRels) {
      const key = directoryGroups.get(rel) ?? 'root'
      if (!byName.has(key)) byName.set(key, [])
      byName.get(key).push(rel)
    }
    groups = [...byName.entries()].map(([name, members]) => ({ name, members }))
  }

  const sorted = groups
    .map((group) => ({ ...group, members: [...group.members].sort() }))
    .sort((left, right) => right.members.length - left.members.length || left.name.localeCompare(right.name, 'en'))

  if (sorted.length > 36) {
    while (sorted.length > 32) {
      const smallest = sorted.pop()
      if (smallest === undefined) break
      const last = sorted[sorted.length - 1]
      if (last === undefined) break
      last.members = [...new Set([...last.members, ...smallest.members])].sort()
    }
  }

  const usedNames = new Map()
  const clusters = []
  const assignment = new Map()
  for (let index = 0; index < sorted.length; index += 1) {
    const group = sorted[index]
    let name = group.name && group.name.length > 0 ? group.name : 'Area ' + String(index + 1)
    if (usedNames.has(name)) {
      const next = usedNames.get(name) + 1
      usedNames.set(name, next)
      name = name + ' (' + String(next) + ')'
    } else {
      usedNames.set(name, 1)
    }
    const id = 'c' + String(index + 1)
    for (const rel of group.members) assignment.set(rel, id)
    clusters.push({ id, name, color: CLUSTER_COLORS[index % CLUSTER_COLORS.length], fileCount: group.members.length, members: group.members })
  }
  return { clusters, assignment, method }
}

// ---------------------------------------------------------------------------
// Layout
// ---------------------------------------------------------------------------

function hashString(text) {
  let hash = 2166136261
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return hash >>> 0
}

function computeLayout(nodes, edges, clusters) {
  if (nodes.length === 0) return
  const nodeById = new Map(nodes.map((node) => [node.id, node]))
  const clusterIndex = new Map(clusters.map((cluster, index) => [cluster.id, index]))
  const members = new Map(clusters.map((cluster) => [cluster.id, []]))
  for (const node of nodes) {
    if (!members.has(node.cluster)) members.set(node.cluster, [])
    members.get(node.cluster).push(node)
  }
  const maxClusterNodes = Math.max(1, ...[...members.values()].map((list) => list.length))
  const spacing = Math.max(120, 15 * Math.sqrt(maxClusterNodes) + 90)
  const columns = Math.max(1, Math.ceil(Math.sqrt(clusters.length * 1.25)))
  const rows = Math.max(1, Math.ceil(clusters.length / columns))
  const centerOfCluster = new Map()
  for (let index = 0; index < clusters.length; index += 1) {
    const column = index % columns
    const row = Math.floor(index / columns)
    centerOfCluster.set(clusters[index].id, [
      (column - (columns - 1) / 2) * spacing * 1.5,
      (row - (rows - 1) / 2) * spacing * 1.2,
    ])
  }

  const parentOf = new Map()
  for (const edge of edges) {
    if (edge.type !== 'contains') continue
    parentOf.set(edge.target, edge.source)
  }

  const positions = new Map()
  for (const cluster of clusters) {
    const list = members.get(cluster.id) ?? []
    const center = centerOfCluster.get(cluster.id) ?? [0, 0]
    const files = list.filter((node) => node.type === 'file')
    const symbols = list.filter((node) => node.type !== 'file')
    const fileGroups = new Map()
    files.forEach((node, index) => {
      const angle = index * 2.399963229728653 + (hashString(node.id) % 1000) / 1000
      const radius = files.length === 1 ? 0 : 24 * Math.sqrt(index + 1)
      positions.set(node.id, [center[0] + Math.cos(angle) * radius, center[1] + Math.sin(angle) * radius])
      fileGroups.set(node.id, { count: 0 })
    })
    for (const node of symbols) {
      const parent = nodeById.get(parentOf.get(node.id))
      const anchor = parent !== undefined && positions.has(parent.id) ? positions.get(parent.id) : center
      const group = fileGroups.get(parent?.id)
      const slot = group !== undefined ? group.count : Math.floor((hashString(node.id) % 1000) / 1000 * 6)
      if (group !== undefined) group.count += 1
      const angle = slot * 2.399963229728653 + (hashString(node.id) % 360) / 57.2958
      const radius = 16 + 9 * Math.sqrt(slot + 1)
      positions.set(node.id, [anchor[0] + Math.cos(angle) * radius, anchor[1] + Math.sin(angle) * radius])
    }
  }

  const indexById = new Map(nodes.map((node, index) => [node.id, index]))
  const xs = new Float64Array(nodes.length)
  const ys = new Float64Array(nodes.length)
  const vx = new Float64Array(nodes.length)
  const vy = new Float64Array(nodes.length)
  nodes.forEach((node, index) => {
    const position = positions.get(node.id) ?? [0, 0]
    xs[index] = position[0]
    ys[index] = position[1]
  })
  const isFile = nodes.map((node) => node.type === 'file')
  const clusterCenter = nodes.map((node) => centerOfCluster.get(node.cluster) ?? [0, 0])
  const parentIndex = nodes.map((node) => {
    const parent = parentOf.get(node.id)
    return parent !== undefined && indexById.has(parent) ? indexById.get(parent) : -1
  })
  const edgePairs = []
  for (const edge of edges) {
    if (edge.type === 'contains') continue
    const source = indexById.get(edge.source)
    const target = indexById.get(edge.target)
    if (source === undefined || target === undefined || source === target) continue
    edgePairs.push([source, target, Math.min(3, Math.max(0.5, Math.sqrt(edge.weight ?? 1)))])
  }

  const cellSize = 28
  const collisionRadius = (index) => (isFile[index] ? 17 : 8)
  const minDistance = (a, b) => collisionRadius(a) + collisionRadius(b) + 5

  for (let iteration = 0; iteration < 85; iteration += 1) {
    const fx = new Float64Array(nodes.length)
    const fy = new Float64Array(nodes.length)
    for (const [source, target, weight] of edgePairs) {
      const dx = xs[target] - xs[source]
      const dy = ys[target] - ys[source]
      const distance = Math.sqrt(dx * dx + dy * dy) || 0.01
      const ideal = (isFile[source] && isFile[target] ? 90 : isFile[source] || isFile[target] ? 54 : 38) * weight
      const pull = (distance - ideal) * 0.012
      const ux = dx / distance
      const uy = dy / distance
      fx[source] += ux * pull
      fy[source] += uy * pull
      fx[target] -= ux * pull
      fy[target] -= uy * pull
    }
    for (let index = 0; index < nodes.length; index += 1) {
      if (isFile[index]) {
        const center = clusterCenter[index]
        fx[index] += (center[0] - xs[index]) * 0.008
        fy[index] += (center[1] - ys[index]) * 0.008
      } else if (parentIndex[index] >= 0) {
        const parent = parentIndex[index]
        fx[index] += (xs[parent] - xs[index]) * 0.055
        fy[index] += (ys[parent] - ys[index]) * 0.055
      }
      vx[index] = (vx[index] + fx[index]) * 0.82
      vy[index] = (vy[index] + fy[index]) * 0.82
      const speed = Math.sqrt(vx[index] * vx[index] + vy[index] * vy[index])
      if (speed > 7) {
        vx[index] = (vx[index] / speed) * 7
        vy[index] = (vy[index] / speed) * 7
      }
      xs[index] += vx[index]
      ys[index] += vy[index]
    }

    const grid = new Map()
    for (let index = 0; index < nodes.length; index += 1) {
      const cell = Math.floor(xs[index] / cellSize) + ':' + Math.floor(ys[index] / cellSize)
      if (!grid.has(cell)) grid.set(cell, [])
      grid.get(cell).push(index)
    }
    for (let index = 0; index < nodes.length; index += 1) {
      const gx = Math.floor(xs[index] / cellSize)
      const gy = Math.floor(ys[index] / cellSize)
      for (let ox = -1; ox <= 1; ox += 1) {
        for (let oy = -1; oy <= 1; oy += 1) {
          const bucket = grid.get((gx + ox) + ':' + (gy + oy))
          if (bucket === undefined) continue
          for (const other of bucket) {
            if (other <= index) continue
            const dx = xs[other] - xs[index]
            const dy = ys[other] - ys[index]
            const distance = Math.sqrt(dx * dx + dy * dy) || 0.01
            const wanted = minDistance(index, other)
            if (distance >= wanted) continue
            const push = (wanted - distance) * 0.5
            const ux = dx / distance
            const uy = dy / distance
            xs[index] -= ux * push
            ys[index] -= uy * push
            xs[other] += ux * push
            ys[other] += uy * push
          }
        }
      }
    }
  }

  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (let index = 0; index < nodes.length; index += 1) {
    if (xs[index] < minX) minX = xs[index]
    if (ys[index] < minY) minY = ys[index]
    if (xs[index] > maxX) maxX = xs[index]
    if (ys[index] > maxY) maxY = ys[index]
  }
  if (!Number.isFinite(minX)) return
  const offsetX = 40 - minX
  const offsetY = 40 - minY
  for (let index = 0; index < nodes.length; index += 1) {
    nodes[index].x = Math.round((xs[index] + offsetX) * 10) / 10
    nodes[index].y = Math.round((ys[index] + offsetY) * 10) / 10
  }
}

// ---------------------------------------------------------------------------
// Graph construction
// ---------------------------------------------------------------------------

function fileSummaryFor(file, parsed, symbolCount, lineCount) {
  if (parsed.fileSummary && parsed.fileSummary.length > 0) return parsed.fileSummary
  if (file.category === 'image') return 'Image file.'
  if (file.category === 'document') return file.indexed ? 'Document.' : 'Document; text was not extracted.'
  if (!file.indexed) {
    if (file.reason === 'too-large') return 'Large file; content was not parsed.'
    if (file.reason === 'binary') return 'Binary file; content was not parsed.'
    return 'File content was not read.'
  }
  if (file.category === 'code') {
    const languageNames = {
      c: 'C', cpp: 'C++', csharp: 'C#', java: 'Java', kotlin: 'Kotlin', scala: 'Scala',
      javascript: 'JavaScript', typescript: 'TypeScript', python: 'Python', go: 'Go', rust: 'Rust',
      ruby: 'Ruby', php: 'PHP', swift: 'Swift', lua: 'Lua', shell: 'Shell', powershell: 'PowerShell',
      batch: 'Batch', assembly: 'Assembly', linker: 'Linker script', sql: 'SQL', vue: 'Vue',
      svelte: 'Svelte', dart: 'Dart', r: 'R', perl: 'Perl', zig: 'Zig', nim: 'Nim', objc: 'Objective-C',
      html: 'HTML', css: 'CSS', scss: 'SCSS', less: 'Less', handlebars: 'Handlebars', ejs: 'EJS',
    }
    const language = languageNames[file.language] ?? file.language
    return language + ' source · ' + String(lineCount) + ' ' + (lineCount === 1 ? 'line' : 'lines') + ' · ' + String(symbolCount) + ' ' + (symbolCount === 1 ? 'symbol' : 'symbols')
  }
  if (file.category === 'config') {
    return (file.language || 'text') + ' configuration · ' + String(lineCount) + ' ' + (lineCount === 1 ? 'line' : 'lines')
  }
  if (file.category === 'data') return (file.language || 'text') + ' data · ' + String(lineCount) + ' ' + (lineCount === 1 ? 'line' : 'lines')
  if (file.category === 'doc') return 'Document · ' + String(lineCount) + ' ' + (lineCount === 1 ? 'line' : 'lines')
  return (file.language || 'file') + ' · ' + String(lineCount) + ' ' + (lineCount === 1 ? 'line' : 'lines')
}

function idToken(text) {
  const token = String(text).replace(/[\s#|^[\](){}<>:"\\/]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '')
  return token.length > 0 ? token.slice(0, 100) : 'item'
}

export function buildProjectGraph(inputRoot, rawConfig = {}, options = {}) {
  const startedAt = Date.now()
  const config = normalizeConfig(rawConfig)
  const root = resolve(inputRoot)
  const exists = existsSync(root)
  if (!exists || !statSync(root).isDirectory()) {
    const error = new Error('Project directory not found: ' + root)
    error.code = 'no-project'
    throw error
  }
  const realRoot = realpathSync(root)
  const projectName = basename(realRoot) || 'project'

  const { files, skipped } = collectProjectFiles(realRoot, config, options)
  const fileByRel = new Map(files.map((file) => [file.rel, file]))
  const fileRels = files.map((file) => file.rel).sort((left, right) => left.localeCompare(right, 'en'))
  const basenameMap = new Map()
  for (const file of files) {
    if (!basenameMap.has(file.name)) basenameMap.set(file.name, [])
    basenameMap.get(file.name).push(file.rel)
  }

  const parsedByRel = new Map()
  let totalCandidates = 0
  for (const file of files) {
    const parsed = analyzeFile(file)
    parsedByRel.set(file.rel, parsed)
    totalCandidates += parsed.symbols.length
  }

  // Limit symbols per file while keeping declaration order.
  for (const file of files) {
    const parsed = parsedByRel.get(file.rel)
    if (parsed.symbols.length <= config.maxSymbolsPerFile) continue
    const ranked = [...parsed.symbols]
      .map((symbol, index) => ({ symbol, index, priority: symbol.category === 'function' || symbol.category === 'method' || symbol.category === 'class' ? 0 : 1 }))
      .sort((left, right) => left.priority - right.priority || left.index - right.index)
      .slice(0, config.maxSymbolsPerFile)
      .sort((left, right) => left.index - right.index)
      .map((entry) => entry.symbol)
    parsed.symbols = ranked
  }

  // Round-robin across files when the global symbol cap is exceeded.
  const totalAfterFileLimit = files.reduce((sum, file) => sum + parsedByRel.get(file.rel).symbols.length, 0)
  let selectedSymbolsByRel = new Map()
  if (totalAfterFileLimit <= config.maxSymbols) {
    for (const file of files) selectedSymbolsByRel.set(file.rel, parsedByRel.get(file.rel).symbols)
  } else {
    const cursors = new Map(files.map((file) => [file.rel, 0]))
    const selected = new Map(files.map((file) => [file.rel, []]))
    let added = 0
    let progress = true
    while (added < config.maxSymbols && progress) {
      progress = false
      for (const file of files) {
        if (added >= config.maxSymbols) break
        const list = parsedByRel.get(file.rel).symbols
        const cursor = cursors.get(file.rel)
        if (cursor >= list.length) continue
        selected.get(file.rel).push(list[cursor])
        cursors.set(file.rel, cursor + 1)
        added += 1
        progress = true
      }
    }
    selectedSymbolsByRel = selected
  }
  const symbolsTruncated = Math.max(0, totalCandidates - [...selectedSymbolsByRel.values()].reduce((sum, list) => sum + list.length, 0))

  const nodes = []
  const edges = []
  const nodeById = new Map()
  const fileNodeByRel = new Map()
  const symbolRecords = []
  const fileLineCount = new Map()

  for (const file of files) {
    const parsed = parsedByRel.get(file.rel)
    const lineCount = file.indexed && typeof file.text === 'string'
      ? (file.text.length === 0 ? 0 : file.text.split('\n').length - (file.text.endsWith('\n') ? 1 : 0))
      : 0
    fileLineCount.set(file.rel, lineCount)
    const fileNode = {
      id: 'file:' + file.rel,
      label: file.name,
      type: 'file',
      category: file.category,
      language: file.language,
      path: file.rel,
      lines: lineCount,
      bytes: file.bytes,
      indexed: file.indexed,
      summary: fileSummaryFor(file, parsed, selectedSymbolsByRel.get(file.rel)?.length ?? 0, lineCount),
      cluster: '',
    }
    nodeById.set(fileNode.id, fileNode)
    fileNodeByRel.set(file.rel, fileNode)
    nodes.push(fileNode)
  }

  // Evidence that files mention one another. Built before symbol nodes so the
  // regex only has to include real file names once.
  const mentionableFileNames = files.map((file) => file.name).filter((name) => name.length >= 3)
  const fileMentionRe = mentionableFileNames.length > 0
    ? new RegExp('(?<![A-Za-z0-9_.-])(' + [...new Set(mentionableFileNames)].sort((a, b) => b.length - a.length).map(escapeRegex).join('|') + ')(?![A-Za-z0-9_.-])', 'g')
    : null

  const addEdge = (source, target, type, weight = 1, provenance = 'EXTRACTED') => {
    if (source === target || !nodeById.has(source) || !nodeById.has(target)) return
    edges.push({ source, target, type, weight: Math.max(1, Math.round(weight * 100) / 100), provenance })
  }

  // Create symbol nodes. Sections and classes can share a name with another
  // symbol in the same file, so ids receive a disambiguating suffix.
  const usedIds = new Set()
  for (const file of files) {
    const parsed = parsedByRel.get(file.rel)
    const selected = selectedSymbolsByRel.get(file.rel) ?? []
    for (const symbol of selected) {
      const base = 'sym:' + file.rel + '#' + idToken(symbol.name)
      let id = base
      if (usedIds.has(id)) id = base + '--' + symbol.category
      let suffix = 2
      while (usedIds.has(id)) {
        id = base + '--' + symbol.category + '-' + String(suffix)
        suffix += 1
      }
      usedIds.add(id)
      const node = {
        id,
        label: symbol.name,
        type: 'symbol',
        category: symbol.category,
        path: file.rel,
        line: symbol.line,
        summary: symbol.summary || (symbol.category + ' at ' + file.rel + ':' + String(symbol.line)),
        cluster: '',
      }
      if (symbol.level !== undefined) node.level = symbol.level
      nodeById.set(id, node)
      nodes.push(node)
      addEdge(fileNodeByRel.get(file.rel).id, id, 'contains', 1, 'EXTRACTED')
      symbolRecords.push({
        node,
        file,
        fileNode: fileNodeByRel.get(file.rel),
        category: symbol.category,
        name: symbol.name,
        bodyStart: symbol.bodyStart,
        bodyEnd: symbol.bodyEnd,
        callStyle: symbol.callStyle === 'asm' ? 'asm' : 'paren',
        parsed,
      })
    }
  }

  const nameToSymbols = new Map()
  for (const record of symbolRecords) {
    if (!['function', 'method', 'label', 'class', 'struct', 'enum', 'interface', 'trait', 'type', 'module'].includes(record.category)) continue
    if (!nameToSymbols.has(record.name)) nameToSymbols.set(record.name, [])
    nameToSymbols.get(record.name).push(record)
  }

  let unresolvedImports = 0
  for (const file of files) {
    const parsed = parsedByRel.get(file.rel)
    const source = fileNodeByRel.get(file.rel).id
    for (const item of parsed.imports) {
      const targetRel = resolveImport(file, item, fileByRel, fileRels, basenameMap)
      if (targetRel === null) {
        if (item.type === 'includes' || item.type === 'imports') unresolvedImports += 1
        continue
      }
      addEdge(source, fileNodeByRel.get(targetRel).id, item.type === 'requires' ? 'imports' : item.type, 1, 'EXTRACTED')
    }
  }

  // Textual file mentions in docs and configuration files.
  if (fileMentionRe !== null) {
    for (const file of files) {
      if (!file.indexed || typeof file.text !== 'string') continue
      if (!['doc', 'config'].includes(file.category)) continue
      if (file.category === 'doc' && file.name.match(/^(?:readme|license|copying|notice|authors|changelog)/i)) {
        // Licences and changelogs produce noise; skip only pure boilerplate names.
        if (!/readme/i.test(file.name)) continue
      }
      const counts = new Map()
      fileMentionRe.lastIndex = 0
      for (const match of file.text.matchAll(fileMentionRe)) {
        const name = match[1]
        if (name === file.name) continue
        counts.set(name, (counts.get(name) ?? 0) + 1)
      }
      let added = 0
      for (const [name, count] of [...counts.entries()].sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]))) {
        if (added >= 30) break
        const candidates = (basenameMap.get(name) ?? []).filter((rel) => rel !== file.rel)
        for (const rel of candidates.slice(0, 4)) {
          addEdge(fileNodeByRel.get(file.rel).id, fileNodeByRel.get(rel).id, 'references', Math.min(5, count), 'EXTRACTED')
          added += 1
        }
      }
    }
  }

  // Document mentions of declared symbols (function/class/macro names).
  for (const file of files) {
    if (!file.indexed || typeof file.text !== 'string' || file.category !== 'doc') continue
    const tokens = new Map()
    for (const match of file.text.matchAll(/[A-Za-z_$][\w$]{2,}/g)) {
      const token = match[0]
      if (nameToSymbols.has(token)) tokens.set(token, (tokens.get(token) ?? 0) + 1)
    }
    let added = 0
    for (const [name, count] of [...tokens.entries()].sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]))) {
      if (added >= 60) break
      const candidates = nameToSymbols.get(name) ?? []
      for (const candidate of candidates.slice(0, 3)) {
        addEdge(fileNodeByRel.get(file.rel).id, candidate.node.id, 'references', Math.min(5, count), 'INFERRED')
        added += 1
      }
    }
  }

  // Heuristic call edges: identifiers followed by "(" inside a symbol body.
  const callsBySymbol = new Map()
  for (const record of symbolRecords) {
    if (!['function', 'method', 'label'].includes(record.category)) continue
    if (!Number.isFinite(record.bodyStart) || record.bodyStart < 0 || record.bodyEnd <= record.bodyStart) continue
    const body = record.parsed.masked.slice(record.bodyStart, record.bodyEnd)
    if (body.length === 0) continue
    const counts = new Map()
    if (record.callStyle === 'asm') {
      for (const match of body.matchAll(/\b(?:call|callq|bl|jsr|b|jmp)\s+([A-Za-z_][\w.$]*)/g)) {
        const name = match[1]
        if (name === record.name || !nameToSymbols.has(name)) continue
        counts.set(name, (counts.get(name) ?? 0) + 1)
      }
    } else {
      for (const match of body.matchAll(/([A-Za-z_$][\w$]*)\s*\(/g)) {
        const name = match[1]
        if (name === record.name || CONTROL_NAMES.has(name) || !nameToSymbols.has(name)) continue
        counts.set(name, (counts.get(name) ?? 0) + 1)
      }
    }
    if (counts.size === 0) continue
    const outgoing = []
    for (const [name, count] of [...counts.entries()].sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]))) {
      const sameFile = []
      const otherFile = []
      for (const candidate of nameToSymbols.get(name) ?? []) {
        if (candidate.node.id === record.node.id) continue
        if (candidate.file.rel === record.file.rel) sameFile.push(candidate)
        else otherFile.push(candidate)
      }
      let targets = sameFile.length > 0 ? sameFile.slice(0, 2) : otherFile
      if (sameFile.length === 0 && otherFile.length > 2) targets = []
      for (const target of targets) outgoing.push({ target, count })
      if (outgoing.length >= 24) break
    }
    if (outgoing.length > 0) callsBySymbol.set(record.node.id, outgoing)
  }
  for (const [source, outgoing] of callsBySymbol) {
    for (const { target, count } of outgoing.slice(0, 24)) {
      addEdge(source, target.node.id, 'calls', Math.min(9, count), 'INFERRED')
    }
  }

  // Merge parallel edges of the same type, summing weights.
  const mergedEdges = new Map()
  for (const edge of edges) {
    const key = edge.source + '\u0000' + edge.target + '\u0000' + edge.type
    const existing = mergedEdges.get(key)
    if (existing === undefined) mergedEdges.set(key, edge)
    else {
      existing.weight = Math.min(99, existing.weight + edge.weight)
      if (edge.provenance === 'EXTRACTED') existing.provenance = 'EXTRACTED'
    }
  }
  let edgeList = [...mergedEdges.values()]
  if (edgeList.length > config.maxEdges) {
    const priority = { contains: 0, includes: 1, imports: 1, links: 2, references: 3, calls: 4 }
    edgeList = [...edgeList]
      .sort((left, right) => (priority[left.type] ?? 9) - (priority[right.type] ?? 9) || right.weight - left.weight)
      .slice(0, config.maxEdges)
      .sort((left, right) => left.source.localeCompare(right.source) || left.target.localeCompare(right.target))
  }

  // File-level edges feed clustering.
  const nodeToFile = new Map()
  for (const file of files) nodeToFile.set(fileNodeByRel.get(file.rel).id, file.rel)
  for (const record of symbolRecords) nodeToFile.set(record.node.id, record.file.rel)
  const fileEdges = []
  for (const edge of edgeList) {
    if (edge.type === 'contains') continue
    const sourceRel = nodeToFile.get(edge.source)
    const targetRel = nodeToFile.get(edge.target)
    if (sourceRel === undefined || targetRel === undefined || sourceRel === targetRel) continue
    fileEdges.push({ source: sourceRel, target: targetRel, weight: edge.weight })
  }

  const clusterResult = computeClusters(fileRels, fileEdges, config)
  for (const node of nodes) {
    const rel = node.type === 'file' ? node.path : node.path
    node.cluster = clusterResult.assignment.get(rel) ?? node.cluster ?? ''
  }

  // Degrees, connection counts, and cluster records.
  const statsByCluster = new Map()
  for (const cluster of clusterResult.clusters) {
    statsByCluster.set(cluster.id, { id: cluster.id, name: cluster.name, color: cluster.color, fileCount: 0, symbolCount: 0, size: 0, externalConnections: 0 })
  }
  for (const node of nodes) {
    const bucket = statsByCluster.get(node.cluster)
    if (bucket === undefined) continue
    if (node.type === 'file') bucket.fileCount += 1
    else bucket.symbolCount += 1
    node.degree = 0
    node.in = 0
    node.out = 0
    node.connections = 0
  }
  for (const edge of edgeList) {
    const source = nodeById.get(edge.source)
    const target = nodeById.get(edge.target)
    if (source === undefined || target === undefined) continue
    source.out += 1
    target.in += 1
    source.degree += 1
    target.degree += 1
    if (edge.type !== 'contains') {
      source.connections += 1
      target.connections += 1
      if (source.cluster !== target.cluster) {
        const sourceBucket = statsByCluster.get(source.cluster)
        const targetBucket = statsByCluster.get(target.cluster)
        if (sourceBucket !== undefined) sourceBucket.externalConnections += 1
        if (targetBucket !== undefined) targetBucket.externalConnections += 1
      }
    }
  }
  for (const bucket of statsByCluster.values()) {
    bucket.size = bucket.fileCount + bucket.symbolCount
    bucket.fileCount = nodes.filter((node) => node.cluster === bucket.id && node.type === 'file').length
    bucket.symbolCount = bucket.size - bucket.fileCount
  }
  const clusters = [...statsByCluster.values()]
  clusters.sort((left, right) => left.fileCount + left.symbolCount < right.fileCount + right.symbolCount ? 1 : left.fileCount + left.symbolCount > right.fileCount + right.symbolCount ? -1 : left.name.localeCompare(right.name, 'en'))

  // God nodes and surprising cross-cluster links.
  const godNodes = [...nodes]
    .filter((node) => node.connections > 0)
    .sort((left, right) => right.connections - left.connections || right.degree - left.degree || left.label.localeCompare(right.label))
    .slice(0, 12)
    .map((node) => ({
      id: node.id, label: node.label, type: node.type, category: node.category,
      path: node.path, line: node.line, cluster: node.cluster,
      connections: node.connections, degree: node.degree,
    }))

  const clusterNameById = new Map(clusters.map((cluster) => [cluster.id, cluster.name]))
  const surpriseCandidates = []
  for (const edge of edgeList) {
    if (edge.type === 'contains') continue
    const source = nodeById.get(edge.source)
    const target = nodeById.get(edge.target)
    if (source === undefined || target === undefined || source.cluster === target.cluster) continue
    const typeBonus = edge.type === 'calls' ? 1.15 : edge.type === 'references' ? 1.45 : edge.type === 'links' ? 1.3 : 1
    const score = edge.weight * (source.connections + target.connections + 2) * typeBonus
    surpriseCandidates.push({ edge, source, target, score })
  }
  surpriseCandidates.sort((left, right) => right.score - left.score || left.source.label.localeCompare(right.source.label))
  const surprisingConnections = surpriseCandidates.slice(0, 8).map(({ edge, source, target }) => ({
    source: source.id,
    target: target.id,
    sourceLabel: source.label,
    targetLabel: target.label,
    sourcePath: source.path,
    targetPath: target.path,
    sourceLine: source.line,
    targetLine: target.line,
    sourceCluster: clusterNameById.get(source.cluster) ?? source.cluster,
    targetCluster: clusterNameById.get(target.cluster) ?? target.cluster,
    type: edge.type,
    weight: edge.weight,
    reason: source.label + ' (' + (clusterNameById.get(source.cluster) ?? source.cluster) + ') ' + edge.type + ' ' + target.label + ' (' + (clusterNameById.get(target.cluster) ?? target.cluster) + ')',
  }))

  const topClusterNames = clusters.filter((cluster) => cluster.fileCount > 0).slice(0, 3).map((cluster) => cluster.name)
  const topFiles = nodes.filter((node) => node.type === 'file').sort((left, right) => right.connections - left.connections || left.label.localeCompare(right.label)).slice(0, 6)
  const topFunctions = nodes.filter((node) => node.type === 'symbol' && ['function', 'method', 'label'].includes(node.category)).sort((left, right) => right.connections - left.connections || left.label.localeCompare(right.label)).slice(0, 4)
  const suggestedQuestions = []
  if (topClusterNames.length > 0) {
    suggestedQuestions.push('What are the main entry points of the ' + (topClusterNames[0] ?? 'project') + ' area, and which files do they depend on?')
  }
  if (godNodes.length >= 2) {
    suggestedQuestions.push('How does ' + godNodes[0].label + ' connect to ' + godNodes[1].label + ', and which files bridge them?')
  }
  if (topFunctions.length > 0) {
    suggestedQuestions.push('What calls ' + topFunctions[0].label + ', and what does it call?')
  }
  if (surprisingConnections.length > 0) {
    suggestedQuestions.push('Why is there a ' + surprisingConnections[0].type + ' link between ' + surprisingConnections[0].sourceLabel + ' and ' + surprisingConnections[0].targetLabel + '?')
  }
  if (topClusterNames.length > 1) {
    suggestedQuestions.push('Which documents explain how ' + topClusterNames[0] + ' and ' + topClusterNames[1] + ' fit together?')
  }
  if (topFiles.length > 0) {
    suggestedQuestions.push('What should a new contributor read first after ' + topFiles[0].label + '?')
  }

  computeLayout(nodes, edgeList, clusters)

  const gitInfo = collectGitInfo(realRoot)
  if (gitInfo.available) {
    gitInfo.changes = gitInfo.changes.map((change) => {
      const node = fileNodeByRel.get(change.path)
      return { ...change, nodeId: node !== undefined ? node.id : null, cluster: node !== undefined ? node.cluster : null }
    })
    gitInfo.changedInGraph = gitInfo.changes.filter((change) => change.nodeId !== null).length
  }

  const byCategory = {}
  for (const node of nodes) {
    const key = node.type + ':' + node.category
    byCategory[key] = (byCategory[key] ?? 0) + 1
  }
  const edgeTypes = {}
  for (const edge of edgeList) edgeTypes[edge.type] = (edgeTypes[edge.type] ?? 0) + 1
  const fileCategories = {}
  for (const file of files) fileCategories[file.category] = (fileCategories[file.category] ?? 0) + 1

  const stats = {
    files: files.length,
    symbols: symbolRecords.length,
    nodes: nodes.length,
    edges: edgeList.length,
    clusters: clusters.length,
    fileCategories,
    symbolCategories: Object.fromEntries(Object.entries(byCategory).filter(([key]) => key.startsWith('symbol:')).map(([key, count]) => [key.slice(7), count])),
    edgeTypes,
    unresolvedImports,
    skipped: {
      ...skipped,
      symbolsTruncated,
      edgesTruncated: Math.max(0, mergedEdges.size - edgeList.length),
    },
    generatedAt: new Date().toISOString(),
    durationMs: Date.now() - startedAt,
    clusterMethod: clusterResult.method,
    gitChanged: gitInfo.available ? gitInfo.changes.length : 0,
  }

  return {
    generator: GENERATOR,
    version: GRAPH_VERSION,
    project: { name: projectName, root: realRoot },
    stats,
    git: gitInfo,
    clusters: clusters.map((cluster) => ({
      id: cluster.id, name: cluster.name, color: cluster.color,
      fileCount: cluster.fileCount, symbolCount: cluster.symbolCount, size: cluster.size,
      externalConnections: cluster.externalConnections,
    })),
    godNodes,
    surprisingConnections,
    suggestedQuestions,
    nodes,
    edges: edgeList,
  }
}

// ---------------------------------------------------------------------------
// Query helpers used by the agent tool
// ---------------------------------------------------------------------------

export function graphOverview(graph) {
  if (graph === null || typeof graph !== 'object') return null
  return {
    project: graph.project,
    stats: graph.stats,
    clusters: graph.clusters,
    godNodes: graph.godNodes,
    surprisingConnections: graph.surprisingConnections,
    suggestedQuestions: graph.suggestedQuestions,
  }
}

function normalizeSearch(text) {
  return String(text ?? '').toLowerCase().replace(/\s+/g, ' ').trim()
}

export function searchGraphNodes(graph, query, limit = 12) {
  const text = normalizeSearch(query)
  if (text.length === 0) return []
  const tokens = text.split(' ').filter((token) => token.length > 0)
  const scored = []
  for (const node of graph.nodes ?? []) {
    const label = normalizeSearch(node.label)
    const path = normalizeSearch(node.path)
    const summary = normalizeSearch(node.summary)
    let score = 0
    if (label === text) score += 120
    if (label.startsWith(text)) score += 70
    if (label.includes(text)) score += 45
    if (path.includes(text)) score += 25
    if (summary.includes(text)) score += 12
    let tokenHits = 0
    for (const token of tokens) {
      if (token.length < 2) continue
      if (label.includes(token)) { score += 14; tokenHits += 1 }
      else if (path.includes(token)) { score += 7; tokenHits += 1 }
      else if (summary.includes(token)) { score += 2; tokenHits += 1 }
    }
    if (score === 0 || tokenHits === 0) continue
    score += Math.min(30, (node.connections ?? 0) * 1.5)
    if (node.type === 'file') score += 4
    scored.push({ node, score })
  }
  scored.sort((left, right) => right.score - left.score || (right.node.connections ?? 0) - (left.node.connections ?? 0) || left.node.label.localeCompare(right.node.label))
  return scored.slice(0, Math.min(Math.max(1, limit), 50)).map(({ node }) => node)
}

export function findGraphNode(graph, target) {
  const wanted = normalizeSearch(target)
  if (wanted.length === 0) return { node: null, candidates: [] }
  const nodes = graph.nodes ?? []
  const exactId = nodes.find((node) => node.id === target)
  if (exactId !== undefined) return { node: exactId, candidates: [exactId] }
  const exact = nodes.filter((node) => normalizeSearch(node.label) === wanted || normalizeSearch(node.path) === wanted || normalizeSearch(node.path + ':' + String(node.line ?? '')) === wanted)
  const pool = exact.length > 0
    ? exact
    : nodes.filter((node) => normalizeSearch(node.label).startsWith(wanted) || normalizeSearch(node.path).startsWith(wanted) || normalizeSearch(node.label).includes(wanted) || normalizeSearch(node.path).includes(wanted))
  const sorted = [...pool].sort((left, right) => (right.connections ?? 0) - (left.connections ?? 0) || left.id.localeCompare(right.id))
  return { node: sorted[0] ?? null, candidates: sorted.slice(0, 8) }
}

export function explainGraphNode(graph, target) {
  const found = findGraphNode(graph, target)
  if (found.node === null) return { found: false, candidates: [] }
  const node = found.node
  const nodeById = new Map((graph.nodes ?? []).map((item) => [item.id, item]))
  const cluster = (graph.clusters ?? []).find((item) => item.id === node.cluster)
  const incoming = []
  const outgoing = []
  for (const edge of graph.edges ?? []) {
    if (edge.source === node.id) {
      const other = nodeById.get(edge.target)
      if (other !== undefined) outgoing.push({ type: edge.type, weight: edge.weight, provenance: edge.provenance, node: other })
    } else if (edge.target === node.id) {
      const other = nodeById.get(edge.source)
      if (other !== undefined) incoming.push({ type: edge.type, weight: edge.weight, provenance: edge.provenance, node: other })
    }
  }
  const sortEdges = (list) => list.sort((left, right) => right.weight - left.weight || (right.node.connections ?? 0) - (left.node.connections ?? 0) || left.node.label.localeCompare(right.node.label))
  sortEdges(incoming)
  sortEdges(outgoing)
  return {
    found: true,
    node,
    cluster: cluster ?? null,
    candidates: found.candidates.length > 1
      ? found.candidates.filter((item) => item.id !== node.id).map((item) => ({ id: item.id, label: item.label, path: item.path, line: item.line }))
      : [],
    incoming: incoming.slice(0, 30),
    outgoing: outgoing.slice(0, 30),
    incomingTotal: incoming.length,
    outgoingTotal: outgoing.length,
  }
}

export function findGraphPath(graph, from, to, options = {}) {
  const start = findGraphNode(graph, from).node
  const end = findGraphNode(graph, to).node
  if (start === null || end === null) {
    return { found: false, reason: start === null ? 'start not found' : 'end not found' }
  }
  if (start.id === end.id) {
    return { found: true, path: [{ node: start }], edges: [], length: 0 }
  }
  const maxDepth = Number.isInteger(options.maxDepth) ? Math.max(1, Math.min(10, options.maxDepth)) : 6
  const nodeById = new Map((graph.nodes ?? []).map((item) => [item.id, item]))
  const adjacency = new Map()
  for (const edge of graph.edges ?? []) {
    if (edge.source === edge.target) continue
    if (!adjacency.has(edge.source)) adjacency.set(edge.source, [])
    if (!adjacency.has(edge.target)) adjacency.set(edge.target, [])
    adjacency.get(edge.source).push({ next: edge.target, edge, direction: 'out' })
    adjacency.get(edge.target).push({ next: edge.source, edge, direction: 'in' })
  }
  for (const list of adjacency.values()) list.sort((left, right) => (right.edge.weight ?? 1) - (left.edge.weight ?? 1) || left.next.localeCompare(right.next))
  const queue = [{ id: start.id, depth: 0 }]
  const visited = new Set([start.id])
  const parent = new Map()
  let found = false
  while (queue.length > 0 && !found) {
    const current = queue.shift()
    if (current.depth >= maxDepth) continue
    for (const link of adjacency.get(current.id) ?? []) {
      if (visited.has(link.next)) continue
      visited.add(link.next)
      parent.set(link.next, { from: current.id, edge: link.edge, direction: link.direction })
      if (link.next === end.id) {
        found = true
        break
      }
      queue.push({ id: link.next, depth: current.depth + 1 })
    }
  }
  if (!found) return { found: false, reason: 'no path within ' + String(maxDepth) + ' hops' }
  const nodeIds = [end.id]
  const pathEdges = []
  let cursor = end.id
  while (cursor !== start.id) {
    const step = parent.get(cursor)
    if (step === undefined) break
    pathEdges.push(step.edge)
    nodeIds.push(step.from)
    cursor = step.from
  }
  nodeIds.reverse()
  pathEdges.reverse()
  return {
    found: true,
    path: nodeIds.map((id) => ({ node: nodeById.get(id) })),
    edges: pathEdges.map((edge) => ({ source: edge.source, target: edge.target, type: edge.type, weight: edge.weight, provenance: edge.provenance })),
    length: pathEdges.length,
  }
}

export function analyzeImpact(graph, target, options = {}) {
  const found = findGraphNode(graph, target)
  if (found.node === null) {
    return { found: false, reason: 'node not found', candidates: found.candidates.map((item) => ({ id: item.id, label: item.label, path: item.path })) }
  }
  const node = found.node
  const depthValue = Number.isInteger(options.depth) ? options.depth : 3
  const maxDepth = Math.max(1, Math.min(6, depthValue))
  const nodeById = new Map((graph.nodes ?? []).map((item) => [item.id, item]))
  const reverse = new Map()
  for (const edge of graph.edges ?? []) {
    if (edge.source === edge.target || edge.type === 'contains') continue
    if (!reverse.has(edge.target)) reverse.set(edge.target, [])
    reverse.get(edge.target).push(edge.source)
  }
  const roots = new Set([node.id])
  if (node.type === 'file') {
    for (const edge of graph.edges ?? []) {
      if (edge.type === 'contains' && edge.source === node.id) roots.add(edge.target)
    }
  }
  const distance = new Map()
  const queue = []
  for (const root of roots) {
    distance.set(root, 0)
    queue.push(root)
  }
  while (queue.length > 0) {
    const current = queue.shift()
    const currentDepth = distance.get(current) ?? 0
    if (currentDepth >= maxDepth) continue
    for (const source of reverse.get(current) ?? []) {
      if (distance.has(source)) continue
      distance.set(source, currentDepth + 1)
      queue.push(source)
    }
  }
  const affected = []
  for (const [id, steps] of distance) {
    if (steps === 0) continue
    const affectedNode = nodeById.get(id)
    if (affectedNode !== undefined) affected.push({ node: affectedNode, distance: steps })
  }
  affected.sort((left, right) => left.distance - right.distance
    || (right.node.connections ?? 0) - (left.node.connections ?? 0)
    || left.node.label.localeCompare(right.node.label))
  const clusterNames = new Map((graph.clusters ?? []).map((cluster) => [cluster.id, cluster.name]))
  const clusters = new Map()
  const files = new Set()
  for (const item of affected) {
    const key = item.node.cluster
    clusters.set(key, (clusters.get(key) ?? 0) + 1)
    if (item.node.path) files.add(item.node.path)
  }
  return {
    found: true,
    node,
    depth: maxDepth,
    roots: [...roots],
    affectedCount: affected.length,
    affected: affected.slice(0, 200),
    truncated: affected.length > 200,
    files: [...files].sort(),
    clusters: [...clusters.entries()].map(([id, count]) => ({ id, name: clusterNames.get(id) ?? id, count })).sort((left, right) => right.count - left.count),
  }
}

export function readGraphSummary(graph) {
  if (graph === null || typeof graph !== 'object') return null
  return {
    project: graph.project,
    stats: graph.stats,
    git: graph.git,
    clusters: graph.clusters,
    godNodes: graph.godNodes,
    surprisingConnections: graph.surprisingConnections,
    suggestedQuestions: graph.suggestedQuestions,
  }
}
