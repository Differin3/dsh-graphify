import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { analyzeImpact, buildProjectGraph, explainGraphNode, findGraphPath, normalizeConfig, searchGraphNodes } from '../graphify.js'
import { buildSemanticIndex, semanticSearch } from '../semantic.js'
import { writeGraphOutputs } from '../export.js'
import { listGitChanges } from '../git.js'
import { apply } from '../index.js'

const testDshHome = mkdtempSync(join(tmpdir(), 'graphify-dsh-home-'))
process.env.DSH_HOME = testDshHome
after(() => {
  rmSync(testDshHome, { recursive: true, force: true })
})

function makeFixture() {
  const root = mkdtempSync(join(tmpdir(), 'graphify-test-'))
  mkdirSync(join(root, 'src'), { recursive: true })
  mkdirSync(join(root, 'docs'), { recursive: true })
  mkdirSync(join(root, 'ignored'), { recursive: true })
  writeFileSync(join(root, '.graphifyignore'), 'ignored/\n')
  writeFileSync(join(root, 'src', 'math.c'), [
    '#include "math.h"',
    '#include <stdio.h>',
    '',
    'int add(int a, int b) { return a + b; }',
    'int twice(int x) { return add(x, x); }',
    '',
  ].join('\n'))
  writeFileSync(join(root, 'src', 'math.h'), [
    '#ifndef MATH_H',
    '#define MATH_H',
    'int add(int a, int b);',
    'int twice(int x);',
    '#endif',
    '',
  ].join('\n'))
  writeFileSync(join(root, 'src', 'util.py'), [
    'import math',
    '',
    'def cube(x):',
    '    """Return x cubed."""',
    '    return x ** 3',
    '',
    'class Box:',
    '    def size(self):',
    '        return cube(2)',
    '',
  ].join('\n'))
  writeFileSync(join(root, 'src', 'app.js'), "import { helper } from './helper.js'\nfunction main() { return helper() }\n")
  writeFileSync(join(root, 'src', 'helper.js'), 'export function helper() { return 1 }\n')
  writeFileSync(join(root, 'docs', 'guide.md'), '# Guide\n\nUse [math](../src/math.c) and `twice` to add numbers.\n\n## Details\n\nSee `add` and `src/util.py`.\n')
  writeFileSync(join(root, 'ignored', 'secret.js'), 'export function secret() { return 0 }\n')
  return root
}

function listFiles(directory, prefix = '') {
  const result = []
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = prefix.length > 0 ? prefix + '/' + entry.name : entry.name
    if (entry.isDirectory()) result.push(...listFiles(join(directory, entry.name), path))
    else result.push({ path, bytes: statSync(join(directory, entry.name)).size })
  }
  return result
}

test('buildProjectGraph extracts files, symbols, references, and calls', () => {
  const root = makeFixture()
  try {
    const graph = buildProjectGraph(root, {})
    assert.equal(graph.generator, 'dsh-graphify')
    assert.equal(graph.stats.files, 6, 'ignored directory is not scanned')
    assert.ok(graph.stats.symbols >= 9)
    assert.ok(graph.stats.clusters >= 2)
    const fileIds = new Set(graph.nodes.filter((node) => node.type === 'file').map((node) => node.id))
    assert.ok(fileIds.has('file:src/math.c'))
    assert.ok(!fileIds.has('file:ignored/secret.js'))
    const add = graph.nodes.find((node) => node.id === 'sym:src/math.c#add')
    const twice = graph.nodes.find((node) => node.id === 'sym:src/math.c#twice')
    assert.ok(add && twice)
    assert.ok(graph.edges.some((edge) => edge.source === 'file:src/math.c' && edge.target === 'file:src/math.h' && edge.type === 'includes'))
    assert.ok(graph.edges.some((edge) => edge.source === 'file:src/app.js' && edge.target === 'file:src/helper.js' && edge.type === 'imports'))
    assert.ok(graph.edges.some((edge) => edge.source === 'file:docs/guide.md' && edge.target === 'file:src/math.c' && edge.type === 'links'))
    assert.ok(graph.edges.some((edge) => edge.source === twice.id && edge.target === add.id && edge.type === 'calls'))
    assert.ok(graph.edges.some((edge) => edge.source === 'file:docs/guide.md' && edge.target === add.id && edge.type === 'references'))
    for (const node of graph.nodes) {
      assert.equal(typeof node.x, 'number')
      assert.equal(typeof node.y, 'number')
      assert.ok(node.cluster.length > 0)
    }
    assert.ok(graph.godNodes.length > 0)
    assert.ok(graph.suggestedQuestions.length > 0)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('normalizeConfig clamps limits and falls back safely', () => {
  const result = normalizeConfig({ maxFiles: 1, maxSymbols: -4, clusterMode: 'nope', clusterThreshold: 9999 })
  assert.equal(result.maxFiles, 10)
  assert.equal(result.maxSymbols, 20)
  assert.equal(result.clusterMode, 'auto')
  assert.equal(result.clusterThreshold, 500)
  assert.equal(normalizeConfig(null).maxFiles, 1500)
})

test('search, explain, and path helpers work on the same graph', () => {
  const root = makeFixture()
  try {
    const graph = buildProjectGraph(root, {})
    const matches = searchGraphNodes(graph, 'cube', 5)
    assert.ok(matches.some((node) => node.label === 'cube'))
    const explained = explainGraphNode(graph, 'twice')
    assert.equal(explained.found, true)
    assert.equal(explained.node.label, 'twice')
    assert.ok(explained.outgoing.some((link) => link.node.label === 'add' && link.type === 'calls'))
    assert.ok(explained.incoming.some((link) => link.node.label === 'guide.md' && link.type === 'references'))
    const path = findGraphPath(graph, 'twice', 'add')
    assert.equal(path.found, true)
    assert.equal(path.length, 1)
    assert.equal(path.edges[0].type, 'calls')
    assert.equal(findGraphPath(graph, 'add', 'definitely-missing-node').found, false)
    const semantic = semanticSearch(graph, buildSemanticIndex(root, graph), 'cube python', 5)
    assert.ok(semantic.some((match) => match.node.label === 'cube'))
    const impact = analyzeImpact(graph, 'add', { depth: 2 })
    assert.equal(impact.found, true)
    assert.ok(impact.affected.some((item) => item.node.label === 'twice'))
    assert.equal(analyzeImpact(graph, 'definitely-missing-node').found, false)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('writeGraphOutputs writes graph.json, interactive HTML, Obsidian vault, wiki, and report', async () => {
  const root = makeFixture()
  try {
    const graph = buildProjectGraph(root, {})
    const output = await writeGraphOutputs(root, graph)
    const files = listFiles(output.outputDir)
    const names = new Set(files.map((file) => file.path))
    for (const required of ['graph.json', 'graph.html', 'GRAPH_REPORT.md', 'obsidian/Graphify.md', 'obsidian/graph.canvas', 'wiki/index.md', 'wiki/god-nodes.md', 'obsidian/.obsidian/app.json']) {
      assert.ok(names.has(required), 'missing output: ' + required)
    }
    assert.ok([...names].some((name) => name.startsWith('obsidian/files/')))
    assert.ok([...names].some((name) => name.startsWith('obsidian/symbols/')))
    assert.ok([...names].some((name) => name.startsWith('wiki/clusters/')))
    const graphJson = JSON.parse(readFileSync(join(output.outputDir, 'graph.json'), 'utf8'))
    assert.equal(graphJson.generator, 'dsh-graphify')
    assert.equal(graphJson._lookup, undefined)
    const html = readFileSync(join(output.outputDir, 'graph.html'), 'utf8')
    assert.match(html, /<!doctype html>/)
    assert.match(html, /window\.__GRAPHIFY_DATA__ = /)
    assert.match(html, /id="gf-canvas"/)
    assert.ok(!/<script[^>]+src=/.test(html), 'interactive graph is self-contained')
    const canvas = JSON.parse(readFileSync(join(output.outputDir, 'obsidian', 'graph.canvas'), 'utf8'))
    assert.ok(Array.isArray(canvas.nodes) && canvas.nodes.some((node) => node.type === 'group'))
    assert.ok(Array.isArray(canvas.edges))
    const notes = listFiles(join(output.outputDir, 'obsidian'))
    for (const note of notes.filter((file) => file.path.startsWith('files/'))) {
      const text = readFileSync(join(output.outputDir, 'obsidian', note.path), 'utf8')
      assert.match(text, /^---\n/)
      assert.match(text, /\[\[files\//)
    }
    const index = readFileSync(join(output.outputDir, 'wiki', 'index.md'), 'utf8')
    assert.match(index, /## Clusters/)
    assert.match(index, /## Method and limitations/)
    const report = readFileSync(join(output.outputDir, 'GRAPH_REPORT.md'), 'utf8')
    assert.match(report, /## God nodes/)
    assert.match(report, /## Edge provenance/)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('Git metadata, changed files, and since-HEAD diffs work in a repository', () => {
  const root = makeFixture()
  try {
    execFileSync('git', ['init', '-q'], { cwd: root, stdio: 'ignore' })
    execFileSync('git', ['add', '-A'], { cwd: root, stdio: 'ignore' })
    execFileSync('git', ['-c', 'user.name=Graphify', '-c', 'user.email=graphify@example.invalid', 'commit', '-q', '-m', 'Initial fixture'], { cwd: root, stdio: 'ignore' })
    writeFileSync(join(root, 'src', 'math.c'), readFileSync(join(root, 'src', 'math.c'), 'utf8') + '\n// changed\n')
    writeFileSync(join(root, 'docs', 'new.md'), '# New\n')
    const graph = buildProjectGraph(root, {})
    assert.equal(graph.git.available, true)
    assert.ok(graph.git.recentCommits.some((commit) => commit.subject === 'Initial fixture'))
    assert.ok(graph.git.changes.some((change) => change.path === 'src/math.c' && change.status === 'modified' && change.nodeId !== null))
    assert.ok(graph.git.changes.some((change) => change.path === 'docs/new.md' && change.status === 'untracked'))
    assert.ok(graph.stats.gitChanged >= 2)
    const diff = listGitChanges(root, 'HEAD')
    assert.equal(diff.available, true)
    assert.ok(diff.changes.some((change) => change.path === 'src/math.c'))
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('PDF literal text is extracted into a document node', () => {
  const root = mkdtempSync(join(tmpdir(), 'graphify-pdf-'))
  try {
    const pdf = '%PDF-1.4\n1 0 obj\n<< /Length 63 >>\nstream\nBT /F1 12 Tf (Graphify parses PDF text) Tj ET\nendstream\nendobj\ntrailer\n<< >>\n%%EOF\n'
    writeFileSync(join(root, 'paper.pdf'), pdf)
    const graph = buildProjectGraph(root, {})
    const file = (graph.nodes ?? []).find((node) => node.path === 'paper.pdf')
    assert.ok(file, 'PDF file node exists')
    assert.equal(file.indexed, true)
    assert.match(file.summary, /Graphify parses PDF text/)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

function fakeContext(input = []) {
  const options = Array.isArray(input) ? { workspaces: input } : input
  const workspaces = options.workspaces ?? []
  const tools = new Map()
  const routes = []
  const commands = new Map()
  const disposers = []
  const commandService = {
    register(definition) {
      commands.set(definition.name, definition)
      return () => { commands.delete(definition.name) }
    },
  }
  const services = {
    systemPrompt: { section() { return () => {} } },
    workspaceRegistry: { list: () => workspaces },
    commands: commandService,
    ...(options.services ?? {}),
  }
  const ctx = {
    get(key) { return services[key] },
    effect(fn) {
      const dispose = fn()
      if (typeof dispose === 'function') disposers.push(dispose)
      return dispose
    },
    tools: { register(tool) { tools.set(tool.name, tool); return () => tools.delete(tool.name) } },
    webServer: { register(route) { routes.push(route); return () => {} } },
    commands: commandService,
  }
  return {
    ctx, tools, routes, commands, services,
    dispose() {
      for (const dispose of disposers.reverse()) {
        try { dispose() } catch { /* test cleanup */ }
      }
    },
  }
}

function invoke(route, { method = 'GET', url, body } = {}) {
  return new Promise((resolvePromise, rejectPromise) => {
    const req = new EventEmitter()
    req.method = method
    req.url = url
    const headers = {}
    const chunks = []
    const res = {
      status: 0,
      headers,
      body: Buffer.alloc(0),
      writeHead(status, values = {}) {
        res.status = status
        for (const [key, value] of Object.entries(values)) headers[key.toLowerCase()] = value
      },
      end(value) {
        res.body = value === undefined ? Buffer.alloc(0) : Buffer.isBuffer(value) ? value : Buffer.from(String(value))
        resolvePromise(res)
      },
    }
    Promise.resolve(route.handler(req, res)).catch(rejectPromise)
    if (body !== undefined) {
      setImmediate(() => {
        req.emit('data', Buffer.from(typeof body === 'string' ? body : JSON.stringify(body)))
        req.emit('end')
      })
    }
  })
}

test('Host prefers the most recently updated workspace when no last root exists', async () => {
  const older = makeFixture()
  const recent = makeFixture()
  try {
    const { ctx, routes } = fakeContext([
      { id: 'old', title: 'Older', path: older, updatedAt: '2024-01-01T00:00:00.000Z' },
      { id: 'new', title: 'Recent', path: recent, updatedAt: '2026-01-01T00:00:00.000Z' },
    ])
    apply(ctx, {})
    const workspaces = await invoke(routes[0], { url: '/graphify/api/workspaces' })
    const body = JSON.parse(workspaces.body.toString())
    assert.equal(body.defaultRoot, recent)
    assert.equal(body.workspaces[0].title, 'Recent')
  } finally {
    rmSync(older, { recursive: true, force: true })
    rmSync(recent, { recursive: true, force: true })
  }
})

test('Host API exposes workspaces, build, state, output files, and blocks traversal', async () => {
  const root = makeFixture()
  let dispose = () => {}
  try {
    const { ctx, routes, tools, commands, dispose: disposeContext } = fakeContext({
      workspaces: [{ id: 'w1', title: 'Fixture', path: root }],
      services: {
        llm: {
          async *stream() {
            yield { type: 'text-delta', text: 'Fixture cluster summary.' }
          },
        },
        agentDefaultModel: { currentSelection: () => ({ provider: 'test-provider', model: 'test-model' }) },
      },
    })
    dispose = disposeContext
    apply(ctx, {})
    assert.equal(routes.length, 1)
    assert.equal(routes[0].path, '/graphify')
    assert.ok(tools.has('graphify'))
    const route = routes[0]

    const workspaces = await invoke(route, { url: '/graphify/api/workspaces' })
    assert.equal(workspaces.status, 200)
    const workspacesBody = JSON.parse(workspaces.body.toString())
    assert.equal(workspacesBody.ok, true)
    assert.equal(workspacesBody.workspaces[0].title, 'Fixture')
    assert.equal(workspacesBody.defaultRoot, root)

    const emptyState = await invoke(route, { url: '/graphify/api/state?root=' + encodeURIComponent(root) })
    assert.equal(emptyState.status, 200)
    const emptyBody = JSON.parse(emptyState.body.toString())
    assert.equal(emptyBody.generated, false)

    const built = await invoke(route, { method: 'POST', url: '/graphify/api/build', body: { root } })
    assert.equal(built.status, 200)
    const builtBody = JSON.parse(built.body.toString())
    assert.equal(builtBody.generated, true)
    assert.equal(builtBody.graph.generator, 'dsh-graphify')
    assert.equal(builtBody.outputs.html, 'graph.html')
    assert.ok(builtBody.outputDir.endsWith('graphify-out'))

    const state = await invoke(route, { url: '/graphify/api/state?root=' + encodeURIComponent(root) })
    assert.equal(state.status, 200)
    assert.equal(JSON.parse(state.body.toString()).generated, true)

    const html = await invoke(route, { url: '/graphify/api/file?root=' + encodeURIComponent(root) + '&path=graph.html' })
    assert.equal(html.status, 200)
    assert.match(html.headers['content-type'], /^text\/html/)
    assert.match(html.body.toString(), /window\.__GRAPHIFY_DATA__ = /)

    const report = await invoke(route, { url: '/graphify/api/file?root=' + encodeURIComponent(root) + '&path=GRAPH_REPORT.md' })
    assert.equal(report.status, 200)
    assert.match(report.headers['content-type'], /^text\/markdown/)

    const traversal = await invoke(route, { url: '/graphify/api/file?root=' + encodeURIComponent(root) + '&path=../graph.json' })
    assert.equal(traversal.status, 400)
    const missing = await invoke(route, { url: '/graphify/api/file?root=' + encodeURIComponent(root) + '&path=missing.html' })
    assert.equal(missing.status, 404)

    const badReveal = await invoke(route, { method: 'POST', url: '/graphify/api/reveal', body: { root, target: '../outside' } })
    assert.equal(badReveal.status, 400, 'reveal only accepts known output folders')

    const tool = tools.get('graphify')
    const buildResult = await tool.execute({ action: 'build', root })
    assert.equal(buildResult.ok, true)
    assert.match(buildResult.text, /Graphify built/)
    const overview = await tool.execute({ action: 'overview', root })
    assert.equal(overview.ok, true)
    assert.match(overview.text, /God nodes:/)
    const query = await tool.execute({ action: 'query', root, query: 'cube' })
    assert.equal(query.ok, true)
    assert.match(query.text, /cube/)
    const explained = await tool.execute({ action: 'explain', root, target: 'twice' })
    assert.equal(explained.ok, true)
    assert.match(explained.text, /add/)
    const path = await tool.execute({ action: 'path', root, from: 'twice', to: 'add' })
    assert.equal(path.ok, true)
    assert.match(path.text, /1 hops/)
    const unknown = await tool.execute({ action: 'query', root, query: 'zzzzzz' })
    assert.equal(unknown.ok, true)
    assert.match(unknown.text, /found no nodes/)

    const semanticTool = await tool.execute({ action: 'semantic', root, query: 'cube' })
    assert.equal(semanticTool.ok, true)
    assert.match(semanticTool.text, /semantic search/)
    const impactTool = await tool.execute({ action: 'impact', root, target: 'add' })
    assert.equal(impactTool.ok, true)
    assert.match(impactTool.text, /twice/)
    assert.match(impactTool.text, /affected node/)

    const command = commands.get('graphify')
    assert.ok(command, 'slash command registered')
    const commandResult = await command.handler({ rawInput: 'query cube' })
    assert.equal(commandResult.kind, 'success')
    assert.match(commandResult.text, /cube/)

    const settingsGet = await invoke(route, { url: '/graphify/api/settings' })
    assert.equal(settingsGet.status, 200)
    assert.equal(typeof JSON.parse(settingsGet.body.toString()).settings.watch, 'boolean')
    const settingsPost = await invoke(route, {
      method: 'POST', url: '/graphify/api/settings',
      body: { watch: false, maxFiles: 200, maxSymbols: 500, clusterMode: 'directory' },
    })
    assert.equal(settingsPost.status, 200)
    const settingsBody = JSON.parse(settingsPost.body.toString())
    assert.equal(settingsBody.settings.maxFiles, 200)
    assert.equal(settingsBody.settings.maxSymbols, 500)
    assert.equal(settingsBody.settings.clusterMode, 'directory')
    const savedSettings = JSON.parse(readFileSync(join(testDshHome, 'storages', 'graphify_settings.json'), 'utf8'))
    assert.equal(savedSettings.data.maxFiles, 200)
    assert.equal(savedSettings.data.clusterMode, 'directory')

    const semantic = await invoke(route, { url: '/graphify/api/semantic?root=' + encodeURIComponent(root) + '&q=cube' })
    assert.equal(semantic.status, 200)
    assert.ok(JSON.parse(semantic.body.toString()).results.some((item) => item.label === 'cube'))
    const impactResponse = await invoke(route, { url: '/graphify/api/impact?root=' + encodeURIComponent(root) + '&target=add&depth=2' })
    assert.equal(impactResponse.status, 200)
    assert.ok(JSON.parse(impactResponse.body.toString()).affected.some((item) => item.label === 'twice'))

    const enrich = await invoke(route, { method: 'POST', url: '/graphify/api/enrich', body: { root, limit: 2 } })
    assert.equal(enrich.status, 200)
    const enrichBody = JSON.parse(enrich.body.toString())
    assert.ok(enrichBody.enrichment.enriched >= 1)
    assert.ok(enrichBody.graph.clusters.some((cluster) => cluster.summary === 'Fixture cluster summary.'))
    assert.match(readFileSync(join(root, 'graphify-out', 'wiki', 'index.md'), 'utf8'), /Fixture cluster summary/)
  } finally {
    dispose()
    rmSync(root, { recursive: true, force: true })
  }
})
