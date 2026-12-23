# Graphify for DSH — possible next steps

This is a working list of improvements, roughly in priority order. Nothing here is implemented unless the README says so.

## 1. Faster and more accurate extraction

- [ ] Incremental builds: hash files, keep a cache under `graphify-out/cache/`, and re-parse only changed files.
- [ ] Background watcher for editor / agent workflows, with a debounce and a safe "rebuild now" path.
- [ ] Parse with tree-sitter (or an LSP bridge) instead of text heuristics for C/C++, JS/TS, Python, Rust, and Go.
- [ ] Better C/C++ call resolution: scopes, namespaces, overloads, function pointers, and compile_commands include paths.
- [ ] Resolve imports across common project layouts (`src/`, `include/`, workspaces, path aliases).
- [ ] Use worker threads for scanning and layout on very large repositories.

## 2. Deeper DSH integration

- [ ] Clicking a node opens the source file at the exact line in DSH's editor or the OS default app.
- [ ] A `/graphify` command, plus automatic graph refresh after a session's turn when files changed.
- [ ] A per-session context block with the relevant subgraph instead of only a generic tool description.
- [ ] Embed a node or cluster preview directly in chat via a dedicated Chat row.
- [ ] Reuse DSH's document preview / open-in-app actions instead of spawning the OS file manager.
- [ ] Persist the selected workspace and build settings through DSH storage, not browser local storage.

## 3. Richer graph model

- [ ] Git-aware views: changed files, commit/PR impact, authors, and history overlays.
- [ ] Test coverage overlay and "what breaks if I change this" impact analysis.
- [ ] Cycle detection, orphan files, duplicate symbols, and architecture-boundary checks.
- [ ] Semantic layer: LLM cluster summaries, document concept extraction, PDF text and image OCR/vision.
- [ ] Optional embeddings and natural-language search with citations back to nodes.

## 4. More outputs and exports

- [ ] Additional graph formats: GraphML, SVG/PNG, Mermaid, and Neo4j Cypher.
- [ ] A small read-only HTTP/MCP query server over `graph.json`.
- [ ] A configurable output language (English/Russian) for reports, wiki, and Obsidian notes.
- [ ] Screenshots and a short walkthrough in the README; a recorded demo for the store page.
- [ ] Optional container packaging for repeatable CI builds.

## 5. Panel and accessibility polish

- [ ] Virtualized full-graph rendering, minimap, edge labels, legend, and multiple layouts.
- [ ] URL/deep-link state for a selected node or cluster.
- [ ] User-editable ignore patterns and build limits in the panel (currently `cordis.patch.yml` / `.graphifyignore` only).
- [ ] Automated browser end-to-end tests for light/dark themes and keyboard flows.
- [ ] More parser fixture tests and a performance benchmark set.

## Done already

- [x] Left-sidebar entry and main panel with workspace selection.
- [x] Standalone `graph.html`, `graph.json`, `GRAPH_REPORT.md`, Obsidian vault + canvas, cluster wiki.
- [x] Agent tool: `build`, `overview`, `query`, `explain`, `path`.
- [x] Search, type/cluster filters, pan/zoom, arrow-key node traversal, node details, and folder actions.
- [x] Configurable limits, `.graphifyignore`, and deterministic truncation reporting.
