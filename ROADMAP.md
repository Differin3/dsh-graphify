# Graphify for DSH — possible next steps

This is a working list of improvements, roughly in priority order. Nothing here is implemented unless the README says so.

## 1. Faster and more accurate extraction

- [ ] Incremental builds: hash files, keep a cache under `graphify-out/cache/`, and re-parse only changed files.
- [x] Background watcher for editor / agent workflows, with a debounce and a safe "rebuild now" path.
- [ ] Parse with tree-sitter (or an LSP bridge) instead of text heuristics for C/C++, JS/TS, Python, Rust, and Go.
- [ ] Better C/C++ call resolution: scopes, namespaces, overloads, function pointers, and compile_commands include paths.
- [ ] Resolve imports across common project layouts (`src/`, `include/`, workspaces, path aliases).
- [ ] Use worker threads for scanning and layout on very large repositories.

## 2. Deeper DSH integration

- [ ] Clicking a node opens the source file at the exact line in DSH's editor or the OS default app.
- [x] A `/graphify` command and a file watcher with debounced auto-rebuild after project edits.
- [x] A dynamic prompt context block with top clusters, key nodes, and Git state instead of only a generic tool description.
- [ ] A truly per-session relevant subgraph selected from the current conversation.
- [ ] Embed a node or cluster preview directly in chat via a dedicated Chat row.
- [ ] Reuse DSH's document preview / open-in-app actions instead of spawning the OS file manager.
- [x] Persist the selected workspace and build settings through DSH storage, not browser local storage.

## 3. Richer graph model

- [x] Git-aware views: changed files, recent history, and "what breaks if I change this" reverse-impact analysis. Local git only; no PR API or per-symbol authorship yet.
- [ ] Test coverage overlay. (Reverse-impact analysis is implemented.)
- [ ] Cycle detection, orphan files, duplicate symbols, and architecture-boundary checks.
- [x] Semantic layer: optional LLM cluster summaries and best-effort PDF text extraction.
- [ ] Image OCR/vision and document concept extraction.
- [ ] Optional embeddings and reranking; local BM25 search is implemented, without a vector model.

## 4. More outputs and exports

- [ ] Additional graph formats: GraphML, SVG/PNG, Mermaid, and Neo4j Cypher.
- [ ] A small read-only HTTP/MCP query server over `graph.json`.
- [ ] A configurable output language (English/Russian) for reports, wiki, and Obsidian notes.
- [ ] Screenshots and a short walkthrough in the README; a recorded demo for the store page.
- [ ] Optional container packaging for repeatable CI builds.

## 5. Panel and accessibility polish

- [ ] Virtualized full-graph rendering, minimap, edge labels, legend, and multiple layouts.
- [ ] URL/deep-link state for a selected node or cluster.
- [x] Build limits and watcher settings in the panel. User-editable ignore patterns are still file-based (`cordis.patch.yml` / `.graphifyignore`).
- [ ] Automated browser end-to-end tests for light/dark themes and keyboard flows.
- [ ] More parser fixture tests and a performance benchmark set.

## Done already

- [x] Left-sidebar entry and main panel with workspace selection.
- [x] Standalone `graph.html`, `graph.json`, `GRAPH_REPORT.md`, Obsidian vault + canvas, cluster wiki.
- [x] Agent tool: `build`, `overview`, `query`, `semantic`, `explain`, `path`, `changed`, `impact`, `enrich`.
- [x] Search, type/cluster filters, pan/zoom, arrow-key node traversal, node details, and folder actions.
- [x] Configurable limits, `.graphifyignore`, and deterministic truncation reporting.
- [x] Git card (branch, changes, recent commits), changed-file focus, and `/graphify` slash command.
- [x] Persisted settings, auto-rebuild watcher, and dynamic graph context in the agent system prompt.
- [x] Local BM25 search, best-effort PDF text extraction, and opt-in LLM cluster summaries.
