/**
 * Graphify — Client half.
 *
 * A left-sidebar panel entry plus a main-column knowledge-graph page. The page
 * picks a workspace, loads or builds the graph through /graphify/api, draws a
 * lightweight interactive preview, and links to the generated graph.html,
 * Obsidian vault, cluster wiki, graph.json, and report.
 */
window.__ModuleLoader__.load({
  id: '@local/dsh-graphify',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    const API = '/graphify/api'

    const DICT = {
      en: {
        sidebarLabel: 'Graphify',
        title: 'Graphify',
        subtitle: 'Knowledge graph of a project: files, symbols, links, and clusters.',
        updatedAt: 'Updated {time}',
        build: 'Build graph',
        rebuild: 'Rebuild',
        building: 'Building…',
        workspace: 'Workspace',
        projectPath: 'Project path',
        pathPlaceholder: 'C:\\path\\to\\project',
        open: 'Open',
        choosePath: 'Choose a workspace or enter a project path',
        loadingTitle: 'Loading graph…',
        loadingBody: 'Reading the last graph for this workspace.',
        buildingTitle: 'Building graph…',
        buildingBody: 'Scanning files and writing graphify-out/. Large projects may take a few seconds.',
        loadFailed: 'Could not load the graph: {error}',
        buildFailed: 'Could not build the graph: {error}',
        retry: 'Try again',
        emptyTitle: 'No graph for this project yet',
        emptyBody: 'Build a graph to map files, symbols, and their links. Graphify writes an interactive graph.html, an Obsidian vault, a cluster wiki, graph.json, and GRAPH_REPORT.md.',
        emptyHint: 'Graphify builds locally. Only “Summarize with AI” sends cluster excerpts to the default model.',
        kpiFiles: 'Files',
        kpiSymbols: 'Symbols',
        kpiEdges: 'Edges',
        kpiClusters: 'Clusters',
        searchPlaceholder: 'Search nodes by name, path, or summary',
        searchLabel: 'Search graph nodes',
        matches: '{n} matches',
        noMatches: 'No matches',
        filterAll: 'All',
        filterFiles: 'Files',
        filterSymbols: 'Symbols',
        filterDocs: 'Docs',
        typeFilterAria: 'Filter graph by node type',
        fit: 'Fit',
        openFull: 'Open full graph',
        graphCanvasAria: 'Interactive knowledge graph. Scroll to zoom, drag to pan, click a node for details, or use the arrow keys to step through nodes.',
        graphHint: 'Scroll to zoom · drag to pan · click a node for details',
        heuristicShort: 'Call edges are inferred heuristics.',
        noMatchingNodes: 'No nodes match the current filters.',
        nodeDetails: 'Node details',
        selectNode: 'Select a node in the graph or a key node to see its details and connections.',
        connections: 'Connections',
        outgoing: 'Outgoing',
        incoming: 'Incoming',
        noIncoming: 'No incoming connections.',
        noOutgoing: 'No outgoing connections.',
        containsTitle: 'Symbols in this file',
        containedBy: 'Defined in',
        resetFilters: 'Reset filters',
        moreConnections: '+{n} more',
        clustersTitle: 'Clusters',
        clustersHint: 'Click a cluster to filter the graph.',
        allClusters: 'All clusters',
        clusterCounts: '{files} files · {symbols} symbols',
        keyNodesTitle: 'Key nodes',
        keyNodesHint: 'Most connected nodes — good starting points.',
        connectionsCount: '{n} connections',
        questionsTitle: 'Suggested questions',
        outputsTitle: 'Outputs',
        outputsHint: 'Files are written to {path}.',
        outputHtml: 'Interactive graph',
        outputHtmlHint: 'graph.html — opens in a new tab',
        outputWiki: 'Cluster wiki folder',
        outputWikiHint: 'wiki/ — opens in your file manager; start at index.md',
        outputObsidian: 'Obsidian vault folder',
        outputObsidianHint: 'obsidian/ — open this folder as an Obsidian vault',
        outputJson: 'Graph data',
        outputJsonHint: 'graph.json',
        outputReport: 'Report (raw Markdown)',
        outputReportHint: 'GRAPH_REPORT.md',
        openFolder: 'Open folder',
        revealFailed: 'Could not open the folder: {error}',
        copyPath: 'Copy folder path',
        copied: 'Copied',
        copyFailed: 'Could not copy the path.',
        settingsTitle: 'Settings',
        settingsHint: 'Stored by Graphify in DSH storage. Limits apply to the next build; auto-rebuild starts after saving.',
        settingsWatch: 'Auto-rebuild on file changes',
        settingsMaxFiles: 'Max files',
        settingsMaxSymbols: 'Max symbols',
        settingsClusterMode: 'Cluster mode',
        clusterModeAuto: 'Auto',
        clusterModeCommunity: 'Community',
        clusterModeDirectory: 'Directory',
        saveSettings: 'Save settings',
        savingSettings: 'Saving…',
        settingsSaved: 'Settings saved. Watch state applies immediately.',
        settingsFailed: 'Could not save settings: {error}',
        watchOn: 'Auto-rebuild on',
        watchOff: 'Auto-rebuild off',
        gitTitle: 'Git',
        gitBranch: 'Branch',
        gitHead: 'HEAD',
        gitChanges: 'Uncommitted changes',
        gitNoChanges: 'Working tree is clean.',
        gitUnavailable: 'Git is not available for this project.',
        gitRecentCommits: 'Recent commits',
        gitMore: '+{n} more',
        summarizeWithAi: 'Summarize with AI',
        summarizing: 'Summarizing…',
        enrichFailed: 'Could not generate summaries: {error}',
        clusterSummary: 'AI summary',
        clusterSummaryBy: 'Generated with {model}',
        heuristicNote: 'Graphify builds this map locally from textual structure. Includes, imports, links, and mentions are extracted; call edges are inferred from name matches. Git data comes from local git commands. “Summarize with AI” is the only action that calls a model; it sends cluster excerpts using the default model. Verify important links against source files. Rebuilding replaces graphify-out/.',
      },
      ru: {
        sidebarLabel: 'Graphify',
        title: 'Graphify',
        subtitle: 'Граф знаний по проекту: файлы, символы, связи и кластеры.',
        updatedAt: 'Обновлено {time}',
        build: 'Построить граф',
        rebuild: 'Перестроить',
        building: 'Строю…',
        workspace: 'Рабочая область',
        projectPath: 'Путь к проекту',
        pathPlaceholder: 'C:\\путь\\к\\проекту',
        open: 'Открыть',
        choosePath: 'Выберите рабочую область или введите путь к проекту',
        loadingTitle: 'Загружаю граф…',
        loadingBody: 'Читаю последний граф для этой рабочей области.',
        buildingTitle: 'Строю граф…',
        buildingBody: 'Сканирую файлы и записываю graphify-out/. Для больших проектов это может занять несколько секунд.',
        loadFailed: 'Не удалось загрузить граф: {error}',
        buildFailed: 'Не удалось построить граф: {error}',
        retry: 'Повторить',
        emptyTitle: 'Графа для этого проекта ещё нет',
        emptyBody: 'Постройте граф, чтобы увидеть файлы, символы и связи. Graphify запишет интерактивный graph.html, хранилище Obsidian, вики по кластерам, graph.json и GRAPH_REPORT.md.',
        emptyHint: 'Graphify строит граф локально. Только «Суммаризировать с ИИ» отправляет фрагменты кластеров модели по умолчанию.',
        kpiFiles: 'Файлы',
        kpiSymbols: 'Символы',
        kpiEdges: 'Связи',
        kpiClusters: 'Кластеры',
        searchPlaceholder: 'Поиск по имени, пути или описанию',
        searchLabel: 'Поиск узлов графа',
        matches: 'Совпадений: {n}',
        noMatches: 'Нет совпадений',
        filterAll: 'Все',
        filterFiles: 'Файлы',
        filterSymbols: 'Символы',
        filterDocs: 'Документы',
        typeFilterAria: 'Фильтр графа по типу узлов',
        fit: 'Вписать',
        openFull: 'Открыть полный граф',
        graphCanvasAria: 'Интерактивный граф знаний. Колесо — масштаб, перетаскивание — сдвиг, клик по узлу — подробности; стрелки — переход по узлам.',
        graphHint: 'Колесо — масштаб · перетаскивание — сдвиг · клик по узлу — подробности',
        heuristicShort: 'Связи вызовов — эвристика.',
        noMatchingNodes: 'Нет узлов, подходящих под фильтры.',
        nodeDetails: 'Подробности узла',
        selectNode: 'Выберите узел на графе или в списке ключевых узлов, чтобы увидеть подробности и связи.',
        connections: 'Связи',
        outgoing: 'Исходящие',
        incoming: 'Входящие',
        noIncoming: 'Входящих связей нет.',
        noOutgoing: 'Исходящих связей нет.',
        containsTitle: 'Символы в этом файле',
        containedBy: 'Определён в',
        resetFilters: 'Сбросить фильтры',
        moreConnections: 'ещё {n}',
        clustersTitle: 'Кластеры',
        clustersHint: 'Нажмите на кластер, чтобы отфильтровать граф.',
        allClusters: 'Все кластеры',
        clusterCounts: 'файлов: {files} · символов: {symbols}',
        keyNodesTitle: 'Ключевые узлы',
        keyNodesHint: 'Самые связанные узлы — хорошие точки входа.',
        connectionsCount: 'связей: {n}',
        questionsTitle: 'Вопросы для старта',
        outputsTitle: 'Результаты',
        outputsHint: 'Файлы записаны в {path}.',
        outputHtml: 'Интерактивный граф',
        outputHtmlHint: 'graph.html — откроется в новой вкладке',
        outputWiki: 'Папка вики по кластерам',
        outputWikiHint: 'wiki/ — откроется в проводнике; начните с index.md',
        outputObsidian: 'Папка хранилища Obsidian',
        outputObsidianHint: 'obsidian/ — откройте папку как хранилище Obsidian',
        outputJson: 'Данные графа',
        outputJsonHint: 'graph.json',
        outputReport: 'Отчёт (исходный Markdown)',
        outputReportHint: 'GRAPH_REPORT.md',
        openFolder: 'Открыть папку',
        revealFailed: 'Не удалось открыть папку: {error}',
        copyPath: 'Скопировать путь к папке',
        copied: 'Скопировано',
        copyFailed: 'Не удалось скопировать путь.',
        settingsTitle: 'Настройки',
        settingsHint: 'Хранятся в DSH. Лимиты применяются при следующей сборке; автопересборка включается после сохранения.',
        settingsWatch: 'Автопересборка при изменении файлов',
        settingsMaxFiles: 'Максимум файлов',
        settingsMaxSymbols: 'Максимум символов',
        settingsClusterMode: 'Режим кластеров',
        clusterModeAuto: 'Авто',
        clusterModeCommunity: 'Сообщество',
        clusterModeDirectory: 'Папки',
        saveSettings: 'Сохранить настройки',
        savingSettings: 'Сохраняю…',
        settingsSaved: 'Настройки сохранены. Слежение применяется сразу.',
        settingsFailed: 'Не удалось сохранить настройки: {error}',
        watchOn: 'Автопересборка включена',
        watchOff: 'Автопересборка выключена',
        gitTitle: 'Git',
        gitBranch: 'Ветка',
        gitHead: 'HEAD',
        gitChanges: 'Незакоммиченные изменения',
        gitNoChanges: 'Рабочее дерево чистое.',
        gitUnavailable: 'Git недоступен для этого проекта.',
        gitRecentCommits: 'Последние коммиты',
        gitMore: 'ещё {n}',
        summarizeWithAi: 'Суммаризировать с ИИ',
        summarizing: 'Суммаризирую…',
        enrichFailed: 'Не удалось сгенерировать сводки: {error}',
        clusterSummary: 'AI-сводка',
        clusterSummaryBy: 'Сгенерировано {model}',
        heuristicNote: 'Graphify строит карту локально по текстовой структуре. Include, импорты, ссылки и упоминания извлекаются; связи вызовов выводятся по совпадению имён. Git-данные берутся из локальных команд git. «Суммаризировать с ИИ» — единственное действие, вызывающее модель; оно отправляет фрагменты кластеров модели по умолчанию. Проверяйте важные связи по исходникам. Пересборка заменяет graphify-out/.',
      },
    }

    const CSS = `
.gf-root { min-height: 100%; overflow: auto; background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); }
.gf-inner { max-width: 1240px; margin: 0 auto; padding: 20px 24px 36px; display: flex; flex-direction: column; gap: 14px; }
.gf-header { display: flex; align-items: flex-start; gap: 12px; flex-wrap: wrap; }
.gf-heading { display: flex; align-items: center; gap: 11px; min-width: 0; flex: 1 1 320px; }
.gf-logo { width: 34px; height: 34px; border-radius: 10px; display: inline-flex; align-items: center; justify-content: center; flex: 0 0 auto; background: color-mix(in srgb, var(--dsw-alias-brand-primary) 12%, transparent); color: var(--dsw-alias-brand-primary); }
.gf-title { margin: 0; font-size: 17px; font-weight: 600; line-height: 1.3; }
.gf-subtitle { margin: 2px 0 0; color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 1.45; }
.gf-header-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-left: auto; }
.gf-card { background: var(--dsw-alias-bg-layer-1); border: 1px solid var(--dsw-alias-border-l1); border-radius: 12px; min-width: 0; }
.gf-card-pad { padding: 14px; }
.gf-controls { display: flex; flex-wrap: wrap; align-items: flex-end; gap: 10px 12px; padding: 12px 14px; }
.gf-field { display: flex; flex-direction: column; gap: 5px; flex: 1 1 250px; min-width: 0; }
.gf-field-workspace { flex: 1 1 280px; }
.gf-field-path { flex: 1.2 1 300px; }
.gf-label { color: var(--dsw-alias-label-secondary); font-size: 11.5px; line-height: 1.3; }
.gf-input, .gf-select { height: 32px; width: 100%; box-sizing: border-box; padding: 0 9px; border-radius: 8px; border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); font: inherit; font-size: 12.5px; min-width: 0; }
.gf-input::placeholder { color: var(--dsw-alias-label-secondary); opacity: .85; }
.gf-input:focus, .gf-select:focus { border-color: var(--dsw-alias-brand-primary); outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 1px; }
.gf-input:disabled, .gf-select:disabled { opacity: .6; cursor: default; }
.gf-btn { display: inline-flex; align-items: center; justify-content: center; gap: 6px; height: 32px; padding: 0 12px; border-radius: 8px; border: 1px solid var(--dsw-alias-border-l1); background: transparent; color: var(--dsw-alias-label-primary); font: inherit; font-size: 12.5px; cursor: pointer; white-space: nowrap; }
.gf-btn:hover:not(:disabled) { border-color: var(--dsw-alias-border-l2); background: color-mix(in srgb, var(--dsw-alias-brand-primary) 8%, transparent); }
.gf-btn:disabled { opacity: .55; cursor: default; }
.gf-btn-primary { border-color: var(--dsw-alias-brand-primary); color: var(--dsw-alias-brand-primary); font-weight: 600; }
.gf-btn-small { height: 26px; padding: 0 8px; font-size: 11.5px; }
.gf-btn:focus-visible, .gf-linkbtn:focus-visible, .gf-segbtn:focus-visible, .gf-cluster-row:focus-visible, .gf-god-row:focus-visible, .gf-node-link:focus-visible, .gf-output:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; }
.gf-canvas:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: -2px; }
.gf-linkbtn { display: inline-flex; align-items: center; gap: 4px; border: 0; background: transparent; color: var(--dsw-alias-brand-primary); font: inherit; font-size: 12px; cursor: pointer; padding: 4px 2px; text-decoration: none; white-space: nowrap; }
.gf-linkbtn:hover { text-decoration: underline; }
.gf-banner { display: flex; align-items: flex-start; gap: 8px; padding: 8px 12px; border-radius: 8px; border: 1px solid var(--dsw-alias-state-error-primary); color: var(--dsw-alias-state-error-primary); font-size: 12px; line-height: 1.45; overflow-wrap: anywhere; }
.gf-banner-warn { border-color: var(--dsw-alias-state-warn-primary); color: var(--dsw-alias-state-warn-primary); }
.gf-kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 10px; }
.gf-kpi { display: flex; flex-direction: column; gap: 3px; padding: 11px 13px; border-radius: 12px; border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-1); min-width: 0; }
.gf-kpi-value { font-size: 21px; font-weight: 650; line-height: 1.2; font-variant-numeric: tabular-nums; letter-spacing: -0.01em; overflow-wrap: anywhere; }
.gf-kpi-label { color: var(--dsw-alias-label-secondary); font-size: 11.5px; line-height: 1.35; }
.gf-graph-card { overflow: hidden; }
.gf-graph-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 10px; padding: 10px 12px; border-bottom: 1px solid var(--dsw-alias-border-l1); }
.gf-search-wrap { display: flex; align-items: center; gap: 8px; flex: 1 1 220px; max-width: 380px; min-width: 170px; }
.gf-search { flex: 1 1 auto; height: 30px; }
.gf-search-count { flex: 0 0 auto; color: var(--dsw-alias-label-secondary); font-size: 11px; white-space: nowrap; }
.gf-seg { display: inline-flex; flex-wrap: wrap; gap: 2px; padding: 2px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; background: var(--dsw-alias-bg-base); }
.gf-segbtn { border: 0; background: transparent; color: var(--dsw-alias-label-secondary); border-radius: 6px; height: 24px; padding: 0 9px; font: inherit; font-size: 11.5px; cursor: pointer; white-space: nowrap; }
.gf-segbtn[aria-pressed="true"] { background: color-mix(in srgb, var(--dsw-alias-brand-primary) 13%, transparent); color: var(--dsw-alias-label-primary); font-weight: 600; }
.gf-graph-layout { display: grid; grid-template-columns: minmax(0, 1fr) 286px; min-height: 420px; }
.gf-canvas-wrap { position: relative; min-height: 420px; background: var(--dsw-alias-bg-base); }
.gf-canvas { display: block; width: 100%; height: 420px; cursor: grab; touch-action: none; }
.gf-canvas.gf-grabbing { cursor: grabbing; }
.gf-canvas.gf-pointing { cursor: pointer; }
.gf-empty-overlay { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; padding: 20px; text-align: center; color: var(--dsw-alias-label-secondary); font-size: 12.5px; pointer-events: none; }
.gf-empty-overlay .gf-btn { pointer-events: auto; }
.gf-node-panel { border-left: 1px solid var(--dsw-alias-border-l1); padding: 12px 13px; min-height: 0; max-height: 420px; overflow: auto; }
.gf-detail-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; }
.gf-detail-title { margin: 0; font-size: 14px; font-weight: 600; line-height: 1.35; overflow-wrap: anywhere; }
.gf-badges { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 6px; }
.gf-badge { display: inline-flex; align-items: center; gap: 4px; max-width: 100%; padding: 1px 6px; border-radius: 999px; background: color-mix(in srgb, var(--dsw-alias-brand-primary) 9%, transparent); color: var(--dsw-alias-label-secondary); font-size: 10.5px; line-height: 1.6; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.gf-dot { width: 9px; height: 9px; border-radius: 50%; flex: 0 0 auto; }
.gf-detail-path { margin: 8px 0 0; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 11px; line-height: 1.45; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
.gf-detail-summary { margin: 9px 0 0; font-size: 12.5px; line-height: 1.5; overflow-wrap: anywhere; }
.gf-detail-section { margin-top: 14px; }
.gf-detail-section-title { margin: 0 0 5px; font-size: 11px; font-weight: 700; letter-spacing: .05em; text-transform: uppercase; color: var(--dsw-alias-label-secondary); }
.gf-node-links { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 2px; }
.gf-node-link { display: flex; align-items: baseline; gap: 6px; width: 100%; border: 0; border-radius: 6px; background: transparent; color: var(--dsw-alias-label-primary); padding: 4px 5px; cursor: pointer; text-align: left; font: inherit; font-size: 12px; }
.gf-node-link:hover { background: color-mix(in srgb, var(--dsw-alias-brand-primary) 8%, transparent); }
.gf-node-link-label { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.gf-node-link-type { flex: 0 0 auto; color: var(--dsw-alias-label-secondary); font-size: 10.5px; white-space: nowrap; }
.gf-node-empty { color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 1.5; }
.gf-graph-foot { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 6px 12px; padding: 8px 12px; border-top: 1px solid var(--dsw-alias-border-l1); color: var(--dsw-alias-label-secondary); font-size: 11px; line-height: 1.45; }
.gf-columns { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 14px; align-items: start; }
.gf-section-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; margin-bottom: 8px; }
.gf-card-title { margin: 0; font-size: 13.5px; font-weight: 600; line-height: 1.35; }
.gf-hint { margin: 2px 0 0; color: var(--dsw-alias-label-secondary); font-size: 11.5px; line-height: 1.45; }
.gf-cluster-list { display: flex; flex-direction: column; gap: 2px; max-height: 320px; overflow: auto; }
.gf-cluster-row { display: flex; align-items: center; gap: 8px; width: 100%; min-height: 32px; padding: 4px 7px; border: 1px solid transparent; border-radius: 8px; background: transparent; color: var(--dsw-alias-label-primary); text-align: left; cursor: pointer; font: inherit; font-size: 12.5px; }
.gf-cluster-row:hover { background: color-mix(in srgb, var(--dsw-alias-brand-primary) 8%, transparent); }
.gf-cluster-row[aria-pressed="true"] { background: color-mix(in srgb, var(--dsw-alias-brand-primary) 12%, transparent); border-color: var(--dsw-alias-border-l2); }
.gf-cluster-row-all { padding-left: 24px; }
.gf-cluster-name { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.gf-cluster-meta { flex: 0 0 auto; color: var(--dsw-alias-label-secondary); font-size: 11px; white-space: nowrap; }
.gf-god-list { display: flex; flex-direction: column; gap: 2px; }
.gf-god-row { display: flex; align-items: center; gap: 8px; width: 100%; min-height: 30px; padding: 4px 6px; border: 0; border-radius: 7px; background: transparent; color: var(--dsw-alias-label-primary); text-align: left; cursor: pointer; font: inherit; font-size: 12.5px; }
.gf-god-row:hover { background: color-mix(in srgb, var(--dsw-alias-brand-primary) 8%, transparent); }
.gf-god-rank { flex: 0 0 auto; width: 17px; color: var(--dsw-alias-label-secondary); font-size: 10.5px; font-variant-numeric: tabular-nums; }
.gf-god-label { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.gf-god-meta { flex: 0 0 auto; color: var(--dsw-alias-label-secondary); font-size: 10.5px; white-space: nowrap; }
.gf-questions { list-style: none; margin: 8px 0 0; padding: 0; display: flex; flex-direction: column; gap: 5px; }
.gf-question { padding: 7px 9px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; background: var(--dsw-alias-bg-base); font-size: 12px; line-height: 1.45; color: var(--dsw-alias-label-primary); }
.gf-outputs { display: grid; grid-template-columns: repeat(auto-fit, minmax(185px, 1fr)); gap: 8px; }
.gf-output { display: flex; flex-direction: column; gap: 2px; width: 100%; padding: 9px 11px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 9px; background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); text-decoration: none; text-align: left; font: inherit; font-size: 12.5px; cursor: pointer; }
.gf-output:hover { background: color-mix(in srgb, var(--dsw-alias-brand-primary) 8%, transparent); border-color: var(--dsw-alias-border-l2); }
.gf-output-label { font-weight: 600; line-height: 1.35; }
.gf-output-hint { color: var(--dsw-alias-label-secondary); font-size: 11px; line-height: 1.4; overflow-wrap: anywhere; }
.gf-output-path { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-top: 10px; }
.gf-path { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 11.5px; line-height: 1.45; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
.gf-status-card { display: flex; align-items: flex-start; gap: 11px; padding: 18px; }
.gf-status-title { margin: 0; font-size: 14px; font-weight: 600; line-height: 1.35; }
.gf-status-body { margin: 4px 0 0; color: var(--dsw-alias-label-secondary); font-size: 12.5px; line-height: 1.5; max-width: 620px; }
.gf-empty-card { display: flex; flex-direction: column; align-items: flex-start; gap: 8px; padding: 24px 20px; }
.gf-empty-icon { width: 48px; height: 48px; border-radius: 14px; display: inline-flex; align-items: center; justify-content: center; background: color-mix(in srgb, var(--dsw-alias-brand-primary) 11%, transparent); color: var(--dsw-alias-brand-primary); }
.gf-empty-title { margin: 2px 0 0; font-size: 15px; font-weight: 600; line-height: 1.35; }
.gf-empty-body { margin: 0; color: var(--dsw-alias-label-secondary); font-size: 12.5px; line-height: 1.55; max-width: 660px; }
.gf-empty-hint { margin: 0; color: var(--dsw-alias-label-secondary); font-size: 11.5px; line-height: 1.45; }
.gf-footnote { margin: 0 2px; color: var(--dsw-alias-label-secondary); font-size: 11px; line-height: 1.5; }
.gf-settings-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 10px 12px; align-items: end; }
.gf-check { display: flex; align-items: center; gap: 8px; min-height: 32px; color: var(--dsw-alias-label-primary); font-size: 12.5px; cursor: pointer; user-select: none; }
.gf-check input { accent-color: var(--dsw-alias-brand-primary); margin: 0; flex: 0 0 auto; }
.gf-check input:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; }
.gf-settings-actions { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin-top: 10px; }
.gf-settings-message { color: var(--dsw-alias-state-success-primary); font-size: 11.5px; line-height: 1.45; }
.gf-git-grid { display: grid; grid-template-columns: minmax(0, 1.35fr) minmax(0, 1fr); gap: 18px; }
.gf-git-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 2px; }
.gf-git-file { display: flex; align-items: baseline; gap: 8px; width: 100%; border: 0; border-radius: 6px; background: transparent; color: var(--dsw-alias-label-primary); padding: 4px 5px; text-align: left; font: inherit; font-size: 12px; cursor: pointer; }
.gf-git-file:hover { background: color-mix(in srgb, var(--dsw-alias-brand-primary) 8%, transparent); }
.gf-git-file:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; }
.gf-git-file:disabled { cursor: default; opacity: 1; }
.gf-git-file:disabled:hover { background: transparent; }
.gf-git-status { flex: 0 0 auto; color: var(--dsw-alias-label-secondary); font-size: 10.5px; text-transform: uppercase; letter-spacing: .02em; }
.gf-git-path { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 11.5px; }
.gf-git-more { margin: 5px 0 0; color: var(--dsw-alias-label-secondary); font-size: 11px; }
.gf-commit { display: flex; flex-direction: column; gap: 1px; padding: 5px 0; border-bottom: 1px solid var(--dsw-alias-border-l1); }
.gf-commit:last-child { border-bottom: 0; }
.gf-commit-subject { font-size: 12px; line-height: 1.4; overflow-wrap: anywhere; }
.gf-commit-meta { color: var(--dsw-alias-label-secondary); font-size: 10.5px; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; overflow-wrap: anywhere; }
.gf-cluster-summary { margin-top: 10px; padding: 10px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 9px; background: var(--dsw-alias-bg-base); }
.gf-cluster-summary h3 { margin: 0 0 4px; font-size: 11px; font-weight: 700; letter-spacing: .05em; text-transform: uppercase; color: var(--dsw-alias-label-secondary); }
.gf-cluster-summary p { margin: 0; font-size: 12px; line-height: 1.5; overflow-wrap: anywhere; }
.gf-cluster-summary-by { display: block; margin-top: 4px; color: var(--dsw-alias-label-secondary); font-size: 10.5px; }
.gf-spinner { display: inline-block; width: 11px; height: 11px; border: 2px solid currentColor; border-right-color: transparent; border-radius: 50%; animation: gf-spin .8s linear infinite; flex: 0 0 auto; }
@keyframes gf-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .gf-spinner { animation: none; } }
@media (max-width: 1050px) { .gf-graph-layout { grid-template-columns: minmax(0, 1fr); } .gf-node-panel { border-left: 0; border-top: 1px solid var(--dsw-alias-border-l1); max-height: none; } .gf-canvas-wrap { min-height: 360px; } .gf-canvas { height: 360px; } }
@media (max-width: 860px) { .gf-columns { grid-template-columns: minmax(0, 1fr); } .gf-git-grid { grid-template-columns: minmax(0, 1fr); } .gf-inner { padding: 16px 14px 28px; } }
@media (max-width: 560px) { .gf-search-wrap { max-width: none; flex-basis: 100%; } .gf-header-actions { margin-left: 0; } }
`

    let activeLocale = 'en'
    let uiVersion = 0
    const rerenderListeners = new Set()

    function notify() {
      uiVersion += 1
      for (const listener of [...rerenderListeners]) {
        try { listener() } catch { /* a listener re-renders itself */ }
      }
    }

    function localeFrom(ctx) {
      try {
        const snapshot = typeof ctx.locale.getLocale === 'function' ? ctx.locale.getLocale() : ctx.locale.getSnapshot()
        const raw = snapshot !== null && typeof snapshot === 'object' ? (snapshot.active ?? snapshot.id ?? snapshot.locale) : snapshot
        return String(raw ?? 'en').toLowerCase().startsWith('ru') ? 'ru' : 'en'
      } catch {
        return 'en'
      }
    }

    function useUiVersion() {
      const [, setTick] = React.useState(0)
      React.useEffect(() => {
        const bump = () => setTick((value) => value + 1)
        rerenderListeners.add(bump)
        return () => { rerenderListeners.delete(bump) }
      }, [])
      return uiVersion
    }

    function t(key, vars) {
      let value = DICT[activeLocale]?.[key]
      if (value === undefined) value = DICT.en[key]
      if (value === undefined) return String(key)
      if (vars !== undefined && vars !== null) {
        value = value.replace(/\{(\w+)\}/g, (match, name) => (
          vars[name] !== undefined && vars[name] !== null ? String(vars[name]) : match
        ))
      }
      return value
    }

    function messageOf(error) {
      if (error !== null && typeof error === 'object' && typeof error.message === 'string') return error.message
      return String(error)
    }

    function formatDateTime(iso) {
      const date = new Date(iso)
      if (Number.isNaN(date.getTime())) return ''
      try {
        return date.toLocaleString(activeLocale === 'ru' ? 'ru-RU' : 'en-US', { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
      } catch {
        return date.toLocaleString()
      }
    }

    async function readJson(response) {
      let payload = null
      try { payload = await response.json() } catch { payload = null }
      if (!response.ok || payload === null || payload.ok !== true) {
        const message = payload !== null && typeof payload === 'object' && typeof payload.error === 'string' && payload.error.length > 0
          ? payload.error
          : 'HTTP ' + String(response.status)
        throw new Error(message)
      }
      return payload
    }

    async function apiGet(path) {
      const response = await fetch(API + path, { headers: { accept: 'application/json' }, cache: 'no-store' })
      return readJson(response)
    }

    async function apiPost(path, body) {
      const response = await fetch(API + path, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        cache: 'no-store',
        body: JSON.stringify(body),
      })
      return readJson(response)
    }

    function outputUrl(root, path) {
      return API + '/file?root=' + encodeURIComponent(root) + '&path=' + encodeURIComponent(path)
    }

    function passesType(node, filter) {
      if (filter === 'files') return node.type === 'file'
      if (filter === 'symbols') return node.type === 'symbol'
      if (filter === 'docs') return node.type === 'file' && node.category === 'doc'
      return true
    }

    function buildAdjacency(graph) {
      const map = new Map()
      for (const node of graph.nodes ?? []) map.set(node.id, [])
      for (const edge of graph.edges ?? []) {
        if (!map.has(edge.source) || !map.has(edge.target)) continue
        map.get(edge.source).push({ other: edge.target, type: edge.type, weight: edge.weight ?? 1, provenance: edge.provenance, direction: 'out' })
        map.get(edge.target).push({ other: edge.source, type: edge.type, weight: edge.weight ?? 1, provenance: edge.provenance, direction: 'in' })
      }
      return map
    }

    function computeMatches(graph, search, typeFilter, clusterFilter) {
      const query = String(search ?? '').trim().toLowerCase()
      if (query.length === 0) return null
      const terms = query.split(/\s+/).filter((term) => term.length > 0)
      const result = new Set()
      for (const node of graph.nodes ?? []) {
        if (!passesType(node, typeFilter)) continue
        if (clusterFilter !== null && node.cluster !== clusterFilter) continue
        const haystack = [node.label, node.path, node.summary].filter(Boolean).join(' ').toLowerCase()
        if (terms.every((term) => haystack.includes(term))) result.add(node.id)
      }
      return result
    }

    function GraphMark(size, active, cutout) {
      const children = [
        h('path', { key: 'edges', d: 'M7.3 7.4 12 11.7M16.8 7 12 11.7M12 11.7v6.1M7.8 18.6h8.4', fill: 'none', stroke: 'currentColor', strokeWidth: 1.45, strokeLinecap: 'round', opacity: active ? 0.9 : 0.6 }),
        h('circle', { key: 'a', cx: 6.3, cy: 6.7, r: 2.6, fill: 'currentColor', opacity: active ? 1 : 0.72 }),
        h('circle', { key: 'b', cx: 17.4, cy: 6.2, r: 2.4, fill: 'currentColor', opacity: active ? 1 : 0.72 }),
        h('circle', { key: 'c', cx: 12, cy: 12, r: 2.7, fill: 'currentColor', opacity: active ? 1 : 0.72 }),
        h('circle', { key: 'd', cx: 7.3, cy: 18.8, r: 2.4, fill: 'currentColor', opacity: active ? 1 : 0.72 }),
        h('circle', { key: 'e', cx: 16.7, cy: 18.8, r: 2.4, fill: 'currentColor', opacity: active ? 1 : 0.72 }),
      ]
      if (cutout) children.push(h('circle', { key: 'cut', cx: 12, cy: 12, r: 1.2, fill: cutout }))
      return h('svg', { width: size, height: size, viewBox: '0 0 24 24', 'aria-hidden': true, style: { display: 'block' } }, children)
    }

    function PanelIcon(props) {
      const size = props !== null && props !== undefined && Number.isFinite(props.size) ? props.size : 20
      const active = props !== null && props !== undefined && props.active === true
      return GraphMark(size, active, null)
    }

    const GraphCanvas = React.forwardRef(function GraphCanvas(props, ref) {
      const { graph, selectedId, onSelect, matches, typeFilter, clusterFilter, redrawKey, focusRequest, onResetFilters } = props
      const canvasRef = React.useRef(null)
      const wrapRef = React.useRef(null)
      const viewRef = React.useRef({ x: 0, y: 0, k: 1, w: 0, h: 0, ready: false })
      const dragRef = React.useRef(null)
      const drawRef = React.useRef(() => {})
      const fitRef = React.useRef(() => {})
      const zoomRef = React.useRef(() => {})
      const focusNodeRef = React.useRef(() => {})
      const lastFocusRef = React.useRef(null)
      const nodeById = React.useMemo(() => new Map((graph.nodes ?? []).map((node) => [node.id, node])), [graph])
      const clusterById = React.useMemo(() => new Map((graph.clusters ?? []).map((cluster) => [cluster.id, cluster])), [graph])
      const adjacency = React.useMemo(() => buildAdjacency(graph), [graph])
      const visibleNodes = React.useMemo(
        () => (graph.nodes ?? []).filter((node) => passesType(node, typeFilter) && (clusterFilter === null || node.cluster === clusterFilter)),
        [graph, typeFilter, clusterFilter],
      )
      const visibleIds = React.useMemo(() => new Set(visibleNodes.map((node) => node.id)), [visibleNodes])

      function themeColors() {
        const canvas = canvasRef.current
        const style = canvas === null ? null : getComputedStyle(canvas)
        const get = (name, fallback) => {
          if (style === null) return fallback
          const value = style.getPropertyValue(name).trim()
          return value.length > 0 ? value : fallback
        }
        return {
          bg: get('--dsw-alias-bg-base', '#ffffff'),
          text: get('--dsw-alias-label-primary', '#18202b'),
          muted: get('--dsw-alias-label-secondary', '#657084'),
          border: get('--dsw-alias-border-l2', '#c2ccd9'),
          accent: get('--dsw-alias-brand-primary', '#315fd8'),
          font: style === null ? 'system-ui, sans-serif' : style.fontFamily,
        }
      }

      function clusterColor(node) {
        const cluster = clusterById.get(node.cluster)
        return cluster !== undefined && typeof cluster.color === 'string' ? cluster.color : '#7f8c8d'
      }

      function nodeRadius(node) {
        const connections = Math.max(0, Number(node.connections) || 0)
        const base = node.type === 'file'
          ? 4.6 + Math.min(6.2, Math.sqrt(connections) * 0.75)
          : 2.3 + Math.min(4.1, Math.sqrt(connections) * 0.5)
        return base * Math.max(0.65, Math.min(1.5, viewRef.current.k * 0.75 + 0.3))
      }

      function screenPosition(node) {
        const view = viewRef.current
        return { x: node.x * view.k + view.x, y: node.y * view.k + view.y }
      }

      function nodeAt(x, y) {
        let best = null
        let bestDistance = Infinity
        for (const node of visibleNodes) {
          const point = screenPosition(node)
          const radius = nodeRadius(node) + 4
          const dx = x - point.x
          const dy = y - point.y
          if (Math.abs(dx) > radius || Math.abs(dy) > radius) continue
          const distance = Math.sqrt(dx * dx + dy * dy)
          if (distance > radius) continue
          const priority = node.type === 'symbol' ? -0.25 : 0
          if (distance + priority < bestDistance) {
            best = node
            bestDistance = distance + priority
          }
        }
        return best
      }

      function roundedRect(ctx, x, y, width, height, radius) {
        const r = Math.min(radius, width / 2, height / 2)
        ctx.beginPath()
        ctx.moveTo(x + r, y)
        ctx.lineTo(x + width - r, y)
        ctx.quadraticCurveTo(x + width, y, x + width, y + r)
        ctx.lineTo(x + width, y + height - r)
        ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height)
        ctx.lineTo(x + r, y + height)
        ctx.quadraticCurveTo(x, y + height, x, y + height - r)
        ctx.lineTo(x, y + r)
        ctx.quadraticCurveTo(x, y, x + r, y)
        ctx.closePath()
      }

      function fit() {
        const view = viewRef.current
        if (view.w === 0 || view.h === 0) return
        if (visibleNodes.length === 0) {
          draw()
          return
        }
        let minX = Infinity
        let minY = Infinity
        let maxX = -Infinity
        let maxY = -Infinity
        for (const node of visibleNodes) {
          if (node.x < minX) minX = node.x
          if (node.y < minY) minY = node.y
          if (node.x > maxX) maxX = node.x
          if (node.y > maxY) maxY = node.y
        }
        const spanX = Math.max(1, maxX - minX)
        const spanY = Math.max(1, maxY - minY)
        const padding = Math.min(70, Math.max(26, Math.min(view.w, view.h) * 0.09))
        const k = Math.max(0.04, Math.min(2.2, Math.min((view.w - padding * 2) / spanX, (view.h - padding * 2) / spanY)))
        view.k = k
        view.x = view.w / 2 - (minX + maxX) / 2 * k
        view.y = view.h / 2 - (minY + maxY) / 2 * k
        draw()
      }

      function focusNodeInternal(id) {
        const node = id === null || id === undefined ? undefined : nodeById.get(id)
        const view = viewRef.current
        if (node === undefined || view.w === 0 || view.h === 0) return
        view.k = Math.max(view.k, 0.85)
        view.x = view.w / 2 - node.x * view.k
        view.y = view.h / 2 - node.y * view.k
        draw()
      }

      function zoomAt(x, y, factor) {
        const view = viewRef.current
        const nextK = Math.max(0.03, Math.min(14, view.k * factor))
        if (nextK === view.k) return
        const worldX = (x - view.x) / view.k
        const worldY = (y - view.y) / view.k
        view.k = nextK
        view.x = x - worldX * nextK
        view.y = y - worldY * nextK
        draw()
      }

      function draw() {
        const canvas = canvasRef.current
        if (canvas === null) return
        const ctx = canvas.getContext('2d')
        const view = viewRef.current
        if (ctx === null || view.w === 0 || view.h === 0) return
        const dpr = canvas._gfDpr || 1
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
        ctx.clearRect(0, 0, view.w, view.h)
        const colors = themeColors()
        if (visibleNodes.length === 0) return
        const selected = selectedId === null ? null : nodeById.get(selectedId)
        const neighbors = new Set()
        if (selected !== undefined && selected !== null) {
          for (const link of adjacency.get(selected.id) ?? []) neighbors.add(link.other)
        }
        const searchActive = matches !== null
        const matchSet = matches !== null ? matches : null

        for (const edge of graph.edges ?? []) {
          if (!visibleIds.has(edge.source) || !visibleIds.has(edge.target)) continue
          const incident = selected !== undefined && selected !== null && (edge.source === selected.id || edge.target === selected.id)
          if (edge.type === 'contains' && !incident) continue
          const source = nodeById.get(edge.source)
          const target = nodeById.get(edge.target)
          if (source === undefined || target === undefined) continue
          const a = screenPosition(source)
          const b = screenPosition(target)
          let alpha
          if (selected !== undefined && selected !== null) alpha = incident ? 0.9 : 0.05
          else if (searchActive) alpha = (matchSet.has(edge.source) && matchSet.has(edge.target)) ? 0.55 : 0.1
          else alpha = edge.type === 'calls' ? 0.26 : edge.type === 'contains' ? 0.2 : 0.38
          ctx.globalAlpha = alpha
          ctx.strokeStyle = incident ? colors.accent : colors.muted
          ctx.lineWidth = incident ? Math.max(1.2, Math.min(2.6, 0.7 + (edge.weight ?? 1) * 0.2)) : 0.8
          ctx.setLineDash(edge.type === 'contains' ? [3, 3] : [])
          ctx.beginPath()
          ctx.moveTo(a.x, a.y)
          ctx.lineTo(b.x, b.y)
          ctx.stroke()
        }
        ctx.setLineDash([])

        for (const node of visibleNodes) {
          const point = screenPosition(node)
          const radius = nodeRadius(node)
          if (point.x < -radius - 10 || point.y < -radius - 10 || point.x > view.w + radius + 10 || point.y > view.h + radius + 10) continue
          let alpha = 1
          if (selected !== undefined && selected !== null && node.id !== selected.id && !neighbors.has(node.id)) alpha = 0.25
          else if ((selected === undefined || selected === null) && searchActive && !matchSet.has(node.id)) alpha = 0.18
          ctx.globalAlpha = alpha
          ctx.beginPath()
          ctx.arc(point.x, point.y, radius, 0, Math.PI * 2)
          ctx.fillStyle = clusterColor(node)
          ctx.fill()
          if (node.type === 'file') {
            ctx.globalAlpha = Math.min(1, alpha)
            ctx.strokeStyle = colors.bg
            ctx.lineWidth = 1
            ctx.stroke()
          }
          if (searchActive && matchSet.has(node.id)) {
            ctx.globalAlpha = 1
            ctx.beginPath()
            ctx.arc(point.x, point.y, radius + 3, 0, Math.PI * 2)
            ctx.strokeStyle = colors.accent
            ctx.lineWidth = 1.4
            ctx.stroke()
          }
          if (node.id === selectedId) {
            ctx.globalAlpha = 1
            ctx.beginPath()
            ctx.arc(point.x, point.y, radius + 3.6, 0, Math.PI * 2)
            ctx.strokeStyle = colors.accent
            ctx.lineWidth = 2
            ctx.stroke()
          }
        }
        ctx.globalAlpha = 1

        const candidates = visibleNodes.slice().sort((left, right) => {
          const leftFocus = left.id === selectedId ? 2 : (searchActive && matchSet.has(left.id) ? 1 : 0)
          const rightFocus = right.id === selectedId ? 2 : (searchActive && matchSet.has(right.id) ? 1 : 0)
          if (leftFocus !== rightFocus) return rightFocus - leftFocus
          return (right.connections ?? 0) - (left.connections ?? 0) || left.label.localeCompare(right.label)
        })
        const font = '600 10.5px ' + colors.font
        ctx.font = font
        ctx.textBaseline = 'middle'
        const labels = []
        const occupied = []
        for (const node of candidates) {
          const point = screenPosition(node)
          const radius = nodeRadius(node)
          if (point.x < -40 || point.y < -20 || point.x > view.w + 40 || point.y > view.h + 20) continue
          const isSelected = node.id === selectedId
          const isMatch = searchActive && matchSet.has(node.id)
          if (!isSelected && !isMatch) {
            if (node.type === 'file') {
              if ((node.connections ?? 0) < 8 || view.k < 0.2) continue
            } else if ((node.connections ?? 0) < 10 || view.k < 0.6) continue
            if (labels.length >= 34) continue
          }
          let text = String(node.label ?? '')
          if (text.length > 38) text = text.slice(0, 37) + '…'
          if (text.length === 0) continue
          const width = ctx.measureText(text).width
          const rect = { x: point.x + radius + 4, y: point.y - 8, w: width + 8, h: 16 }
          if (rect.x + rect.w > view.w - 4 || rect.y < 2 || rect.y + rect.h > view.h - 2) {
            if (!isSelected && !isMatch) continue
            rect.x = Math.max(4, Math.min(view.w - rect.w - 4, point.x - radius - 4 - rect.w))
          }
          if (!isSelected && !isMatch) {
            let overlap = false
            for (const used of occupied) {
              if (rect.x < used.x + used.w + 3 && rect.x + rect.w + 3 > used.x && rect.y < used.y + used.h + 2 && rect.y + rect.h + 2 > used.y) {
                overlap = true
                break
              }
            }
            if (overlap) continue
          }
          occupied.push(rect)
          labels.push({ text, rect, match: isMatch })
        }
        for (const label of labels) {
          ctx.globalAlpha = 1
          ctx.fillStyle = colors.bg
          roundedRect(ctx, label.rect.x, label.rect.y, label.rect.w, label.rect.h, 5)
          ctx.fill()
          if (label.match) {
            ctx.strokeStyle = colors.accent
            ctx.lineWidth = 1
            ctx.stroke()
          }
          ctx.fillStyle = colors.text
          ctx.font = font
          ctx.fillText(label.text, label.rect.x + 4, label.rect.y + label.rect.h / 2 + 0.5)
        }
      }

      drawRef.current = draw
      fitRef.current = fit
      zoomRef.current = zoomAt
      focusNodeRef.current = focusNodeInternal
      React.useImperativeHandle(ref, () => ({
        fit: () => fitRef.current(),
        focusNode: (id) => focusNodeRef.current(id),
      }), [])

      function localPoint(event) {
        const canvas = canvasRef.current
        if (canvas === null) return { x: 0, y: 0 }
        const rect = canvas.getBoundingClientRect()
        return { x: event.clientX - rect.left, y: event.clientY - rect.top }
      }

      function onPointerDown(event) {
        if (event.pointerType === 'mouse' && event.button !== 0) return
        const canvas = canvasRef.current
        if (canvas === null) return
        const point = localPoint(event)
        const node = nodeAt(point.x, point.y)
        const view = viewRef.current
        dragRef.current = {
          pointerId: event.pointerId,
          nodeId: node !== null ? node.id : null,
          startX: point.x,
          startY: point.y,
          moved: false,
          panX: view.x,
          panY: view.y,
        }
        try { canvas.setPointerCapture(event.pointerId) } catch { /* capture is optional */ }
        if (node === null) canvas.classList.add('gf-grabbing')
      }

      function onPointerMove(event) {
        const canvas = canvasRef.current
        if (canvas === null) return
        const drag = dragRef.current
        const point = localPoint(event)
        if (drag !== null && drag.pointerId === event.pointerId) {
          const dx = point.x - drag.startX
          const dy = point.y - drag.startY
          if (Math.abs(dx) + Math.abs(dy) > 3) drag.moved = true
          if (drag.nodeId === null && drag.moved) {
            const view = viewRef.current
            view.x = drag.panX + dx
            view.y = drag.panY + dy
            draw()
          }
          return
        }
        const node = nodeAt(point.x, point.y)
        canvas.classList.toggle('gf-pointing', node !== null)
      }

      function endPointer(event) {
        const canvas = canvasRef.current
        const drag = dragRef.current
        if (canvas === null || drag === null || drag.pointerId !== event.pointerId) return
        if (!drag.moved) {
          if (drag.nodeId !== null) onSelect(drag.nodeId)
          else onSelect(null)
        }
        dragRef.current = null
        canvas.classList.remove('gf-grabbing')
        try { canvas.releasePointerCapture(event.pointerId) } catch { /* already released */ }
      }

      function onPointerLeave() {
        if (dragRef.current === null) {
          const canvas = canvasRef.current
          if (canvas !== null) canvas.classList.remove('gf-pointing')
        }
      }

      function onKeyDown(event) {
        if (event.key === 'ArrowRight' || event.key === 'ArrowDown' || event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
          const ordered = visibleNodes.slice().sort((left, right) => (right.connections ?? 0) - (left.connections ?? 0) || left.label.localeCompare(right.label))
          if (ordered.length > 0) {
            const current = ordered.findIndex((node) => node.id === selectedId)
            const forward = event.key === 'ArrowRight' || event.key === 'ArrowDown'
            const index = current < 0
              ? (forward ? 0 : ordered.length - 1)
              : (current + (forward ? 1 : -1) + ordered.length) % ordered.length
            const next = ordered[index]
            if (next !== undefined) {
              onSelect(next.id)
              focusNodeInternal(next.id)
            }
          }
          event.preventDefault()
        } else if (event.key === 'Escape') {
          onSelect(null)
          event.preventDefault()
        } else if (event.key === '0') {
          fit()
          event.preventDefault()
        } else if (event.key === '+' || event.key === '=') {
          zoomAt(viewRef.current.w / 2, viewRef.current.h / 2, 1.2)
          event.preventDefault()
        } else if (event.key === '-') {
          zoomAt(viewRef.current.w / 2, viewRef.current.h / 2, 1 / 1.2)
          event.preventDefault()
        }
      }

      React.useEffect(() => {
        const canvas = canvasRef.current
        const wrap = wrapRef.current
        if (canvas === null || wrap === null) return undefined
        function resize() {
          const rect = wrap.getBoundingClientRect()
          const width = Math.max(1, Math.round(rect.width))
          const height = Math.max(1, Math.round(rect.height))
          const view = viewRef.current
          const previousCenter = view.ready && view.k > 0 ? { x: (view.w / 2 - view.x) / view.k, y: (view.h / 2 - view.y) / view.k } : null
          const dpr = Math.max(1, Math.min(3, window.devicePixelRatio || 1))
          canvas.width = Math.round(width * dpr)
          canvas.height = Math.round(height * dpr)
          canvas._gfDpr = dpr
          view.w = width
          view.h = height
          if (previousCenter !== null) {
            view.x = width / 2 - previousCenter.x * view.k
            view.y = height / 2 - previousCenter.y * view.k
          }
          if (!view.ready) {
            view.ready = true
            fitRef.current()
          } else {
            drawRef.current()
          }
        }
        resize()
        let observer = null
        if (typeof ResizeObserver === 'function') {
          observer = new ResizeObserver(resize)
          observer.observe(wrap)
        } else {
          window.addEventListener('resize', resize)
        }
        return () => {
          if (observer !== null) observer.disconnect()
          else window.removeEventListener('resize', resize)
        }
      }, [])

      React.useEffect(() => {
        const canvas = canvasRef.current
        if (canvas === null) return undefined
        function onWheel(event) {
          event.preventDefault()
          const rect = canvas.getBoundingClientRect()
          const x = event.clientX - rect.left
          const y = event.clientY - rect.top
          zoomRef.current(x, y, Math.exp(-event.deltaY * 0.0015))
        }
        canvas.addEventListener('wheel', onWheel, { passive: false })
        return () => canvas.removeEventListener('wheel', onWheel)
      }, [])

      React.useEffect(() => {
        const frame = requestAnimationFrame(() => {
          const request = focusRequest
          if (request !== null && request !== undefined && request !== lastFocusRef.current) {
            lastFocusRef.current = request
            focusNodeRef.current(request.id)
          } else {
            fitRef.current()
          }
        })
        return () => cancelAnimationFrame(frame)
      }, [graph, typeFilter, clusterFilter, focusRequest])

      React.useEffect(() => {
        drawRef.current()
      }, [graph, selectedId, matches, typeFilter, clusterFilter, redrawKey])

      return h('div', { className: 'gf-canvas-wrap', ref: wrapRef },
        h('canvas', {
          ref: canvasRef,
          className: 'gf-canvas',
          tabIndex: 0,
          role: 'img',
          'aria-label': t('graphCanvasAria'),
          onPointerDown,
          onPointerMove,
          onPointerUp: endPointer,
          onPointerCancel: endPointer,
          onPointerLeave,
          onKeyDown,
        }),
        visibleNodes.length === 0
          ? h('div', { className: 'gf-empty-overlay' },
            h('span', null, t('noMatchingNodes')),
            h('button', { type: 'button', className: 'gf-btn gf-btn-small', onClick: onResetFilters }, t('resetFilters')))
          : null)
    })

    function GraphifyPanel() {
      const uiTick = useUiVersion()
      const [workspaces, setWorkspaces] = React.useState([])
      const [root, setRoot] = React.useState('')
      const [input, setInput] = React.useState('')
      const [data, setData] = React.useState(null)
      const [phase, setPhase] = React.useState('loading')
      const [busy, setBusy] = React.useState(false)
      const [error, setError] = React.useState('')
      const [search, setSearch] = React.useState('')
      const [typeFilter, setTypeFilter] = React.useState('all')
      const [clusterFilter, setClusterFilter] = React.useState(null)
      const [selectedId, setSelectedId] = React.useState(null)
      const [focusRequest, setFocusRequest] = React.useState(null)
      const [copiedPath, setCopiedPath] = React.useState(false)
      const [settings, setSettings] = React.useState(null)
      const [settingsForm, setSettingsForm] = React.useState(null)
      const [settingsBusy, setSettingsBusy] = React.useState(false)
      const [settingsMessage, setSettingsMessage] = React.useState('')
      const [enrichBusy, setEnrichBusy] = React.useState(false)
      const graphRef = React.useRef(null)
      const requestRef = React.useRef(0)

      function formFromSettings(value) {
        const source = value !== null && typeof value === 'object' ? value : {}
        return {
          watch: source.watch === true,
          maxFiles: String(source.maxFiles ?? 1500),
          maxSymbols: String(source.maxSymbols ?? 2200),
          clusterMode: typeof source.clusterMode === 'string' ? source.clusterMode : 'auto',
        }
      }

      function applyPayload(payload) {
        const resolved = payload !== null && typeof payload === 'object' && typeof payload.root === 'string' ? payload.root : ''
        if (resolved.length > 0) {
          setRoot(resolved)
          setInput(resolved)
        }
        setData(payload)
        setPhase('ready')
        setError('')
      }

      async function loadRoot(candidate) {
        const value = String(candidate ?? '').trim()
        if (value.length === 0) return
        const ticket = requestRef.current + 1
        requestRef.current = ticket
        setPhase('loading')
        setError('')
        setData(null)
        setSelectedId(null)
        setFocusRequest(null)
        setClusterFilter(null)
        setSearch('')
        setTypeFilter('all')
        try {
          const payload = await apiGet('/state?root=' + encodeURIComponent(value))
          if (requestRef.current !== ticket) return
          applyPayload(payload)
        } catch (caught) {
          if (requestRef.current !== ticket) return
          setPhase('error')
          setError(t('loadFailed', { error: messageOf(caught) }))
        }
      }

      function openRoot(candidate) {
        if (busy || phase === 'loading') return
        const value = String(candidate ?? '').trim()
        if (value.length === 0) return
        setRoot(value)
        setInput(value)
        loadRoot(value)
      }

      React.useEffect(() => {
        let cancelled = false
        const ticket = requestRef.current + 1
        requestRef.current = ticket
        async function boot() {
          try {
            const info = await apiGet('/workspaces')
            if (cancelled || requestRef.current !== ticket) return
            const list = Array.isArray(info.workspaces) ? info.workspaces.filter((item) => item !== null && typeof item === 'object' && typeof item.path === 'string') : []
            setWorkspaces(list)
            let loadedSettings = info.settings !== null && typeof info.settings === 'object' ? info.settings : null
            if (loadedSettings === null) {
              try {
                const settingsPayload = await apiGet('/settings')
                loadedSettings = settingsPayload.settings !== null && typeof settingsPayload.settings === 'object' ? settingsPayload.settings : null
              } catch {
                loadedSettings = null
              }
            }
            if (cancelled || requestRef.current !== ticket) return
            if (loadedSettings !== null) {
              setSettings(loadedSettings)
              setSettingsForm(formFromSettings(loadedSettings))
            }
            const candidates = []
            for (const value of [info.lastRoot, info.defaultRoot, ...list.map((item) => item.path), info.cwd]) {
              if (typeof value === 'string' && value.length > 0 && !candidates.includes(value)) candidates.push(value)
            }
            let lastError = null
            for (const candidate of candidates) {
              try {
                const payload = await apiGet('/state?root=' + encodeURIComponent(candidate))
                if (cancelled || requestRef.current !== ticket) return
                applyPayload(payload)
                return
              } catch (caught) {
                lastError = caught
              }
            }
            if (!cancelled && requestRef.current === ticket) {
              setPhase('error')
              setError(t('loadFailed', { error: messageOf(lastError ?? 'no workspace') }))
            }
          } catch (caught) {
            if (!cancelled && requestRef.current === ticket) {
              setPhase('error')
              setError(t('loadFailed', { error: messageOf(caught) }))
            }
          }
        }
        boot()
        return () => {
          cancelled = true
          requestRef.current += 1
        }
      }, [])

      async function buildGraph() {
        if (busy || root.trim().length === 0) return
        setBusy(true)
        setError('')
        try {
          const payload = await apiPost('/build', { root })
          applyPayload(payload)
          setSelectedId(null)
          setFocusRequest(null)
          setClusterFilter(null)
          setSearch('')
          setTypeFilter('all')
        } catch (caught) {
          setError(t('buildFailed', { error: messageOf(caught) }))
        } finally {
          setBusy(false)
        }
      }

      async function saveSettings() {
        if (settingsBusy || settingsForm === null) return
        setSettingsBusy(true)
        setSettingsMessage('')
        setError('')
        try {
          const payload = await apiPost('/settings', {
            watch: settingsForm.watch === true,
            maxFiles: Number(settingsForm.maxFiles),
            maxSymbols: Number(settingsForm.maxSymbols),
            clusterMode: settingsForm.clusterMode,
          })
          setSettings(payload.settings)
          setSettingsForm(formFromSettings(payload.settings))
          setSettingsMessage(t('settingsSaved'))
        } catch (caught) {
          setError(t('settingsFailed', { error: messageOf(caught) }))
        } finally {
          setSettingsBusy(false)
        }
      }

      const graph = data !== null && data.generated === true && data.graph !== null && typeof data.graph === 'object' ? data.graph : null
      const clusters = React.useMemo(() => (graph !== null && Array.isArray(graph.clusters) ? graph.clusters : []), [graph])
      const godNodes = React.useMemo(() => (graph !== null && Array.isArray(graph.godNodes) ? graph.godNodes : []), [graph])
      const adjacency = React.useMemo(() => (graph !== null ? buildAdjacency(graph) : null), [graph])
      const matches = React.useMemo(() => (graph !== null ? computeMatches(graph, search, typeFilter, clusterFilter) : null), [graph, search, typeFilter, clusterFilter])
      const selectedNode = React.useMemo(() => {
        if (graph === null || selectedId === null) return null
        return (graph.nodes ?? []).find((node) => node.id === selectedId) ?? null
      }, [graph, selectedId])

      React.useEffect(() => {
        if (selectedId === null) return
        if (selectedNode === null || !passesType(selectedNode, typeFilter) || (clusterFilter !== null && selectedNode.cluster !== clusterFilter)) {
          setSelectedId(null)
        }
      }, [selectedNode, selectedId, typeFilter, clusterFilter])

      React.useEffect(() => {
        if (settings === null || settings.watch !== true || data === null || data.generated !== true || root.length === 0) return undefined
        let cancelled = false
        let inflight = false
        const refresh = async () => {
          if (inflight || document.visibilityState !== 'visible') return
          inflight = true
          try {
            const payload = await apiGet('/state?root=' + encodeURIComponent(root))
            if (cancelled) return
            setData((previous) => {
              if (payload === null || payload.generated !== true) return previous
              const previousAt = previous !== null && previous.graph !== null ? previous.graph.stats?.generatedAt : ''
              const nextAt = payload.graph !== null ? payload.graph.stats?.generatedAt : ''
              return previousAt === nextAt ? previous : payload
            })
          } catch {
            /* A transient poll failure leaves the current graph on screen. */
          } finally {
            inflight = false
          }
        }
        const timer = setInterval(refresh, 5000)
        return () => {
          cancelled = true
          clearInterval(timer)
        }
      }, [settings, data, root])

      React.useEffect(() => {
        if (clusterFilter !== null && graph !== null && !clusters.some((cluster) => cluster.id === clusterFilter)) {
          setClusterFilter(null)
        }
      }, [graph, clusters, clusterFilter])

      function selectNode(id, reveal) {
        if (graph === null || typeof id !== 'string' || id.length === 0) {
          setSelectedId(null)
          setFocusRequest(null)
          return
        }
        const node = (graph.nodes ?? []).find((item) => item.id === id)
        if (node === undefined) {
          setSelectedId(null)
          setFocusRequest(null)
          return
        }
        if (reveal === true) {
          if (clusterFilter !== null && node.cluster !== clusterFilter) setClusterFilter(null)
          if (typeFilter !== 'all' && !passesType(node, typeFilter)) setTypeFilter('all')
          setFocusRequest({ id, token: Date.now() })
        }
        setSelectedId(id)
      }

      function toggleCluster(id) {
        const next = clusterFilter === id ? null : id
        setClusterFilter(next)
        if (selectedNode !== null && next !== null && selectedNode.cluster !== next) setSelectedId(null)
      }

      function clearSearch() {
        setSearch('')
      }

      async function copyOutputPath() {
        const value = data !== null && typeof data.outputDir === 'string' && data.outputDir.length > 0
          ? data.outputDir
          : (root.trim().length > 0 ? root.replace(/[\\/]+$/, '') + '/graphify-out' : '')
        if (value.length === 0) return
        try {
          if (navigator.clipboard === undefined) throw new Error('clipboard is unavailable')
          await navigator.clipboard.writeText(value)
          setError('')
          setCopiedPath(true)
          setTimeout(() => setCopiedPath(false), 1500)
        } catch {
          setError(t('copyFailed'))
        }
      }

      function shell(...children) {
        return h('div', { className: 'gf-root' },
          h('style', null, CSS),
          h('div', { className: 'gf-inner' }, ...children))
      }

      const effectiveRoot = data !== null && typeof data.root === 'string' && data.root.length > 0 ? data.root : root

      async function openFolder(target) {
        if (effectiveRoot.length === 0) return
        try {
          await apiPost('/reveal', { root: effectiveRoot, target })
          setError('')
        } catch (caught) {
          setError(t('revealFailed', { error: messageOf(caught) }))
        }
      }

      async function enrichClusters() {
        if (enrichBusy || busy || effectiveRoot.length === 0 || data === null || data.generated !== true) return
        setEnrichBusy(true)
        setError('')
        try {
          const payload = await apiPost('/enrich', { root: effectiveRoot, limit: 3 })
          applyPayload(payload)
        } catch (caught) {
          setError(t('enrichFailed', { error: messageOf(caught) }))
        } finally {
          setEnrichBusy(false)
        }
      }

      const header = h('header', { className: 'gf-header' },
        h('div', { className: 'gf-heading' },
          h('span', { className: 'gf-logo', 'aria-hidden': true }, GraphMark(22, true, null)),
          h('div', { style: { minWidth: 0 } },
            h('h1', { className: 'gf-title' }, t('title')),
            h('p', { className: 'gf-subtitle' }, graph !== null && graph.stats !== undefined
              ? t('updatedAt', { time: formatDateTime(graph.stats.generatedAt) })
              : t('subtitle')))),
        graph !== null
          ? h('div', { className: 'gf-header-actions' },
            h('button', {
              type: 'button',
              className: 'gf-btn gf-btn-primary',
              onClick: buildGraph,
              disabled: busy || phase === 'loading',
            }, busy ? h('span', { className: 'gf-spinner', 'aria-hidden': true }) : GraphMark(15, true, null), busy ? t('building') : t('rebuild')))
          : null)

      const workspaceOptions = []
      const seenWorkspaces = new Set()
      if (root.length === 0) workspaceOptions.push(h('option', { key: '__placeholder', value: '' }, t('choosePath')))
      for (const workspace of workspaces) {
        if (workspace === null || typeof workspace !== 'object' || typeof workspace.path !== 'string' || seenWorkspaces.has(workspace.path)) continue
        seenWorkspaces.add(workspace.path)
        workspaceOptions.push(h('option', { key: workspace.path, value: workspace.path }, workspace.title + ' — ' + workspace.path))
      }
      if (root.length > 0 && !seenWorkspaces.has(root)) {
        workspaceOptions.push(h('option', { key: root, value: root }, root))
      }
      if (workspaceOptions.length === 0) workspaceOptions.push(h('option', { key: 'none', value: '' }, t('choosePath')))

      const controlsDisabled = busy || phase === 'loading'
      const controls = h('section', { className: 'gf-card gf-controls' },
        h('label', { className: 'gf-field gf-field-workspace' },
          h('span', { className: 'gf-label' }, t('workspace')),
          h('select', {
            className: 'gf-select',
            value: root,
            disabled: controlsDisabled,
            onChange: (event) => { openRoot(event.target.value) },
          }, workspaceOptions)),
        h('label', { className: 'gf-field gf-field-path' },
          h('span', { className: 'gf-label' }, t('projectPath')),
          h('input', {
            className: 'gf-input',
            value: input,
            disabled: busy,
            spellCheck: false,
            placeholder: t('pathPlaceholder'),
            onChange: (event) => { setInput(event.target.value) },
            onKeyDown: (event) => {
              if (event.key === 'Enter') {
                event.preventDefault()
                openRoot(input)
              }
            },
          })),
        h('button', {
          type: 'button',
          className: 'gf-btn',
          disabled: controlsDisabled || input.trim().length === 0,
          onClick: () => { openRoot(input) },
        }, t('open')))

      const banner = error.length > 0 ? h('div', { className: 'gf-banner', role: 'alert' }, error) : null
      const settingsCard = settingsForm === null ? null : h('section', { className: 'gf-card gf-card-pad' },
        h('div', { className: 'gf-section-head' },
          h('div', null,
            h('h2', { className: 'gf-card-title' }, t('settingsTitle')),
            h('p', { className: 'gf-hint' }, t('settingsHint'))),
          h('span', { className: 'gf-hint' }, settings !== null && settings.watch === true ? t('watchOn') : t('watchOff'))),
        h('div', { className: 'gf-settings-grid' },
          h('label', { className: 'gf-check' },
            h('input', {
              type: 'checkbox',
              checked: settingsForm.watch === true,
              onChange: (event) => {
                const checked = event.target.checked
                setSettingsForm((previous) => (previous === null ? previous : { ...previous, watch: checked }))
                setSettingsMessage('')
              },
            }),
            t('settingsWatch')),
          h('label', { className: 'gf-field' },
            h('span', { className: 'gf-label' }, t('settingsMaxFiles')),
            h('input', {
              className: 'gf-input', type: 'number', min: 10, max: 20000, value: settingsForm.maxFiles,
              onChange: (event) => {
                const value = event.target.value
                setSettingsForm((previous) => (previous === null ? previous : { ...previous, maxFiles: value }))
                setSettingsMessage('')
              },
            })),
          h('label', { className: 'gf-field' },
            h('span', { className: 'gf-label' }, t('settingsMaxSymbols')),
            h('input', {
              className: 'gf-input', type: 'number', min: 20, max: 20000, value: settingsForm.maxSymbols,
              onChange: (event) => {
                const value = event.target.value
                setSettingsForm((previous) => (previous === null ? previous : { ...previous, maxSymbols: value }))
                setSettingsMessage('')
              },
            })),
          h('label', { className: 'gf-field' },
            h('span', { className: 'gf-label' }, t('settingsClusterMode')),
            h('select', {
              className: 'gf-select', value: settingsForm.clusterMode,
              onChange: (event) => {
                const value = event.target.value
                setSettingsForm((previous) => (previous === null ? previous : { ...previous, clusterMode: value }))
                setSettingsMessage('')
              },
            }, [['auto', 'clusterModeAuto'], ['community', 'clusterModeCommunity'], ['directory', 'clusterModeDirectory']].map(([value, key]) => h('option', { key: value, value }, t(key)))))),
        h('div', { className: 'gf-settings-actions' },
          h('button', {
            type: 'button', className: 'gf-btn gf-btn-primary', onClick: saveSettings, disabled: settingsBusy,
          }, settingsBusy ? h('span', { className: 'gf-spinner', 'aria-hidden': true }) : null, settingsBusy ? t('savingSettings') : t('saveSettings')),
          settingsMessage.length > 0 ? h('span', { className: 'gf-settings-message', 'aria-live': 'polite' }, settingsMessage) : null))
      const loadingCard = h('section', { className: 'gf-card gf-status-card' },
        h('span', { className: 'gf-spinner', 'aria-hidden': true }),
        h('div', null,
          h('h2', { className: 'gf-status-title' }, t('loadingTitle')),
          h('p', { className: 'gf-status-body' }, t('loadingBody'))))

      if (phase === 'loading') return shell(header, controls, settingsCard, loadingCard)

      if (phase === 'error' && data === null) {
        return shell(header, controls, settingsCard, banner,
          input.trim().length > 0
            ? h('div', null, h('button', { type: 'button', className: 'gf-btn', onClick: () => { openRoot(input) } }, t('retry')))
            : null)
      }

      if (data === null) return shell(header, controls, settingsCard, banner, loadingCard)

      if (data.generated !== true || graph === null) {
        const buildingCard = h('section', { className: 'gf-card gf-status-card' },
          h('span', { className: 'gf-spinner', 'aria-hidden': true }),
          h('div', null,
            h('h2', { className: 'gf-status-title' }, t('buildingTitle')),
            h('p', { className: 'gf-status-body' }, t('buildingBody'))))
        const emptyCard = h('section', { className: 'gf-card gf-empty-card' },
          h('span', { className: 'gf-empty-icon', 'aria-hidden': true }, GraphMark(30, true, null)),
          h('h2', { className: 'gf-empty-title' }, t('emptyTitle')),
          h('p', { className: 'gf-empty-body' }, t('emptyBody')),
          h('p', { className: 'gf-empty-hint' }, t('emptyHint')),
          h('div', null,
            h('button', {
              type: 'button',
              className: 'gf-btn gf-btn-primary',
              onClick: buildGraph,
              disabled: busy || root.trim().length === 0,
            }, busy ? h('span', { className: 'gf-spinner', 'aria-hidden': true }) : null, busy ? t('building') : t('build'))))
        return shell(header, controls, settingsCard, banner, busy ? buildingCard : emptyCard)
      }

      const stats = graph.stats ?? {}
      const outputFiles = data.outputs !== null && typeof data.outputs === 'object' ? data.outputs : {}
      const statCards = [
        [stats.files ?? 0, t('kpiFiles')],
        [stats.symbols ?? 0, t('kpiSymbols')],
        [stats.edges ?? 0, t('kpiEdges')],
        [stats.clusters ?? 0, t('kpiClusters')],
      ]
      const kpis = h('div', { className: 'gf-kpis' }, statCards.map(([value, label]) => h('div', { key: label, className: 'gf-kpi' },
        h('div', { className: 'gf-kpi-value' }, String(value)),
        h('div', { className: 'gf-kpi-label' }, label))))

      const searchCount = matches === null ? '' : (matches.size === 0 ? t('noMatches') : t('matches', { n: matches.size }))
      const graphCard = h('section', { className: 'gf-card gf-graph-card' },
        h('div', { className: 'gf-graph-bar' },
          h('div', { className: 'gf-search-wrap' },
            h('input', {
              className: 'gf-input gf-search',
              value: search,
              placeholder: t('searchPlaceholder'),
              'aria-label': t('searchLabel'),
              onChange: (event) => { setSearch(event.target.value) },
              onKeyDown: (event) => {
                if (event.key === 'Enter' && matches !== null && matches.size > 0) {
                  const first = (graph.nodes ?? [])
                    .filter((node) => matches.has(node.id))
                    .sort((left, right) => (right.connections ?? 0) - (left.connections ?? 0) || left.label.localeCompare(right.label))[0]
                  if (first !== undefined) selectNode(first.id, true)
                } else if (event.key === 'Escape') {
                  clearSearch()
                  setSelectedId(null)
                }
              },
            }),
            searchCount.length > 0 ? h('span', { className: 'gf-search-count', 'aria-live': 'polite' }, searchCount) : null),
          h('div', { className: 'gf-seg', role: 'group', 'aria-label': t('typeFilterAria') },
            [['all', 'filterAll'], ['files', 'filterFiles'], ['symbols', 'filterSymbols'], ['docs', 'filterDocs']].map(([id, labelKey]) => h('button', {
              key: id,
              type: 'button',
              className: 'gf-segbtn',
              'aria-pressed': typeFilter === id,
              onClick: () => { setTypeFilter(id) },
            }, t(labelKey)))),
          h('button', { type: 'button', className: 'gf-btn gf-btn-small', onClick: () => { if (graphRef.current !== null) graphRef.current.fit() } }, t('fit')),
          h('a', {
            className: 'gf-linkbtn',
            href: outputUrl(effectiveRoot, outputFiles.html || 'graph.html'),
            target: '_blank',
            rel: 'noreferrer',
          }, t('openFull'))),
        h('div', { className: 'gf-graph-layout' },
          h(GraphCanvas, {
            ref: graphRef,
            graph,
            selectedId,
            onSelect: (id) => { selectNode(id, false) },
            matches,
            typeFilter,
            clusterFilter,
            redrawKey: uiTick,
            focusRequest,
            onResetFilters: () => {
              setTypeFilter('all')
              setClusterFilter(null)
              setFocusRequest(null)
            },
          }),
          h('aside', { className: 'gf-node-panel', 'aria-label': t('nodeDetails') }, renderNodePanel())),
        h('div', { className: 'gf-graph-foot' },
          h('span', null, t('graphHint')),
          h('span', null, t('heuristicShort'))))

      function renderLinks(title, links, emptyText) {
        if (links.length === 0) {
          return h('div', { className: 'gf-detail-section' },
            h('h3', { className: 'gf-detail-section-title' }, title + ' (0)'),
            h('p', { className: 'gf-node-empty', style: { margin: 0 } }, emptyText))
        }
        const list = h('ul', { className: 'gf-node-links' }, links.slice(0, 10).map((link, index) => {
          const other = (graph.nodes ?? []).find((node) => node.id === link.other)
          if (other === undefined) return null
          return h('li', { key: link.other + ':' + link.direction + ':' + link.type + ':' + String(index) },
            h('button', {
              type: 'button',
              className: 'gf-node-link',
              title: other.path + (other.line !== undefined ? ':' + String(other.line) : ''),
              onClick: () => { selectNode(other.id, true) },
            },
            h('span', { className: 'gf-node-link-label' }, other.label),
            h('span', { className: 'gf-node-link-type' }, link.type + (link.weight > 1 ? ' ×' + String(link.weight) : ''))))
        }))
        return h('div', { className: 'gf-detail-section' },
          h('h3', { className: 'gf-detail-section-title' }, title + ' (' + String(links.length) + ')'),
          list,
          links.length > 10 ? h('p', { className: 'gf-node-empty', style: { margin: '5px 0 0' } }, t('moreConnections', { n: links.length - 10 })) : null)
      }

      function renderNodePanel() {
        if (selectedNode === null) {
          return h('div', { className: 'gf-node-empty' }, t('selectNode'))
        }
        const node = selectedNode
        const cluster = clusters.find((item) => item.id === node.cluster)
        const detailCluster = cluster !== undefined ? cluster : null
        const allLinks = adjacency !== null ? (adjacency.get(node.id) ?? []) : []
        const sortLinks = (list) => list.sort((left, right) => (right.weight ?? 1) - (left.weight ?? 1) || left.other.localeCompare(right.other))
        const children = sortLinks(allLinks.filter((link) => link.direction === 'out' && link.type === 'contains'))
        const parents = sortLinks(allLinks.filter((link) => link.direction === 'in' && link.type === 'contains'))
        const outgoing = sortLinks(allLinks.filter((link) => link.direction === 'out' && link.type !== 'contains'))
        const incoming = sortLinks(allLinks.filter((link) => link.direction === 'in' && link.type !== 'contains'))
        return h('div', null,
          h('div', { className: 'gf-detail-head' },
            h('h2', { className: 'gf-detail-title' }, node.label),
            h('button', {
              type: 'button',
              className: 'gf-btn gf-btn-small',
              title: t('nodeDetails'),
              'aria-label': t('nodeDetails'),
              onClick: () => { setSelectedId(null) },
            }, '×')),
          h('div', { className: 'gf-badges' },
            h('span', { className: 'gf-badge' }, node.type),
            h('span', { className: 'gf-badge' }, node.category ?? 'node'),
            detailCluster !== null
              ? h('span', { className: 'gf-badge' }, h('span', { className: 'gf-dot', style: { background: detailCluster.color } }), detailCluster.name)
              : null),
          h('p', { className: 'gf-detail-path' }, node.path + (node.line !== undefined ? ':' + String(node.line) : '')),
          node.summary ? h('p', { className: 'gf-detail-summary' }, node.summary) : null,
          children.length > 0 ? renderLinks(t('containsTitle'), children, '') : null,
          parents.length > 0 ? renderLinks(t('containedBy'), parents, '') : null,
          renderLinks(t('outgoing'), outgoing, t('noOutgoing')),
          renderLinks(t('incoming'), incoming, t('noIncoming')))
      }

      const clusterList = h('div', { className: 'gf-cluster-list' },
        h('button', {
          type: 'button',
          className: 'gf-cluster-row gf-cluster-row-all',
          'aria-pressed': clusterFilter === null,
          onClick: () => { setClusterFilter(null) },
        },
        h('span', { className: 'gf-cluster-name' }, t('allClusters')),
        h('span', { className: 'gf-cluster-meta' }, t('clusterCounts', { files: stats.files ?? 0, symbols: stats.symbols ?? 0 }))),
        clusters.map((cluster) => h('button', {
          key: cluster.id,
          type: 'button',
          className: 'gf-cluster-row',
          'aria-pressed': clusterFilter === cluster.id,
          title: cluster.name,
          onClick: () => { toggleCluster(cluster.id) },
        },
        h('span', { className: 'gf-dot', style: { background: cluster.color } }),
        h('span', { className: 'gf-cluster-name' }, cluster.name),
        h('span', { className: 'gf-cluster-meta' }, t('clusterCounts', { files: cluster.fileCount, symbols: cluster.symbolCount })))))

      const keyNodes = h('div', { className: 'gf-god-list' }, godNodes.slice(0, 8).map((god, index) => h('button', {
        key: god.id,
        type: 'button',
        className: 'gf-god-row',
        title: god.path + (god.line !== undefined ? ':' + String(god.line) : ''),
        onClick: () => { selectNode(god.id, true) },
      },
      h('span', { className: 'gf-god-rank' }, String(index + 1)),
      h('span', { className: 'gf-god-label' }, god.type === 'file' ? god.path : god.label),
      h('span', { className: 'gf-god-meta' }, t('connectionsCount', { n: god.connections ?? 0 })))))
      const questions = (Array.isArray(graph.suggestedQuestions) ? graph.suggestedQuestions : []).map((question, index) => h('li', { key: String(index), className: 'gf-question' }, question))

      const summaryCluster = clusterFilter !== null
        ? (clusters.find((cluster) => cluster.id === clusterFilter) ?? null)
        : (clusters.find((cluster) => typeof cluster.summary === 'string' && cluster.summary.length > 0) ?? null)
      const clusterSummary = summaryCluster !== null && typeof summaryCluster.summary === 'string' && summaryCluster.summary.length > 0
        ? h('div', { className: 'gf-cluster-summary' },
          h('h3', null, t('clusterSummary') + ' · ' + summaryCluster.name),
          h('p', null, summaryCluster.summary),
          summaryCluster.summaryModel
            ? h('span', { className: 'gf-cluster-summary-by' }, t('clusterSummaryBy', {
              model: (summaryCluster.summaryProvider ? summaryCluster.summaryProvider + '/' : '') + summaryCluster.summaryModel,
            }))
            : null)
        : null
      const columns = h('div', { className: 'gf-columns' },
        h('section', { className: 'gf-card gf-card-pad' },
          h('div', { className: 'gf-section-head' },
            h('div', null,
              h('h2', { className: 'gf-card-title' }, t('clustersTitle')),
              h('p', { className: 'gf-hint' }, t('clustersHint'))),
            h('button', {
              type: 'button',
              className: 'gf-btn gf-btn-small',
              onClick: enrichClusters,
              disabled: enrichBusy || busy || effectiveRoot.length === 0,
            }, enrichBusy ? h('span', { className: 'gf-spinner', 'aria-hidden': true }) : null, enrichBusy ? t('summarizing') : t('summarizeWithAi'))),
          clusterList,
          clusterSummary),
        h('section', { className: 'gf-card gf-card-pad' },
          h('div', { className: 'gf-section-head' },
            h('div', null,
              h('h2', { className: 'gf-card-title' }, t('keyNodesTitle')),
              h('p', { className: 'gf-hint' }, t('keyNodesHint')))),
          keyNodes,
          questions.length > 0
            ? h(React.Fragment, null,
              h('div', { className: 'gf-section-head', style: { marginTop: 14, marginBottom: 0 } },
                h('div', null, h('h2', { className: 'gf-card-title' }, t('questionsTitle')))),
              h('ul', { className: 'gf-questions' }, questions))
            : null))

      const git = graph.git !== null && typeof graph.git === 'object' && graph.git.available === true ? graph.git : null
      const gitChanges = git !== null && Array.isArray(git.changes) ? git.changes : []
      const gitCard = git === null ? null : h('section', { className: 'gf-card gf-card-pad' },
        h('div', { className: 'gf-section-head' },
          h('div', null,
            h('h2', { className: 'gf-card-title' }, t('gitTitle')),
            h('p', { className: 'gf-hint' }, t('gitBranch') + ': ' + git.branch + ' · ' + t('gitHead') + ': ' + (git.head || '—') + ' · ' + t('gitChanges') + ': ' + String(gitChanges.length)))),
        h('div', { className: 'gf-git-grid' },
          h('div', null,
            h('h3', { className: 'gf-detail-section-title' }, t('gitChanges') + ' (' + String(gitChanges.length) + ')'),
            gitChanges.length === 0
              ? h('p', { className: 'gf-node-empty', style: { margin: 0 } }, t('gitNoChanges'))
              : h(React.Fragment, null,
                h('ul', { className: 'gf-git-list' }, gitChanges.slice(0, 12).map((change, index) => {
                  const nodeId = typeof change.nodeId === 'string' ? change.nodeId : null
                  return h('li', { key: change.path + ':' + String(index) },
                    h('button', {
                      type: 'button',
                      className: 'gf-git-file',
                      disabled: nodeId === null,
                      title: change.path,
                      onClick: () => { if (nodeId !== null) selectNode(nodeId, true) },
                    },
                    h('span', { className: 'gf-git-status' }, change.status),
                    h('span', { className: 'gf-git-path' }, change.path)))
                })),
                gitChanges.length > 12 ? h('p', { className: 'gf-git-more' }, t('gitMore', { n: gitChanges.length - 12 })) : null)),
          h('div', null,
            h('h3', { className: 'gf-detail-section-title' }, t('gitRecentCommits')),
            Array.isArray(git.recentCommits) && git.recentCommits.length > 0
              ? h('div', null, git.recentCommits.slice(0, 8).map((commit) => h('div', { key: commit.hash, className: 'gf-commit' },
                h('span', { className: 'gf-commit-subject' }, commit.subject),
                h('span', { className: 'gf-commit-meta' }, commit.hash + ' · ' + commit.author + ' · ' + commit.date))))
              : h('p', { className: 'gf-node-empty', style: { margin: 0 } }, '—'))))

      const outputDefs = [
        { key: 'html', kind: 'link', fallback: 'graph.html', labelKey: 'outputHtml', hintKey: 'outputHtmlHint' },
        { key: 'graphJson', kind: 'link', fallback: 'graph.json', labelKey: 'outputJson', hintKey: 'outputJsonHint' },
        { key: 'wiki', kind: 'folder', folder: 'wiki', labelKey: 'outputWiki', hintKey: 'outputWikiHint' },
        { key: 'obsidian', kind: 'folder', folder: 'obsidian', labelKey: 'outputObsidian', hintKey: 'outputObsidianHint' },
        { key: 'report', kind: 'link', fallback: 'GRAPH_REPORT.md', labelKey: 'outputReport', hintKey: 'outputReportHint' },
      ]
      const outputDir = typeof data.outputDir === 'string' && data.outputDir.length > 0
        ? data.outputDir
        : (effectiveRoot.length > 0 ? effectiveRoot.replace(/[\\/]+$/, '') + '/graphify-out' : '')
      const outputsCard = h('section', { className: 'gf-card gf-card-pad' },
        h('div', { className: 'gf-section-head' },
          h('div', null,
            h('h2', { className: 'gf-card-title' }, t('outputsTitle')),
            h('p', { className: 'gf-hint' }, t('outputsHint', { path: outputDir })))),
        h('div', { className: 'gf-output-path', style: { marginTop: 0, marginBottom: 10 } },
          h('span', { className: 'gf-path' }, outputDir),
          h('button', { type: 'button', className: 'gf-btn gf-btn-small', onClick: () => { openFolder('output') } }, t('openFolder')),
          h('button', { type: 'button', className: 'gf-btn gf-btn-small', 'aria-live': 'polite', onClick: copyOutputPath }, copiedPath ? t('copied') : t('copyPath'))),
        h('div', { className: 'gf-outputs' }, outputDefs.map((definition) => (
          definition.kind === 'folder'
            ? h('button', {
              key: definition.key,
              type: 'button',
              className: 'gf-output',
              onClick: () => { openFolder(definition.folder) },
            },
            h('span', { className: 'gf-output-label' }, t(definition.labelKey)),
            h('span', { className: 'gf-output-hint' }, t(definition.hintKey)))
            : h('a', {
              key: definition.key,
              className: 'gf-output',
              href: outputUrl(effectiveRoot, outputFiles[definition.key] || definition.fallback),
              target: '_blank',
              rel: 'noreferrer',
            },
            h('span', { className: 'gf-output-label' }, t(definition.labelKey)),
            h('span', { className: 'gf-output-hint' }, t(definition.hintKey)))
        ))))

      return shell(header, controls, settingsCard, banner, busy ? h('div', { className: 'gf-banner gf-banner-warn', role: 'status' }, h('span', { className: 'gf-spinner', 'aria-hidden': true }), t('building')) : null, kpis, graphCard, columns, gitCard, outputsCard, h('p', { className: 'gf-footnote' }, t('heuristicNote')))
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => {
          const disposers = []
          try {
            const offEn = ctx.locale.register('graphify', 'en', DICT.en)
            const offRu = ctx.locale.register('graphify', 'ru', DICT.ru)
            if (typeof offEn === 'function') disposers.push(offEn)
            if (typeof offRu === 'function') disposers.push(offRu)
            activeLocale = localeFrom(ctx)
            const offLocale = ctx.locale.subscribe(() => {
              const next = localeFrom(ctx)
              if (next === activeLocale) return
              activeLocale = next
              notify()
            })
            if (typeof offLocale === 'function') disposers.push(offLocale)
          } catch {
            /* The built-in dictionaries still render. */
          }
          return () => {
            for (const dispose of disposers) {
              try { dispose() } catch { /* already disposed */ }
            }
            rerenderListeners.clear()
          }
        }, 'graphify: client locale')

        ctx.effect(() => {
          try {
            const off = ctx.on('theme/change', () => { notify() })
            return typeof off === 'function' ? off : () => {}
          } catch {
            return () => {}
          }
        }, 'graphify: theme listener')

        ctx.effect(() => ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist',
          id: 'graphify',
          order: 40,
          label: () => (DICT[activeLocale] ?? DICT.en).sidebarLabel,
          locale: 'graphify',
        }, PanelIcon)), 'graphify: sidebar entry')

        ctx.effect(() => ctx.slots.inject('main', () => ctx.slots.register({
          name: 'main',
          key: 'graphify',
          locale: 'graphify',
        }, GraphifyPanel)), 'graphify: main panel')
      },
    }
  },
})
