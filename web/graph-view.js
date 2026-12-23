(function () {
  'use strict'

  const data = window.__GRAPHIFY_DATA__ || { nodes: [], edges: [], clusters: [], stats: {} }
  const nodes = Array.isArray(data.nodes) ? data.nodes.slice() : []
  const rawEdges = Array.isArray(data.edges) ? data.edges : []
  const clusters = Array.isArray(data.clusters) ? data.clusters : []
  const nodeById = new Map()
  const clusterById = new Map()
  const adjacency = new Map()

  for (const node of nodes) {
    node.x = Number.isFinite(node.x) ? node.x : 0
    node.y = Number.isFinite(node.y) ? node.y : 0
    nodeById.set(node.id, node)
    adjacency.set(node.id, [])
  }
  for (const cluster of clusters) clusterById.set(cluster.id, cluster)

  const edgeList = []
  rawEdges.forEach((edge, index) => {
    if (!nodeById.has(edge.source) || !nodeById.has(edge.target) || edge.source === edge.target) return
    const item = { source: edge.source, target: edge.target, type: edge.type || 'related', weight: Number(edge.weight) || 1, index }
    edgeList.push(item)
    adjacency.get(edge.source).push({ other: edge.target, edge: item, direction: 'out' })
    adjacency.get(edge.target).push({ other: edge.source, edge: item, direction: 'in' })
  })

  const elements = {
    canvas: document.getElementById('gf-canvas'),
    stage: document.getElementById('gf-stage'),
    main: document.getElementById('gf-main'),
    sideToggle: document.getElementById('gf-toggle-side'),
    showAll: document.getElementById('gf-show-all'),
    tooltip: document.getElementById('gf-tooltip'),
    empty: document.getElementById('gf-empty'),
    stats: document.getElementById('gf-stats'),
    clusters: document.getElementById('gf-clusters'),
    god: document.getElementById('gf-god'),
    types: document.getElementById('gf-types'),
    search: document.getElementById('gf-search'),
    searchCount: document.getElementById('gf-search-count'),
    detail: document.getElementById('gf-detail'),
    project: document.getElementById('gf-project'),
    fit: document.getElementById('gf-fit'),
    zoomIn: document.getElementById('gf-zoom-in'),
    zoomOut: document.getElementById('gf-zoom-out'),
    showContains: document.getElementById('gf-show-contains'),
    sideFoot: document.getElementById('gf-side-foot'),
  }
  const ctx = elements.canvas.getContext('2d')

  const state = {
    selectedId: null,
    hoverId: null,
    hiddenClusters: new Set(),
    typeFilter: 'all',
    search: '',
    matches: new Set(),
    showContains: false,
  }
  const view = { x: 0, y: 0, k: 1, width: 0, height: 0, ready: false }
  let theme = readTheme()
  let dpr = 1
  let frameRequested = false
  const EDGE_COLORS = {
    calls: '#8b93a3',
    includes: '#4f86d9',
    imports: '#4f86d9',
    references: '#d19a3f',
    links: '#c06fb7',
    requires: '#4f86d9',
    contains: '#9aa5b4',
  }

  function readTheme() {
    const style = getComputedStyle(document.documentElement)
    const get = (name, fallback) => (style.getPropertyValue(name).trim() || fallback)
    return {
      canvas: get('--gf-canvas', '#f8fafc'),
      text: get('--gf-node-label', '#1b2430'),
      labelBg: get('--gf-node-label-bg', 'rgba(255,255,255,0.88)'),
      muted: get('--gf-muted', '#617085'),
      accent: get('--gf-accent', '#315fd8'),
      panel: get('--gf-panel', '#ffffff'),
      font: getComputedStyle(document.body).fontFamily || 'system-ui, sans-serif',
    }
  }

  function h(tag, className, text) {
    const element = document.createElement(tag)
    if (className) element.className = className
    if (text !== undefined && text !== null) element.textContent = String(text)
    return element
  }

  function isVisible(node) {
    if (state.hiddenClusters.has(node.cluster)) return false
    if (state.typeFilter === 'files') return node.type === 'file'
    if (state.typeFilter === 'symbols') return node.type === 'symbol'
    if (state.typeFilter === 'docs') return node.type === 'file' && node.category === 'doc'
    return true
  }

  function visibleNodes() {
    return nodes.filter(isVisible)
  }

  function clusterColor(node) {
    const cluster = clusterById.get(node.cluster)
    return (cluster && cluster.color) || '#7f8c8d'
  }

  function nodeRadius(node) {
    const connections = Math.max(0, Number(node.connections) || 0)
    const base = node.type === 'file'
      ? 5.4 + Math.min(7, Math.sqrt(connections) * 0.85)
      : 2.7 + Math.min(4.6, Math.sqrt(connections) * 0.55)
    const zoomFactor = Math.max(0.65, Math.min(1.5, view.k * 0.75 + 0.3))
    return base * zoomFactor
  }

  function screenPosition(node) {
    return { x: node.x * view.k + view.x, y: node.y * view.k + view.y }
  }

  function requestRender() {
    if (frameRequested) return
    frameRequested = true
    requestAnimationFrame(() => {
      frameRequested = false
      draw()
    })
  }

  function fit() {
    const visible = visibleNodes()
    if (visible.length === 0) {
      requestRender()
      return
    }
    let minX = Infinity
    let minY = Infinity
    let maxX = -Infinity
    let maxY = -Infinity
    for (const node of visible) {
      if (node.x < minX) minX = node.x
      if (node.y < minY) minY = node.y
      if (node.x > maxX) maxX = node.x
      if (node.y > maxY) maxY = node.y
    }
    const spanX = Math.max(1, maxX - minX)
    const spanY = Math.max(1, maxY - minY)
    const padding = Math.min(96, Math.max(34, Math.min(view.width, view.height) * 0.1))
    const k = Math.max(0.04, Math.min(2.4, Math.min((view.width - padding * 2) / spanX, (view.height - padding * 2) / spanY)))
    view.k = k
    view.x = view.width / 2 - (minX + maxX) / 2 * k
    view.y = view.height / 2 - (minY + maxY) / 2 * k
    requestRender()
  }

  function centerOn(node) {
    if (!node) return
    view.k = Math.max(view.k, 0.85)
    view.x = view.width / 2 - node.x * view.k
    view.y = view.height / 2 - node.y * view.k
    requestRender()
  }

  function zoomAt(x, y, factor) {
    const nextK = Math.max(0.03, Math.min(14, view.k * factor))
    if (nextK === view.k) return
    const worldX = (x - view.x) / view.k
    const worldY = (y - view.y) / view.k
    view.k = nextK
    view.x = x - worldX * nextK
    view.y = y - worldY * nextK
    requestRender()
  }

  function localPoint(event) {
    const rect = elements.canvas.getBoundingClientRect()
    return { x: event.clientX - rect.left, y: event.clientY - rect.top }
  }

  function nodeAt(x, y) {
    let best = null
    let bestDistance = Infinity
    for (const node of nodes) {
      if (!isVisible(node)) continue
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

  function roundedRect(x, y, width, height, radius) {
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

  function draw() {
    if (view.width === 0 || view.height === 0) return
    const selected = state.selectedId ? nodeById.get(state.selectedId) : null
    const hovered = state.hoverId ? nodeById.get(state.hoverId) : null
    const focus = selected || hovered
    const focusId = focus ? focus.id : null
    const neighborSet = new Set()
    if (focusId && adjacency.has(focusId)) {
      for (const link of adjacency.get(focusId)) neighborSet.add(link.other)
    }
    const visible = visibleNodes()
    const visibleIds = new Set(visible.map((node) => node.id))
    const searchActive = state.search.length > 0

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, view.width, view.height)
    ctx.fillStyle = theme.canvas
    ctx.fillRect(0, 0, view.width, view.height)

    const shownEdges = []
    for (const edge of edgeList) {
      if (!visibleIds.has(edge.source) || !visibleIds.has(edge.target)) continue
      if (!state.showContains && edge.type === 'contains') continue
      shownEdges.push(edge)
    }

    // Edges first: highlight the ones touching the focused node.
    for (const edge of shownEdges) {
      const source = nodeById.get(edge.source)
      const target = nodeById.get(edge.target)
      const a = screenPosition(source)
      const b = screenPosition(target)
      const highlighted = focusId !== null && (edge.source === focusId || edge.target === focusId)
      const dimmed = focusId !== null && !highlighted
      ctx.globalAlpha = highlighted ? 0.95 : dimmed ? 0.06 : (edge.type === 'calls' ? 0.18 : 0.25)
      ctx.strokeStyle = EDGE_COLORS[edge.type] || EDGE_COLORS.calls
      ctx.lineWidth = highlighted ? Math.max(1.2, Math.min(3.4, 0.8 + edge.weight * 0.25)) : 0.8
      ctx.beginPath()
      ctx.moveTo(a.x, a.y)
      ctx.lineTo(b.x, b.y)
      ctx.stroke()
    }
    ctx.globalAlpha = 1

    // Nodes.
    for (const node of visible) {
      const point = screenPosition(node)
      const radius = nodeRadius(node)
      if (point.x < -radius - 8 || point.y < -radius - 8 || point.x > view.width + radius + 8 || point.y > view.height + radius + 8) continue
      const isSelected = selected !== null && selected.id === node.id
      const isHovered = hovered !== null && hovered.id === node.id
      const isNeighbor = neighborSet.has(node.id)
      const isMatch = searchActive && state.matches.has(node.id)
      let alpha = 1
      if (focusId !== null && node.id !== focusId && !isNeighbor) alpha = 0.18
      else if (focusId === null && searchActive && !isMatch) alpha = 0.2
      ctx.globalAlpha = alpha
      ctx.beginPath()
      ctx.arc(point.x, point.y, radius, 0, Math.PI * 2)
      ctx.fillStyle = clusterColor(node)
      ctx.fill()
      if (node.type === 'file') {
        ctx.lineWidth = 1.2
        ctx.strokeStyle = theme.panel
        ctx.stroke()
      }
      if (isMatch) {
        ctx.globalAlpha = 1
        ctx.beginPath()
        ctx.arc(point.x, point.y, radius + 3.5, 0, Math.PI * 2)
        ctx.strokeStyle = theme.accent
        ctx.lineWidth = 1.8
        ctx.stroke()
      }
      if (isNeighbor && !isSelected && !isHovered) {
        ctx.globalAlpha = Math.min(1, alpha + 0.35)
        ctx.beginPath()
        ctx.arc(point.x, point.y, radius + 2, 0, Math.PI * 2)
        ctx.strokeStyle = theme.text
        ctx.lineWidth = 1
        ctx.stroke()
      }
      if (isHovered || isSelected) {
        ctx.globalAlpha = 1
        ctx.beginPath()
        ctx.arc(point.x, point.y, radius + 4, 0, Math.PI * 2)
        ctx.strokeStyle = theme.accent
        ctx.lineWidth = isSelected ? 2.4 : 1.6
        ctx.stroke()
      }
    }
    ctx.globalAlpha = 1

    // Labels: only the useful ones, laid out greedily so they do not overlap.
    const labels = []
    const occupied = []
    const candidates = visible.slice().sort((left, right) => {
      const leftFocus = left.id === focusId || left.id === state.selectedId || left.id === state.hoverId ? 1 : 0
      const rightFocus = right.id === focusId || right.id === state.selectedId || right.id === state.hoverId ? 1 : 0
      if (leftFocus !== rightFocus) return rightFocus - leftFocus
      return (right.connections || 0) - (left.connections || 0) || left.label.localeCompare(right.label)
    })
    const font = '600 11px ' + theme.font
    ctx.font = font
    ctx.textBaseline = 'middle'
    for (const node of candidates) {
      const point = screenPosition(node)
      const radius = nodeRadius(node)
      if (point.x < -40 || point.y < -20 || point.x > view.width + 40 || point.y > view.height + 20) continue
      const isFocus = node.id === state.selectedId || node.id === state.hoverId || (focusId !== null && (node.id === focusId || neighborSet.has(node.id)))
      const isMatch = searchActive && state.matches.has(node.id)
      if (!isFocus && !isMatch) {
        if (node.type === 'file') {
          if ((node.connections || 0) < 7 || view.k < 0.18) continue
        } else {
          if ((node.connections || 0) < 9 || view.k < 0.55) continue
        }
        if (labels.length >= 56) continue
      }
      let text = String(node.label || '')
      if (text.length > 42) text = text.slice(0, 41) + '…'
      if (text.length === 0) continue
      const width = ctx.measureText(text).width
      const rect = { x: point.x + radius + 4, y: point.y - 8, w: width + 8, h: 16 }
      if (rect.x + rect.w > view.width - 4 || rect.y < 2 || rect.y + rect.h > view.height - 2) {
        if (!isFocus && !isMatch) continue
        rect.x = Math.max(4, Math.min(view.width - rect.w - 4, point.x - radius - 4 - rect.w))
      }
      if (!isFocus && !isMatch) {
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
      labels.push({ text, rect, focus: isFocus, match: isMatch })
    }
    for (const label of labels) {
      const { rect } = label
      ctx.globalAlpha = 1
      ctx.fillStyle = theme.labelBg
      roundedRect(rect.x, rect.y, rect.w, rect.h, 5)
      ctx.fill()
      if (label.match) {
        ctx.strokeStyle = theme.accent
        ctx.lineWidth = 1
        ctx.stroke()
      }
      ctx.fillStyle = theme.text
      ctx.font = font
      ctx.fillText(label.text, rect.x + 4, rect.y + rect.h / 2 + 0.5)
    }

    elements.empty.hidden = visible.length > 0
    if (visible.length === 0) {
      elements.empty.textContent = nodes.length === 0
        ? 'This graph has no nodes yet.'
        : 'No nodes match the current filters. Use Show all in the sidebar or reopen the filters and switch the node type.'
    }
  }

  function updateSearch() {
    const query = elements.search.value.trim().toLowerCase()
    state.search = query
    const terms = query.split(/\s+/).filter((term) => term.length > 0)
    state.matches = new Set()
    if (terms.length > 0) {
      for (const node of nodes) {
        if (!isVisible(node)) continue
        const haystack = [node.label, node.path, node.summary].filter(Boolean).join(' ').toLowerCase()
        if (terms.every((term) => haystack.includes(term))) state.matches.add(node.id)
      }
    }
    elements.searchCount.textContent = query.length === 0
      ? ''
      : state.matches.size === 0
        ? 'No matches'
        : String(state.matches.size) + (state.matches.size === 1 ? ' match' : ' matches')
    requestRender()
  }

  function setSidebar(open) {
    if (elements.main === null || elements.sideToggle === null) return
    elements.main.classList.toggle('gf-side-open', open === true)
    elements.sideToggle.setAttribute('aria-expanded', open === true ? 'true' : 'false')
  }

  function selectNode(id, center) {
    if (!id || !nodeById.has(id)) {
      state.selectedId = null
      renderDetail()
      requestRender()
      return
    }
    state.selectedId = id
    renderDetail()
    if (center === true) {
      centerOn(nodeById.get(id))
      if (window.innerWidth <= 860) setSidebar(false)
    }
    requestRender()
  }

  function connectionLabel(link) {
    const direction = link.direction === 'in' ? '← ' : ''
    return direction + link.edge.type
  }

  function renderConnectionList(title, links) {
    const section = document.createDocumentFragment()
    section.appendChild(h('h3', null, title + ' (' + String(links.length) + ')'))
    if (links.length === 0) {
      section.appendChild(h('p', 'gf-detail-note', 'None.'))
      return section
    }
    const list = h('ul', 'gf-connection-list')
    for (const link of links.slice(0, 70)) {
      const other = nodeById.get(link.other)
      if (!other) continue
      const button = h('button', 'gf-detail-item gf-connection')
      button.type = 'button'
      button.title = other.path + (other.line ? ':' + other.line : '')
      button.appendChild(h('span', 'gf-connection-label', other.label))
      button.appendChild(h('span', 'gf-connection-type', connectionLabel(link)))
      if (link.edge.weight > 1) button.appendChild(h('span', 'gf-connection-count', '×' + String(link.edge.weight)))
      button.addEventListener('click', () => selectNode(other.id, true))
      list.appendChild(button)
    }
    section.appendChild(list)
    if (links.length > 70) section.appendChild(h('p', 'gf-detail-note', 'Showing the first 70 of ' + String(links.length) + ' connections.'))
    return section
  }

  function renderDetail() {
    const node = state.selectedId ? nodeById.get(state.selectedId) : null
    if (!node) {
      elements.detail.hidden = true
      elements.detail.replaceChildren()
      return
    }
    elements.detail.hidden = false
    elements.detail.replaceChildren()

    const head = h('div', 'gf-detail-head')
    const title = h('div', 'gf-detail-title')
    title.appendChild(h('h2', null, node.label))
    const badgeRow = h('div', 'gf-badges')
    const typeBadge = h('span', 'gf-badge', node.type)
    badgeRow.appendChild(typeBadge)
    badgeRow.appendChild(h('span', 'gf-badge', node.category || 'node'))
    const cluster = clusterById.get(node.cluster)
    const clusterBadge = h('span', 'gf-badge')
    const dot = h('span', 'gf-dot')
    dot.style.background = cluster ? cluster.color : '#7f8c8d'
    dot.style.display = 'inline-block'
    dot.style.marginRight = '5px'
    dot.style.verticalAlign = 'middle'
    clusterBadge.appendChild(dot)
    clusterBadge.appendChild(document.createTextNode(cluster ? cluster.name : node.cluster || 'no cluster'))
    badgeRow.appendChild(clusterBadge)
    title.appendChild(badgeRow)
    head.appendChild(title)
    const close = h('button', 'gf-btn gf-btn-icon gf-detail-close', '×')
    close.type = 'button'
    close.title = 'Close details'
    close.setAttribute('aria-label', 'Close details')
    close.addEventListener('click', () => selectNode(null))
    head.appendChild(close)
    elements.detail.appendChild(head)

    const path = h('p', 'gf-path', node.path + (node.line ? ':' + String(node.line) : ''))
    elements.detail.appendChild(path)
    if (node.summary) elements.detail.appendChild(h('p', 'gf-summary', node.summary))

    const grid = h('div', 'gf-meta-grid')
    const meta = [
      [node.connections || 0, 'Connections'],
      [node.in || 0, 'Incoming'],
      [node.out || 0, 'Outgoing'],
    ]
    for (const [value, label] of meta) {
      const box = h('div', 'gf-meta-box')
      box.appendChild(h('div', 'gf-meta-value', value))
      box.appendChild(h('div', 'gf-meta-label', label))
      grid.appendChild(box)
    }
    elements.detail.appendChild(grid)

    const actions = h('div', 'gf-detail-actions')
    const center = h('button', 'gf-btn', 'Center in view')
    center.type = 'button'
    center.addEventListener('click', () => centerOn(node))
    actions.appendChild(center)
    const clusterButton = h('button', 'gf-btn', 'Show whole cluster')
    clusterButton.type = 'button'
    clusterButton.addEventListener('click', () => {
      state.hiddenClusters = new Set(clusters.map((cluster) => cluster.id).filter((id) => id !== node.cluster))
      syncClusterButtons()
      updateSearch()
      fit()
    })
    actions.appendChild(clusterButton)
    elements.detail.appendChild(actions)

    const all = adjacency.get(node.id) || []
    const sortLinks = (list) => list.sort((a, b) => (b.edge.weight || 1) - (a.edge.weight || 1) || (nodeById.get(b.other)?.connections || 0) - (nodeById.get(a.other)?.connections || 0))
    const children = sortLinks(all.filter((link) => link.direction === 'out' && link.edge.type === 'contains'))
    const parents = sortLinks(all.filter((link) => link.direction === 'in' && link.edge.type === 'contains'))
    const outgoing = sortLinks(all.filter((link) => link.direction === 'out' && link.edge.type !== 'contains'))
    const incoming = sortLinks(all.filter((link) => link.direction === 'in' && link.edge.type !== 'contains'))
    if (children.length > 0) elements.detail.appendChild(renderConnectionList('Symbols in this file', children))
    if (parents.length > 0) elements.detail.appendChild(renderConnectionList('Defined in', parents))
    elements.detail.appendChild(renderConnectionList('Outgoing connections', outgoing))
    elements.detail.appendChild(renderConnectionList('Incoming connections', incoming))
  }

  function buildSidebar() {
    const stats = data.stats || {}
    const cards = [
      [stats.files || 0, 'Files'],
      [stats.symbols || 0, 'Symbols'],
      [stats.edges || 0, 'Edges'],
      [stats.clusters || 0, 'Clusters'],
    ]
    elements.stats.replaceChildren()
    for (const [value, label] of cards) {
      const card = h('div', 'gf-stat')
      card.appendChild(h('div', 'gf-stat-value', value))
      card.appendChild(h('div', 'gf-stat-label', label))
      elements.stats.appendChild(card)
    }

    elements.project.textContent = data.project && data.project.name ? data.project.name : ''

    const filters = [
      ['all', 'All'],
      ['files', 'Files'],
      ['symbols', 'Symbols'],
      ['docs', 'Docs'],
    ]
    elements.types.replaceChildren()
    for (const [id, label] of filters) {
      const button = h('button', 'gf-btn', label)
      button.type = 'button'
      button.dataset.filter = id
      button.setAttribute('aria-pressed', id === state.typeFilter ? 'true' : 'false')
      button.addEventListener('click', () => {
        state.typeFilter = id
        for (const other of elements.types.querySelectorAll('button')) {
          other.setAttribute('aria-pressed', other.dataset.filter === id ? 'true' : 'false')
        }
        updateSearch()
      })
      elements.types.appendChild(button)
    }

    elements.clusters.replaceChildren()
    for (const cluster of clusters) {
      const button = h('button', 'gf-cluster')
      button.type = 'button'
      button.dataset.cluster = cluster.id
      button.setAttribute('aria-pressed', 'true')
      button.title = cluster.name + ' — ' + String(cluster.fileCount || 0) + ' files, ' + String(cluster.symbolCount || 0) + ' symbols'
      button.setAttribute('aria-label', cluster.name + ': ' + String(cluster.fileCount || 0) + ' files, ' + String(cluster.symbolCount || 0) + ' symbols')
      const dot = h('span', 'gf-dot')
      dot.style.background = cluster.color || '#7f8c8d'
      button.appendChild(dot)
      button.appendChild(h('span', 'gf-cluster-name', cluster.name))
      button.appendChild(h('span', 'gf-cluster-count', String(cluster.size || 0)))
      button.addEventListener('click', () => {
        if (state.hiddenClusters.has(cluster.id)) state.hiddenClusters.delete(cluster.id)
        else state.hiddenClusters.add(cluster.id)
        const selected = state.selectedId ? nodeById.get(state.selectedId) : null
        if (selected && state.hiddenClusters.has(selected.cluster)) state.selectedId = null
        syncClusterButtons()
        renderDetail()
        updateSearch()
      })
      elements.clusters.appendChild(button)
    }

    elements.god.replaceChildren()
    const gods = Array.isArray(data.godNodes) ? data.godNodes.slice(0, 9) : []
    if (gods.length === 0) {
      elements.god.appendChild(h('li', 'gf-detail-note', 'No connected nodes yet.'))
    }
    gods.forEach((god, index) => {
      const item = h('li')
      const button = h('button')
      button.type = 'button'
      button.title = (god.path || '') + (god.line ? ':' + god.line : '')
      button.appendChild(h('span', 'gf-god-rank', String(index + 1)))
      button.appendChild(h('span', 'gf-god-label', god.label))
      button.appendChild(h('span', 'gf-god-count', String(god.connections || 0)))
      button.addEventListener('click', () => selectNode(god.id, true))
      item.appendChild(button)
      elements.god.appendChild(item)
    })

    const generated = stats.generatedAt ? new Date(stats.generatedAt) : null
    const when = generated && !Number.isNaN(generated.getTime()) ? generated.toLocaleString() : 'unknown time'
    elements.sideFoot.textContent = 'Generated ' + when + '. Local heuristics: includes, calls, links, and mentions; no model or network calls. Containment edges are hidden until you enable them.'
    elements.showContains.checked = state.showContains
  }

  function syncClusterButtons() {
    for (const button of elements.clusters.querySelectorAll('button')) {
      button.setAttribute('aria-pressed', state.hiddenClusters.has(button.dataset.cluster) ? 'false' : 'true')
    }
  }

  function showTooltip(node, x, y) {
    if (!node) {
      elements.tooltip.hidden = true
      return
    }
    const cluster = clusterById.get(node.cluster)
    elements.tooltip.replaceChildren()
    elements.tooltip.appendChild(h('strong', null, node.label))
    elements.tooltip.appendChild(h('span', null, node.type + ' · ' + (node.category || 'node') + (cluster ? ' · ' + cluster.name : '')))
    elements.tooltip.appendChild(h('span', null, node.path + (node.line ? ':' + String(node.line) : '')))
    elements.tooltip.appendChild(h('span', null, String(node.connections || 0) + ' connections'))
    elements.tooltip.hidden = false
    const tooltipWidth = elements.tooltip.offsetWidth
    const tooltipHeight = elements.tooltip.offsetHeight
    const left = Math.max(8, Math.min(view.width - tooltipWidth - 8, x + 14))
    const top = Math.max(8, Math.min(view.height - tooltipHeight - 8, y + 14))
    elements.tooltip.style.left = left + 'px'
    elements.tooltip.style.top = top + 'px'
  }

  function resizeCanvas() {
    const rect = elements.stage.getBoundingClientRect()
    const width = Math.max(1, Math.round(rect.width))
    const height = Math.max(1, Math.round(rect.height))
    const previousCenter = view.ready && view.k > 0
      ? { x: (view.width / 2 - view.x) / view.k, y: (view.height / 2 - view.y) / view.k }
      : null
    dpr = Math.max(1, Math.min(3, window.devicePixelRatio || 1))
    view.width = width
    view.height = height
    elements.canvas.width = Math.round(width * dpr)
    elements.canvas.height = Math.round(height * dpr)
    if (previousCenter !== null) {
      view.x = width / 2 - previousCenter.x * view.k
      view.y = height / 2 - previousCenter.y * view.k
    }
    if (!view.ready) {
      view.ready = true
      fit()
    } else {
      requestRender()
    }
  }

  // Pointer interaction: drag a node, pan the canvas, or click to select.
  const pointer = { id: null, mode: null, node: null, lastX: 0, lastY: 0, startX: 0, startY: 0, moved: false, originX: 0, originY: 0, panX: 0, panY: 0 }

  elements.canvas.addEventListener('pointerdown', (event) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return
    const point = localPoint(event)
    const node = nodeAt(point.x, point.y)
    pointer.id = event.pointerId
    pointer.mode = node ? 'node' : 'pan'
    pointer.node = node
    pointer.lastX = point.x
    pointer.lastY = point.y
    pointer.startX = point.x
    pointer.startY = point.y
    pointer.moved = false
    pointer.originX = node ? node.x : 0
    pointer.originY = node ? node.y : 0
    pointer.panX = view.x
    pointer.panY = view.y
    elements.canvas.setPointerCapture(event.pointerId)
    if (!node) elements.canvas.classList.add('gf-grabbing')
    showTooltip(null)
  })

  elements.canvas.addEventListener('pointermove', (event) => {
    const point = localPoint(event)
    if (pointer.id === event.pointerId && pointer.mode !== null) {
      const dx = point.x - pointer.startX
      const dy = point.y - pointer.startY
      if (Math.abs(dx) + Math.abs(dy) > 3) pointer.moved = true
      if (pointer.mode === 'node' && pointer.node) {
        if (pointer.moved) {
          pointer.node.x = pointer.originX + dx / view.k
          pointer.node.y = pointer.originY + dy / view.k
          requestRender()
        }
      } else if (pointer.mode === 'pan') {
        view.x = pointer.panX + dx
        view.y = pointer.panY + dy
        requestRender()
      }
      return
    }
    const node = nodeAt(point.x, point.y)
    if ((node ? node.id : null) !== state.hoverId) {
      state.hoverId = node ? node.id : null
      elements.canvas.classList.toggle('gf-pointing', node !== null)
      requestRender()
    }
    if (node) showTooltip(node, point.x, point.y)
    else showTooltip(null)
  })

  function endPointer(event) {
    if (pointer.id !== event.pointerId) return
    if (pointer.mode === 'node' && pointer.node && !pointer.moved) selectNode(pointer.node.id)
    else if (pointer.mode === 'pan' && !pointer.moved) selectNode(null)
    pointer.id = null
    pointer.mode = null
    pointer.node = null
    elements.canvas.classList.remove('gf-grabbing')
    try { elements.canvas.releasePointerCapture(event.pointerId) } catch { /* already released */ }
  }
  elements.canvas.addEventListener('pointerup', endPointer)
  elements.canvas.addEventListener('pointercancel', endPointer)
  elements.canvas.addEventListener('pointerleave', () => {
    if (pointer.id === null) {
      state.hoverId = null
      elements.canvas.classList.remove('gf-pointing')
      showTooltip(null)
      requestRender()
    }
  })

  elements.canvas.addEventListener('wheel', (event) => {
    event.preventDefault()
    const point = localPoint(event)
    const factor = Math.exp(-event.deltaY * 0.0015)
    zoomAt(point.x, point.y, factor)
  }, { passive: false })

  elements.canvas.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown' || event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      const ordered = visibleNodes().slice().sort((left, right) => (right.connections || 0) - (left.connections || 0) || left.label.localeCompare(right.label))
      if (ordered.length > 0) {
        const current = ordered.findIndex((node) => node.id === state.selectedId)
        const forward = event.key === 'ArrowRight' || event.key === 'ArrowDown'
        const index = current < 0
          ? (forward ? 0 : ordered.length - 1)
          : (current + (forward ? 1 : -1) + ordered.length) % ordered.length
        const next = ordered[index]
        if (next) selectNode(next.id, true)
      }
      event.preventDefault()
    } else if (event.key === 'Escape') {
      selectNode(null)
      event.preventDefault()
    } else if (event.key === '0') {
      fit()
      event.preventDefault()
    } else if (event.key === '+' || event.key === '=') {
      zoomAt(view.width / 2, view.height / 2, 1.2)
      event.preventDefault()
    } else if (event.key === '-') {
      zoomAt(view.width / 2, view.height / 2, 1 / 1.2)
      event.preventDefault()
    }
  })

  elements.search.addEventListener('input', updateSearch)
  elements.search.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      const first = nodes.find((node) => state.matches.has(node.id))
      if (first) selectNode(first.id, true)
    } else if (event.key === 'Escape') {
      elements.search.value = ''
      updateSearch()
      selectNode(null)
    }
  })
  function showAll() {
    state.hiddenClusters = new Set()
    state.typeFilter = 'all'
    state.search = ''
    elements.search.value = ''
    for (const button of elements.types.querySelectorAll('button')) {
      button.setAttribute('aria-pressed', button.dataset.filter === 'all' ? 'true' : 'false')
    }
    syncClusterButtons()
    updateSearch()
    fit()
    if (window.innerWidth <= 860) setSidebar(false)
  }

  elements.fit.addEventListener('click', fit)
  if (elements.sideToggle !== null) {
    elements.sideToggle.addEventListener('click', () => {
      const open = !elements.main.classList.contains('gf-side-open')
      setSidebar(open)
    })
  }
  if (elements.showAll !== null) elements.showAll.addEventListener('click', showAll)
  elements.zoomIn.addEventListener('click', () => zoomAt(view.width / 2, view.height / 2, 1.25))
  elements.zoomOut.addEventListener('click', () => zoomAt(view.width / 2, view.height / 2, 1 / 1.25))
  elements.showContains.addEventListener('change', () => {
    state.showContains = elements.showContains.checked
    requestRender()
  })

  if (window.ResizeObserver) {
    const observer = new ResizeObserver(() => resizeCanvas())
    observer.observe(elements.stage)
  } else {
    window.addEventListener('resize', resizeCanvas)
  }
  if (window.matchMedia) {
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    if (typeof media.addEventListener === 'function') {
      media.addEventListener('change', () => {
        theme = readTheme()
        requestRender()
      })
    }
  }
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(() => requestRender()).catch(() => {})
  }

  buildSidebar()
  renderDetail()
  resizeCanvas()
  requestRender()
})()
