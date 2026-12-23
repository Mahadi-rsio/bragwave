import { createElement, useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import { Background, Controls, Handle, Position, ReactFlow, useNodesState, useReactFlow } from '@xyflow/react'
import '@xyflow/react/dist/style.css'

const select = id => document.getElementById(id)
const token = document.querySelector('meta[name=studio-token]').content
let graph
let connections = []
let plugins
let source
let approval
const catalog = select('plugins')
const canvas = createRoot(select('steps'))

function selectedPlugins() {
  return [...catalog.querySelectorAll('input:checked')].map(input => input.value)
}

function TransformNode({ data }) {
  return createElement('div', { className: 'transform-node' },
    data.input && createElement(Handle, { type: 'target', position: Position.Top, title: 'Text input' }),
    data.label,
    data.output && createElement(Handle, { type: 'source', position: Position.Bottom, title: 'Text output' }),
  )
}

const nodeTypes = { transform: TransformNode }
const operationIds = new Set(['text-transform:uppercase', 'text-transform:lowercase'])

function BlueprintGraph({ selected, links }) {
  const nodes = selected.flatMap((plugin, column) => {
    const metadata = plugins[plugin]
    const x = column * 280
    if (!metadata.nodes) return [{
      id: plugin, position: { x, y: 0 }, connectable: false,
      data: { label: `${metadata.method} /${metadata.route}` },
    }]
    const layout = {
      request: { x, y: 0 },
      uppercase: { x: x - 80, y: 100 },
      lowercase: { x: x + 80, y: 100 },
      response: { x, y: 200 },
    }
    return metadata.nodes.map(node => ({
      id: plugin + ':' + node.id, type: 'transform', position: layout[node.id], data: node,
    }))
  })
  const edges = selected.includes('text-transform') ? links.map(({ source, target }) => ({
    id: source + ':' + target, source: 'text-transform:' + source, target: 'text-transform:' + target,
  })) : []
  const [positions, , onNodesChange] = useNodesState(nodes)
  const allowed = ({ source, target }) => source === 'text-transform:request' && operationIds.has(target)
    || operationIds.has(source) && target === 'text-transform:response'

  return createElement(ReactFlow, {
    nodes: positions, edges, nodeTypes, onNodesChange, fitView: true, connectOnClick: true,
    isValidConnection: allowed, colorMode: 'dark', minZoom: 0.35,
    onConnect(connection) {
      if (!allowed(connection) || busy) return
      const { source, target } = connection
      const operation = (operationIds.has(source) ? source : target).split(':')[1]
      const link = { source: source.split(':')[1], target: target.split(':')[1] }
      setConnections([
        ...connections.filter(edge => (edge.source === operation || edge.target === operation) &&
          edge.source !== link.source && edge.target !== link.target),
        link,
      ])
    },
    onEdgesDelete(deleted) {
      if (busy) return
      const ids = new Set(deleted.map(edge => edge.id))
      setConnections(connections.filter(edge => !ids.has(edge.source + ':' + edge.target)))
    },
  }, createElement(FitGraph), createElement(Background), createElement(Controls, { showInteractive: false }))
}

function setConnections(next) {
  connections = next
  invalidate()
  renderGraph()
}

function FitGraph() {
  const { fitView } = useReactFlow()
  useEffect(() => { void fitView({ padding: 0.2 }) }, [fitView])
  return null
}

function renderGraph() {
  const selected = selectedPlugins()
  canvas.render(createElement(BlueprintGraph, { key: selected.join(','), selected, links: connections }))
  select('connection-help').hidden = !selected.includes('text-transform')
  select('usage').textContent = selected.map(plugin => plugins[plugin].usage).join('\n')
}

const preview = select('preview')
const apply = select('apply')
const clear = select('clear-connections')
let busy = false
const status = select('status')
const changes = select('changes')

async function request(path, payload) {
  const response = await fetch(path, payload && {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Studio-Token': token },
    body: JSON.stringify(payload),
  })
  const data = await response.json()
  if (!response.ok) throw new Error(data.error ?? 'Studio request failed.')
  return data
}

function body() {
  const plugins = selectedPlugins()
  const draft = { version: graph.version, id: graph.id, plugins }
  if (plugins.includes('text-transform')) draft.connections = connections
  const previous = JSON.parse(source)
  return JSON.stringify(draft) === JSON.stringify(previous) ? source : JSON.stringify(draft, null, 2) + '\n'
}

function invalidate() {
  approval = undefined
  apply.disabled = true
  changes.replaceChildren()
  status.textContent = ''
}

function showChanges(items) {
  for (const { path, before, after } of items) {
    const details = document.createElement('details')
    const summary = document.createElement('summary')
    const code = document.createElement('pre')
    summary.textContent = `${before === null ? 'Create' : 'Update'} ${path}`
    code.textContent = before === null ? after : `Before\n${before}\nAfter\n${after}`
    details.append(summary, code)
    changes.append(details)
  }
}

clear.addEventListener('click', () => { if (!busy) setConnections([]) })
catalog.addEventListener('change', () => {
  invalidate()
  renderGraph()
})
preview.addEventListener('click', async () => {
  invalidate()
  const draft = body()
  preview.disabled = true
  try {
    const result = await request('/api/plan', { body: draft })
    if (draft !== body()) return
    showChanges(result.changes)
    const packages = result.install.length ? ` Install ${result.install.join(', ')}.` : ''
    status.textContent = result.changes.length || packages ? `${result.changes.length} files to change.${packages}` : 'No changes.'
    approval = result.approval
    apply.disabled = result.changes.length === 0 && result.install.length === 0
  } catch (error) {
    status.textContent = error.message
  } finally {
    preview.disabled = false
  }
})
apply.addEventListener('click', async () => {
  busy = true
  apply.disabled = preview.disabled = clear.disabled = true
  for (const input of catalog.querySelectorAll('input')) input.disabled = true
  try {
    const draft = body()
    const result = await request('/api/apply', { body: draft, approval })
    source = draft
    graph = JSON.parse(source)
    invalidate()
    status.textContent = `Applied ${result.applied} files.`
  } catch (error) {
    status.textContent = error.message
  } finally {
    busy = false
    preview.disabled = clear.disabled = false
    for (const input of catalog.querySelectorAll('input')) input.disabled = false
  }
})

try {
  const result = await request('/api/blueprint')
  source = result.body
  plugins = result.plugins
  graph = result.graph
  connections = graph.connections ?? []
  select('client-path').textContent = result.client
  select('project').textContent = result.project
  for (const [id, plugin] of Object.entries(result.plugins)) {
    const label = document.createElement('label')
    const checkbox = document.createElement('input')
    checkbox.type = 'checkbox'
    checkbox.value = id
    checkbox.checked = graph.plugins.includes(id)
    label.append(checkbox, plugin.title)
    catalog.append(label)
  }
  renderGraph()
} catch (error) {
  preview.disabled = clear.disabled = true
  status.textContent = error.message
}
