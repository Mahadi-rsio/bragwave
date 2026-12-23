import { createElement, useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import { Background, Controls, ReactFlow, useNodesState, useReactFlow } from '@xyflow/react'
import '@xyflow/react/dist/style.css'

const select = id => document.getElementById(id)
const token = document.querySelector('meta[name=studio-token]').content
const labels = {
  'auth.session': 'Verify session',
  'image.validate': 'Validate image',
  'storage.put': 'Store private object',
  'db.photo': 'Save owner metadata',
  'http.respond': 'Return photo receipt',
}
let graph
let defaults
let source
let approval
const catalog = select('plugins')
const canvas = createRoot(select('steps'))

function selectedPlugins() {
  return [...catalog.querySelectorAll('input:checked')].map(input => input.value)
}

function BlueprintGraph({ steps, selected }) {
  const nodes = selected.flatMap((plugin, column) => {
    const items = plugin === 'private-photo'
      ? steps.map(step => ({ id: step.id, text: labels[step.kind] ?? step.id }))
      : [{ id: 'health-check', text: 'GET /api/bragwave/health' }]
    return items.map((item, row) => ({
      id: plugin + ':' + item.id,
      position: { x: column * 245, y: row * 85 },
      data: { label: item.text },
    }))
  })
  const edges = nodes.slice(1).flatMap((node, index) => node.id.startsWith('private-photo:')
    ? [{ id: node.id, source: nodes[index].id, target: node.id }]
    : [])
  const [positions, , onNodesChange] = useNodesState(nodes)
  return createElement(ReactFlow, {
    nodes: positions, edges, onNodesChange, fitView: true, nodesConnectable: false,
    deleteKeyCode: null, colorMode: 'dark', minZoom: 0.35,
  }, createElement(FitGraph), createElement(Background), createElement(Controls, { showInteractive: false }))
}

function FitGraph() {
  const { fitView } = useReactFlow()
  useEffect(() => { void fitView({ padding: 0.2 }) }, [fitView])
  return null
}

function renderGraph() {
  const selected = selectedPlugins()
  canvas.render(createElement(BlueprintGraph, { key: selected.join(','), steps: graph.steps?.length ? graph.steps : defaults.steps, selected }))
  select('usage').textContent = selected.map(plugin => plugin === 'private-photo'
    ? 'await api.photos.upload({ file })' : 'await api.health.check()').join('\n')
}

const preview = select('preview')
const apply = select('apply')
const limit = select('limit')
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
  if (limit.valueAsNumber === graph.maxBytes && JSON.stringify(plugins) === JSON.stringify(graph.plugins ?? ['private-photo'])) return source
  return JSON.stringify({ ...graph, plugins, steps: graph.steps?.length ? graph.steps : defaults.steps, maxBytes: limit.valueAsNumber }, null, 2) + '\n'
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

limit.addEventListener('input', invalidate)
catalog.addEventListener('change', () => {
  invalidate()
  renderGraph()
})
preview.addEventListener('click', async () => {
  invalidate()
  if (!limit.reportValidity()) return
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
  apply.disabled = preview.disabled = limit.disabled = true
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
    preview.disabled = limit.disabled = false
    for (const input of catalog.querySelectorAll('input')) input.disabled = false
  }
})

try {
  const result = await request('/api/blueprint')
  source = result.body
  defaults = result.defaults
  graph = JSON.parse(source)
  limit.value = graph.maxBytes ?? 10485760
  select('client-path').textContent = result.client
  select('project').textContent = result.project
  for (const [id, plugin] of Object.entries(result.plugins)) {
    const label = document.createElement('label')
    const checkbox = document.createElement('input')
    checkbox.type = 'checkbox'
    checkbox.value = id
    checkbox.checked = (graph.plugins ?? ['private-photo']).includes(id)
    label.append(checkbox, plugin.title)
    catalog.append(label)
  }
  renderGraph()
} catch (error) {
  preview.disabled = limit.disabled = true
  status.textContent = error.message
}
