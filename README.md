# Graphify (DeepSeek Harness bundle)

English | [Русский](README.ru.md)

A knowledge-graph plugin for a project's files, symbols, and links. It adds **Graphify** to the global panel list in the left sidebar and a main-column page for choosing a workspace, building the graph, exploring a compact interactive preview, and opening the generated artifacts.

Graph building is local: text parsing, reference extraction, clustering, layout, Git inspection, and output writing run on this machine. The only model-using action is the optional **Summarize with AI** / `enrich`, which sends bounded cluster excerpts to the DSH default model. Normal builds, searches, Git queries, commands, and watcher rebuilds make no model or network calls.

## Screenshots

**Graphify panel in DeepSeek Harness** — workspace, persisted settings, summary cards, and the live graph preview.

![Graphify panel](docs/screenshots/graphify-panel.png)

**Standalone `graph.html`** — the self-contained interactive graph with search, node-type filters, cluster visibility, and pan/zoom.

![Standalone interactive graph](docs/screenshots/graphify-graph.png)

The panel UI follows the active DSH locale; the capture above shows the Russian locale.

## Where to find it

After installing and enabling the bundle, open **Graphify** from the global panel list in the left sidebar. The page offers:

- a workspace selector and a project-path field;
- **Build graph** / **Rebuild**;
- summary cards for files, symbols, edges, and clusters;
- an interactive graph preview with search, node-type and cluster filters, pan/zoom, and a node-details panel;
- lists of clusters, key nodes, and suggested questions;
- a **Git** card with branch, uncommitted changes, and recent commits; clicking a changed file that is in the graph focuses its node;
- a **Settings** card persisted in DSH storage: auto-rebuild on file changes, max files, max symbols, and cluster mode;
- **Summarize with AI** for optional cluster summaries, shown in the panel, wiki, Obsidian notes, and report;
- buttons to open the output, wiki, and Obsidian folders in the file manager, copy the output path, and open the interactive HTML graph.

The built-in interactive HTML graph and the Obsidian vault are separate, complete artifacts. The preview in the panel is a lightweight view of the same graph. Selecting a key node or pressing Enter in search centers the preview on that node.

The Host also registers a `/graphify` command in the chat composer. It accepts `build`, `overview`, `query <text>`, `semantic <text>`, `explain <node>`, `path <from> -> <to>`, `changed [since]`, `impact <node>`, and `enrich [limit] [--force]`, plus `--root <path>` to target another project. With auto-rebuild enabled, edits under the project trigger a debounced rebuild; events under `graphify-out/`, `.git/`, and `node_modules/` are ignored, and the panel refreshes from the Host while it is open.

`obsidian/` and `wiki/` are folder actions rather than links to raw Markdown files. Open the folder in Explorer/Finder (or paste the copied path) and use your editor or Obsidian; the report link opens raw Markdown by design.

## Outputs

Every build replaces `graphify-out/` in the selected project:

| Path | Contents |
| --- | --- |
| `graphify-out/graph.html` | Self-contained interactive graph. Search, filter by node type or cluster, toggle containment edges, drag/zoom, and click nodes for details. Keyboard: Tab to the canvas, arrow keys step through nodes, `0` fits, `+`/`-` zoom, `Esc` clears the selection. No CDN or external script. |
| `graphify-out/graph.json` | Persistent data: project, stats, Git state (branch, HEAD, changes, recent commits), clusters (including optional AI summaries and their provider/model), god nodes, surprising connections, suggested questions, nodes, edges, and positions. |
| `graphify-out/GRAPH_REPORT.md` | Summary report: stats, Git state, god nodes, clusters, optional AI summaries, cross-cluster links, questions, provenance, skipped input, and method. |
| `graphify-out/obsidian/` | Obsidian vault. `Graphify.md` is the entry note; `files/`, `symbols/`, and `clusters/` contain notes with YAML frontmatter and wikilinks; `graph.canvas` lays out file cards grouped by cluster. Open the `obsidian/` folder as a vault. |
| `graphify-out/wiki/index.md` | Wiki entry point: cluster table, optional AI summaries, god nodes, surprising connections, suggested questions. |
| `graphify-out/wiki/clusters/*.md` | One article per cluster: optional AI summary, files table, key symbols, internal links, and bridges to other clusters. |
| `graphify-out/wiki/god-nodes.md` | Ranked table of the most connected nodes with source links. |

Rebuilding deletes and recreates `graphify-out/`. Manual edits in the generated Obsidian notes or wiki are lost.

## Graph model

- **Nodes** are files and extracted symbols. Files include code, documents, configuration, images, and documents such as PDFs. Symbols include functions, methods, classes, structs, enums, interfaces, traits, macros, assembly labels, and Markdown sections.
- **Edges** are typed:
  - `contains` — file → symbol;
  - `includes` — C/C++ include resolution;
  - `imports` — JavaScript/TypeScript/Python/Go/Rust/Ruby imports where the target resolves to a known file;
  - `links` — Markdown links and wikilinks to local files;
  - `references` — literal file-name mentions and document mentions of symbol names;
  - `calls` — inferred from an identifier followed by `(` inside a parsed function/method/label body (assembly labels use `call`/`jmp` style instructions).
- Every edge carries `EXTRACTED` or `INFERRED` provenance. Call edges and symbol mentions are heuristics: verify important claims against the source.
- Clusters use reference-based label propagation with a same-directory prior when it produces a stable, reasonably sized split; otherwise they fall back to directory groups (large directories are split further by subdirectory).
- **God nodes** are ranked by non-containment connections. **Surprising connections** are cross-cluster non-containment edges weighted by endpoint connectivity and edge type.

## Agent tool

The Host registers one `graphify` tool, which uses the same builder, cache, and query helpers as the panel:

| Action | Result |
| --- | --- |
| `build` | Scans the project and writes all outputs. |
| `overview` | Stats, clusters, god nodes, cross-cluster links, and suggested questions. |
| `query` | Searches nodes by name, path, and summary. Parameters: `query`, `limit`. |
| `semantic` | Local BM25 search over labels, paths, summaries, and bounded file text. Parameters: `query`, `limit`. It is lexical, not embedding-based. |
| `explain` | Returns a node, its cluster, and incoming/outgoing connections. Parameter: `target`. |
| `path` | Finds a short route between two nodes. Parameters: `from`, `to`. |
| `changed` | Lists uncommitted Git changes, or changes since a ref (`since`). Changed files are annotated with graph node ids and clusters. |
| `impact` | Reverse non-containment dependency closure for a node, starting from the target and its contained symbols when it is a file. Parameters: `target`, `depth` (1-6, default 3). |
| `enrich` | Optional model-calling action: asks the DSH default model for 2-4 sentence summaries of the largest clusters without summaries. Parameters: `limit` (default 3, max 12), `force`. It may cost tokens; it is never part of a normal build. |

`root` selects the project directory. It defaults to the workspace last used in the panel. Every action except `build` loads the graph from cache/disk or builds it automatically if no graph exists. The tool is not marked concurrency-safe because `build` and `enrich` write `graphify-out/`.

A system-prompt section tells the agent when to prefer `graphify` over reading many raw files, includes a short snapshot of the last graph (top clusters, key nodes, Git branch and change count when available), and warns that call and mention edges are inferred. `changed` and `impact` are available to the agent and via the `/graphify` command; the panel surfaces Git changes and clickable changed files directly.

## Configuration

The bundle patch (`cordis.patch.yml`) exposes these settings on the `graphify` row:

```yaml
- insert:
    - id: graphify
      name: '@local/dsh-graphify'
      config:
        projectDir: ''
        maxFiles: 1500
        maxFileBytes: 1048576
        maxSymbols: 2200
        maxSymbolsPerFile: 80
        maxEdges: 16000
        clusterMode: auto      # auto | community | directory
        clusterThreshold: 28
```

- `projectDir` — optional default project. Empty means the first registered DSH workspace, then the process working directory.
- `maxFiles` — file scan cap. Reaching it sets the `fileLimit` flag in `graph.json`.
- `maxFileBytes` — larger files are listed but not parsed.
- `maxSymbols`, `maxSymbolsPerFile`, `maxEdges` — deterministic truncation caps. Omitted counts are reported in `stats.skipped`.
- `clusterMode` — `auto` tries reference communities with a sanity check, `community` forces that pass, `directory` uses directory groups only.
- `clusterThreshold` — files per directory group before splitting into subdirectories.

The panel **Settings** card persists `watch`, `maxFiles`, `maxSymbols`, and `clusterMode` in `<DSH_HOME>/storages/graphify_settings.json` (the last selected workspace is stored there too). `watch` defaults to off. When on, a recursive watcher with a 1.5-second debounce rebuilds after project edits; on platforms without recursive `fs.watch` support the watcher is simply unavailable. Runtime settings override the values above for subsequent builds. Build limits are not rebuilt automatically when changed.

A `.graphifyignore` at the project root accepts gitignore-style patterns, comments, and `!` negations. Hidden directories and a fixed list of generated/vendor directories are skipped as well.

## API used by the panel

- `GET /graphify/api/workspaces` — also returns the persisted settings and watcher status.
- `GET /graphify/api/state?root=<absolute path>`
- `GET /graphify/api/settings`, `POST /graphify/api/settings` — read and persist plugin settings.
- `GET /graphify/api/semantic?root=<absolute path>&q=<text>&limit=<n>` — local BM25 search results with node ids and scores.
- `GET /graphify/api/impact?root=<absolute path>&target=<node>&depth=<n>` — reverse-dependency result used by the same analysis as the tool.
- `POST /graphify/api/build` with `{ "root": "<absolute path>" }`
- `POST /graphify/api/enrich` with `{ "root": "<absolute path>", "limit": 3, "force": false }` — optional model call; rebuilds outputs after adding cluster summaries.
- `POST /graphify/api/reveal` with `{ "root": "<absolute path>", "target": "output" | "obsidian" | "wiki" }` — opens the selected output folder in the OS file manager (Explorer/Finder/xdg-open). It accepts only those three fixed targets.
- `GET /graphify/api/file?root=<absolute path>&path=<path inside graphify-out>`

The file endpoint refuses paths outside `graphify-out/` and returns files with their Markdown/JSON/HTML/Canvas content types. The panel uses it only for the self-contained HTML graph and the data/report files; the wiki and Obsidian entries are folder actions, because raw Markdown is not a useful browser view.

## Parser coverage

Parsers are text-based, not tree-sitter based:

- C/C++/Java/C#/Objective-C/PHP/Kotlin/Scala-style brace scanning for functions, classes, structs, enums, interfaces, records, macros, includes, and heuristic calls;
- JavaScript/TypeScript classes, methods, functions, assignments/arrows, imports, and calls;
- Python definitions, classes, imports, and calls;
- Go functions/types/imports;
- Rust functions/types/use declarations;
- Ruby definitions/classes/requires;
- shell functions;
- assembly labels and call-like references;
- Markdown headings, local links, wikilinks, file mentions, and symbol mentions;
- manifest/configuration/data files as file nodes with literal file-name mentions.

Images and binary documents are listed as nodes but not parsed. PDFs are text-extracted best-effort from literal and Flate-compressed content streams; scanned, encrypted, or custom-encoded PDFs may have no extracted text. OCR/vision, embedded media analysis, and neural embeddings are not implemented. Local semantic search is BM25 over labels, paths, summaries, and bounded file text; optional LLM cluster summaries are implemented through `enrich`.

## Limitations

- Parsing is heuristic: macros, complex templates, preprocessor branches, overloaded names, function pointers, and dynamically built names can be missed or misattributed.
- Symbol names that occur in several files are resolved conservatively for calls (same file first, otherwise unique or few candidates).
- Document → symbol edges are inferred from identifier mentions and can be noisy for generic names.
- The graph is a snapshot between builds. Auto-rebuild can rebuild after edits when enabled, but there is no incremental cache; each rebuild rescans the project. Watcher support depends on recursive `fs.watch`.
- Git integration uses local `git` commands: status, recent log, and diffs since a ref. It does not query GitHub PR APIs, and it does not attribute authorship per symbol.
- AI cluster summaries are model-generated and may be inaccurate. They are opt-in, marked with their provider and model, and should be verified against the linked sources.
- `graph.html` is standalone and uses only browser APIs. The panel preview intentionally omits containment edges unless a node is selected and does not replace the full graph.
- The output folder and generated artifacts are English-language. The panel UI follows the active DSH locale (English/Russian).
- Notes in `obsidian/` are regenerated on each build. Keep hand-written notes outside `graphify-out/`.

## Roadmap

Possible next steps (incremental cache, tree-sitter parsing, source links, image OCR/vision, embeddings and reranking, GitHub PR integration, more exports, accessibility polish) are listed in [ROADMAP.md](ROADMAP.md).

## Development

The package has no runtime dependencies beyond the DSH Host and Client APIs.

```bash
node --test test/graphify.test.mjs
```

The tests cover graph extraction, clustering sanity, searches, explain/path/impact helpers, semantic search, PDF text extraction, Git metadata and diffs, all output files, the Host API, path traversal rejection, persisted settings, the `/graphify` command, optional enrichment with a stub model, and tool actions.

## Privacy

By default no project data leaves the machine. The Host reads project files, runs local `git` commands, and writes `graphify-out/`; the browser panel fetches only local `/graphify/api` endpoints. No telemetry is added by this bundle. If you press **Summarize with AI** or invoke the `enrich` action, bounded excerpts of the largest clusters (paths, symbols, and summaries) are sent to the configured DSH default model provider; normal graph building and search do not send anything. The provider receives that content under its own terms.
