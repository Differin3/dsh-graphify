# Graphify (DeepSeek Harness bundle)

A knowledge-graph plugin for a project's files, symbols, and links. It adds **Graphify** to the global panel list in the left sidebar and a main-column page for choosing a workspace, building the graph, exploring a compact interactive preview, and opening the generated artifacts.

Graph building is entirely local: text parsing, reference extraction, clustering, layout, and output writing run on this machine. No model calls, network calls, or Session events are made.

## Where to find it

After installing and enabling the bundle, open **Graphify** from the global panel list in the left sidebar. The page offers:

- a workspace selector and a project-path field;
- **Build graph** / **Rebuild**;
- summary cards for files, symbols, edges, and clusters;
- an interactive graph preview with search, node-type and cluster filters, pan/zoom, and a node-details panel;
- lists of clusters, key nodes, and suggested questions;
- buttons to open the output, wiki, and Obsidian folders in the file manager, copy the output path, and open the interactive HTML graph.

The built-in interactive HTML graph and the Obsidian vault are separate, complete artifacts. The preview in the panel is a lightweight view of the same graph. Selecting a key node or pressing Enter in search centers the preview on that node.

`obsidian/` and `wiki/` are folder actions rather than links to raw Markdown files. Open the folder in Explorer/Finder (or paste the copied path) and use your editor or Obsidian; the report link opens raw Markdown by design.

## Outputs

Every build replaces `graphify-out/` in the selected project:

| Path | Contents |
| --- | --- |
| `graphify-out/graph.html` | Self-contained interactive graph. Search, filter by node type or cluster, toggle containment edges, drag/zoom, and click nodes for details. Keyboard: Tab to the canvas, arrow keys step through nodes, `0` fits, `+`/`-` zoom, `Esc` clears the selection. No CDN or external script. |
| `graphify-out/graph.json` | Persistent data: project, stats, clusters, god nodes, surprising connections, suggested questions, nodes, edges, and positions. |
| `graphify-out/GRAPH_REPORT.md` | Summary report: stats, god nodes, clusters, cross-cluster links, questions, provenance, skipped input, and method. |
| `graphify-out/obsidian/` | Obsidian vault. `Graphify.md` is the entry note; `files/`, `symbols/`, and `clusters/` contain notes with YAML frontmatter and wikilinks; `graph.canvas` lays out file cards grouped by cluster. Open the `obsidian/` folder as a vault. |
| `graphify-out/wiki/index.md` | Wiki entry point: cluster table, god nodes, surprising connections, suggested questions. |
| `graphify-out/wiki/clusters/*.md` | One article per cluster: files table, key symbols, internal links, and bridges to other clusters. |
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
| `explain` | Returns a node, its cluster, and incoming/outgoing connections. Parameter: `target`. |
| `path` | Finds a short route between two nodes. Parameters: `from`, `to`. |

`root` selects the project directory. It defaults to the workspace last used in the panel. `overview`, `query`, `explain`, and `path` build the graph automatically if no graph exists. The tool is not marked concurrency-safe because `build` writes `graphify-out/`.

A system-prompt section tells the agent when to prefer `graphify` over reading many raw files, and warns that call and mention edges are inferred.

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

A `.graphifyignore` at the project root accepts gitignore-style patterns, comments, and `!` negations. Hidden directories and a fixed list of generated/vendor directories are skipped as well.

## API used by the panel

- `GET /graphify/api/workspaces`
- `GET /graphify/api/state?root=<absolute path>`
- `POST /graphify/api/build` with `{ "root": "<absolute path>" }`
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

Images, PDFs, and binary documents are listed as nodes but are not semantically parsed. PDF text, image OCR/vision, embedded media analysis, incremental update/watch, and LLM-generated summaries are not implemented.

## Limitations

- Parsing is heuristic: macros, complex templates, preprocessor branches, overloaded names, function pointers, and dynamically built names can be missed or misattributed.
- Symbol names that occur in several files are resolved conservatively for calls (same file first, otherwise unique or few candidates).
- Document → symbol edges are inferred from identifier mentions and can be noisy for generic names.
- The graph is a snapshot. Rebuild after significant edits; there is no file watcher or incremental cache in this version.
- `graph.html` is standalone and uses only browser APIs. The panel preview intentionally omits containment edges unless a node is selected and does not replace the full graph.
- The output folder and generated artifacts are English-language. The panel UI follows the active DSH locale (English/Russian).
- Notes in `obsidian/` are regenerated on each build. Keep hand-written notes outside `graphify-out/`.

## Roadmap

Possible next steps (incremental cache and watch mode, tree-sitter parsing, source links, Git-aware views, more exports, accessibility polish) are listed in [ROADMAP.md](ROADMAP.md).

## Development

The package has no runtime dependencies beyond the DSH Host and Client APIs.

```bash
node --test test/graphify.test.mjs
```

The tests cover graph extraction, clustering sanity, searches, explain/path helpers, all output files, the Host API, path traversal rejection, and tool actions.

## Privacy

No project data leaves the machine. The Host reads project files and writes `graphify-out/`; the browser panel fetches only local `/graphify/api` endpoints. No telemetry is added by this bundle.
