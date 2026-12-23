import { createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { Background, Controls, Handle, Position, ReactFlow } from '@xyflow/react'
import { renderTextSchema, textSettings } from '../src/extensions.ts'
import '@xyflow/react/dist/style.css'

const select = id => document.getElementById(id)
const token = document.querySelector('meta[name=studio-token]').content
const canvas = createRoot(select('steps'))
const layout = document.querySelector('.workspace')
const preview = select('preview')
const apply = select('apply')
const status = select('status')
const changes = select('changes')
const form = select('extension-form')
const databaseProvider = select('database-provider')
let metadata
let draft
let source
let storageKey
let approval
let selectedNode
let busy = false
let flowView

function button(label, handler, options = {}) {
  const element = document.createElement('button')
  element.type = 'button'
  element.textContent = label
  element.disabled = busy || Boolean(options.disabled)
  element.addEventListener('click', handler)
  return element
}

function setPanel(panel) {
  layout.dataset.active = panel
  if (panel === 'canvas') requestAnimationFrame(() => { void flowView?.fitView({ padding: 0.2 }) })
  for (const tab of document.querySelectorAll('[data-panel]')) {
    tab.setAttribute('aria-pressed', String(tab.dataset.panel === panel))
  }
}

function invalidate() {
  approval = undefined
  apply.disabled = true
  changes.replaceChildren()
  status.textContent = ''
}

function remember() {
  try { localStorage.setItem(storageKey, JSON.stringify({ source, draft })) } catch {}
}

function changed() {
  invalidate()
  remember()
}

function FunctionNode({ data, selected }) {
  return createElement('div', { className: `function-node${selected ? ' selected' : ''}` },
    data.input && createElement(Handle, { id: data.input.id, type: 'target', position: Position.Top, title: data.input.type }),
    createElement('strong', null, data.label),
    createElement('small', null, [data.input?.type, data.output?.type].filter(Boolean).join(' → ')),
    data.output && createElement(Handle, { id: data.output.id, type: 'source', position: Position.Bottom, title: data.output.type }),
  )
}
const nodeTypes = { function: FunctionNode }
const edgeId = edge => `${edge.source}:${edge.sourcePort}>${edge.target}:${edge.targetPort}`

function canConnect({ source, target, sourceHandle, targetHandle }) {
  const from = draft.workflow.nodes.find(node => node.id === source)
  const to = draft.workflow.nodes.find(node => node.id === target)
  const output = metadata.functions[from?.kind]?.output
  const input = metadata.functions[to?.kind]?.input
  if (busy || source === target || !output || !input || output.id !== sourceHandle ||
      input.id !== targetHandle || output.type !== input.type) return false
  const links = draft.workflow.edges.filter(edge => edge.source !== source && edge.target !== target)
  const reachable = new Set()
  let current = target
  while (current && !reachable.has(current)) {
    if (current === source) return false
    reachable.add(current)
    current = links.find(edge => edge.source === current)?.target
  }
  return true
}

function renderCanvas() {
  const nodes = draft.workflow.nodes.map(node => ({
    id: node.id, type: 'function', position: node.position, selected: node.id === selectedNode,
    data: metadata.functions[node.kind], deletable: false,
  }))
  const edges = draft.workflow.edges.map(edge => ({
    ...edge, id: edgeId(edge), sourceHandle: edge.sourcePort, targetHandle: edge.targetPort,
  }))
  canvas.render(createElement(ReactFlow, {
    nodes, edges, nodeTypes, fitView: true, onInit: instance => { flowView = instance }, connectOnClick: true, colorMode: 'dark', minZoom: 0.3,
    nodesDraggable: !busy, nodesConnectable: !busy, isValidConnection: canConnect,
    onNodeClick: (_, node) => { selectedNode = node.id; renderInspector(); renderCanvas(); setPanel('functions') },
    onPaneClick: () => { selectedNode = undefined; renderInspector(); renderCanvas() },
    onNodesChange(updates) {
      if (busy) return
      for (const update of updates) {
        if (update.type !== 'position' || !update.position) continue
        const node = draft.workflow.nodes.find(item => item.id === update.id)
        if (node) node.position = update.position
      }
      // Position changes update the draft and preview but do not affect compiled artifacts.
      if (updates.some(update => update.type === 'position' && update.position)) {
        changed()
        renderCanvas()
      }
    },
    onConnect(connection) {
      if (!canConnect(connection)) return
      const { source, target, sourceHandle: sourcePort, targetHandle: targetPort } = connection
      draft.workflow.edges = draft.workflow.edges.filter(edge => edge.source !== source && edge.target !== target)
      draft.workflow.edges.push({ source, target, sourcePort, targetPort })
      changed()
      renderCanvas()
    },
    onEdgesDelete(deleted) {
      if (busy) return
      const ids = new Set(deleted.map(edge => edge.id))
      draft.workflow.edges = draft.workflow.edges.filter(edge => !ids.has(edgeId(edge)))
      changed()
      renderCanvas()
    },
  }, createElement(Background), createElement(Controls, { showInteractive: false })))
}

function renderInspector() {
  const target = select('inspector')
  target.replaceChildren()
  const node = draft.workflow.nodes.find(item => item.id === selectedNode)
  if (!node) return
  const title = document.createElement('h3')
  title.textContent = metadata.functions[node.kind].label + ' settings'
  target.append(title)
  if (metadata.functions[node.kind].resource) {
    const picker = document.createElement('select')
    picker.id = 'schema-output'
    picker.disabled = busy
    picker.append(new Option('Choose a schema', ''))
    for (const instance of draft.extensions) {
      const manifest = metadata.extensionCatalog.find(item => item.id === instance.extension)
      for (const output of manifest.outputs) {
        if (output.type !== metadata.functions[node.kind].resource) continue
        picker.append(new Option(`${instance.id} · ${output.label}`, `${instance.id}:${output.id}`))
      }
    }
    if (node.schema) picker.value = `${node.schema.instanceId}:${node.schema.outputId}`
    picker.addEventListener('change', () => {
      const [instanceId, outputId] = picker.value.split(':')
      if (instanceId) node.schema = { instanceId, outputId }
      else delete node.schema
      changed()
    })
    const label = document.createElement('label')
    label.htmlFor = picker.id
    label.textContent = 'Schema output'
    target.append(label, picker)
  }
  for (const edge of draft.workflow.edges.filter(edge => edge.source === node.id || edge.target === node.id)) {
    const otherId = edge.source === node.id ? edge.target : edge.source
    const other = draft.workflow.nodes.find(item => item.id === otherId)
    target.append(button(`Disconnect ${metadata.functions[other.kind].label}`, () => {
      draft.workflow.edges = draft.workflow.edges.filter(item => item !== edge)
      changed()
      renderInspector()
      renderCanvas()
    }))
  }
  target.append(button('Remove node', () => {
    draft.workflow.nodes = draft.workflow.nodes.filter(item => item.id !== node.id)
    draft.workflow.edges = draft.workflow.edges.filter(edge => edge.source !== node.id && edge.target !== node.id)
    selectedNode = undefined
    changed()
    renderInspector()
    renderCanvas()
    renderPalette()
  }))
}

function renderPalette() {
  const palette = select('function-list')
  palette.replaceChildren()
  for (const [kind, definition] of Object.entries(metadata.functions)) {
    palette.append(button(definition.label, () => {
      const last = draft.workflow.nodes.at(-1)
      const position = last ? { x: last.position.x, y: last.position.y + 110 } : { x: 75, y: 45 }
      const id = `node-${crypto.randomUUID()}`
      draft.workflow.nodes.push({ id, kind, position })
      if (!draft.plugins.includes('text-transform')) draft.plugins.push('text-transform')
      selectedNode = id
      changed()
      renderIntegrations()
      renderInspector()
      renderPalette()
      renderCanvas()
      if (layout.dataset.active === 'canvas' || window.innerWidth > 800) requestAnimationFrame(() => { void flowView?.fitView({ padding: 0.2 }) })
    }, { disabled: draft.workflow.nodes.length >= 32 }))
  }
}

function createField(field, value) {
  const label = document.createElement('label')
  label.htmlFor = `extension-${field.id}`
  label.textContent = field.label
  const input = document.createElement(field.type === 'select' ? 'select' : field.type === 'textarea' ? 'textarea' : 'input')
  input.id = label.htmlFor
  input.name = field.id
  input.disabled = busy
  if (field.type === 'select') {
    for (const option of field.options) input.append(new Option(option.label, option.value))
  }
  if (input instanceof HTMLInputElement) {
    input.type = { slider: 'range', switch: 'checkbox' }[field.type] ?? field.type
    if (field.type === 'switch') input.setAttribute('role', 'switch')
  }
  for (const key of ['min', 'max', 'step', 'pattern', 'required', 'maxLength']) {
    if (key in field) input[key] = field[key]
  }
  if (typeof value === 'boolean') input.checked = value
  else input.value = value
  const group = document.createElement('div')
  group.className = 'field'
  group.append(label, input)
  return group
}

function editExtension(instance) {
  const manifest = metadata.extensionCatalog.find(item => item.id === instance.extension)
  const fields = select('extension-fields')
  const actions = select('extension-actions')
  const result = select('extension-result')
  form.hidden = false
  select('extension-title').textContent = `${manifest.title} · ${instance.id}`
  fields.replaceChildren(...manifest.fields.map(field => createField(field, instance.settings[field.id])))
  result.hidden = true
  const readForm = () => textSettings(Object.fromEntries(manifest.fields.map(field => {
    const input = form.elements.namedItem(field.id)
    const value = ['switch', 'checkbox'].includes(field.type) ? input.checked
      : ['number', 'slider'].includes(field.type) ? input.valueAsNumber : input.value
    return [field.id, value]
  })))
  function show(render) {
    try {
      if (form.reportValidity()) {
        result.textContent = render(readForm())
        result.hidden = false
      }
    } catch (error) {
      result.textContent = error.message
      result.hidden = false
    }
  }
  actions.replaceChildren(...manifest.actions.map(action => button(action.label, () => show(renderTextSchema))))
  const save = document.createElement('button')
  save.type = 'submit'
  save.textContent = 'Save settings'
  save.disabled = busy
  actions.append(save)
  form.onsubmit = event => {
    event.preventDefault()
    show(settings => { instance.settings = settings; changed(); return 'Saved to blueprint draft.' })
  }
}

function renderExtensions() {
  const list = select('extension-list')
  list.replaceChildren(...draft.extensions.map(instance => button(instance.id, () => editExtension(instance))))
  select('add-extension').disabled = busy || draft.extensions.length >= 32
}

function renderIntegrations() {
  const plugins = select('plugins')
  plugins.replaceChildren()
  for (const [id, info] of Object.entries(metadata.plugins)) {
    const label = document.createElement('label')
    const input = document.createElement('input')
    input.type = 'checkbox'
    input.value = id
    input.checked = draft.plugins.includes(id)
    input.disabled = busy || (id === 'text-transform' && draft.workflow.nodes.length > 0)
    input.addEventListener('change', () => {
      draft.plugins = [...plugins.querySelectorAll(':checked')].map(item => item.value)
      renderIntegrations()
      changed()
    })
    label.append(input, info.title)
    plugins.append(label)
  }
  const hasDatabase = draft.plugins.includes('database')
  select('database-settings').hidden = !hasDatabase
  if (hasDatabase) draft.database ??= { provider: databaseProvider.value }
  else delete draft.database
  select('database-env').textContent = `Set ${metadata.databaseProviders[databaseProvider.value].environment} on the Next.js server.`
  select('usage').textContent = draft.plugins.map(id => metadata.plugins[id].usage).join('\n')
}

async function request(path, payload) {
  const response = await fetch(path, payload && {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Studio-Token': token },
    body: JSON.stringify(payload),
  })
  const data = await response.json()
  if (!response.ok) throw new Error(data.error ?? 'Studio request failed.')
  return data
}

const body = () => JSON.stringify(draft, null, 2) + '\n'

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

document.querySelectorAll('[data-panel]').forEach(tab => tab.addEventListener('click', () => setPanel(tab.dataset.panel)))
select('add-extension').addEventListener('click', () => {
  const [manifest] = metadata.extensionCatalog
  let id = manifest.id
  for (let index = 2; draft.extensions.some(item => item.id === id); index++) id = `${manifest.id}-${index}`
  const settings = Object.fromEntries(manifest.fields.map(field => [field.id, field.default]))
  const instance = { id, extension: manifest.id, version: manifest.version, settings }
  draft.extensions.push(instance)
  changed()
  renderExtensions()
  editExtension(instance)
})
databaseProvider.addEventListener('change', () => {
  draft.database = { provider: databaseProvider.value }
  renderIntegrations()
  changed()
})
preview.addEventListener('click', async () => {
  invalidate()
  const snapshot = body()
  preview.disabled = true
  try {
    const result = await request('/api/plan', { body: snapshot, base: source })
    if (snapshot !== body()) return
    showChanges(result.changes)
    const packages = result.install.length ? ` Install ${result.install.join(', ')}.` : ''
    status.textContent = result.changes.length || packages ? `${result.changes.length} files to change.${packages}` : 'No changes.'
    approval = result.approval
    apply.disabled = !result.changes.length && !result.install.length
  } catch (error) {
    if (snapshot === body()) status.textContent = error.message
  } finally {
    preview.disabled = false
  }
})
apply.addEventListener('click', async () => {
  const snapshot = body()
  busy = true
  apply.disabled = preview.disabled = databaseProvider.disabled = true
  const controls = [...form.querySelectorAll('input, select, textarea, button')]
  controls.forEach(control => { control.disabled = true })
  renderExtensions()
  renderIntegrations()
  renderPalette()
  renderInspector()
  renderCanvas()
  try {
    const result = await request('/api/apply', { body: snapshot, base: source, approval })
    source = snapshot
    invalidate()
    remember()
    status.textContent = `Applied ${result.applied} files.`
  } catch (error) {
    invalidate()
    status.textContent = error.message
  } finally {
    busy = false
    preview.disabled = databaseProvider.disabled = false
    controls.forEach(control => { control.disabled = false })
    renderExtensions()
    renderIntegrations()
    renderPalette()
    renderInspector()
    renderCanvas()
  }
})

try {
  metadata = await request('/api/blueprint')
  source = metadata.body
  draft = metadata.graph
  storageKey = `bragwave:workflow:v2:${metadata.project}`
  try {
    const cached = JSON.parse(localStorage.getItem(storageKey))
    if (cached?.source === source && cached.draft?.version === 2) draft = cached.draft
  } catch {}
  for (const [id, provider] of Object.entries(metadata.databaseProviders)) databaseProvider.append(new Option(provider.title, id))
  databaseProvider.value = draft.database?.provider ?? 'sqlite'
  select('project').textContent = metadata.project
  select('client-path').textContent = metadata.client
  renderExtensions()
  renderIntegrations()
  renderPalette()
  renderInspector()
  renderCanvas()
} catch (error) {
  preview.disabled = select('add-extension').disabled = true
  status.textContent = error.message
}
