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
let source
let approval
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
  if (limit.valueAsNumber === graph.maxBytes) return source
  return JSON.stringify({ ...graph, maxBytes: limit.valueAsNumber }, null, 2) + '\n'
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
preview.addEventListener('click', async () => {
  invalidate()
  if (!limit.reportValidity()) return
  const draft = body()
  preview.disabled = true
  try {
    const result = await request('/api/plan', { body: draft })
    if (draft !== body()) return
    showChanges(result.changes)
    status.textContent = result.changes.length ? `${result.changes.length} files to change.` : 'No changes.'
    approval = result.approval
    apply.disabled = result.changes.length === 0
  } catch (error) {
    status.textContent = error.message
  } finally {
    preview.disabled = false
  }
})
apply.addEventListener('click', async () => {
  apply.disabled = preview.disabled = limit.disabled = true
  try {
    const result = await request('/api/apply', { body: body(), approval })
    invalidate()
    status.textContent = `Applied ${result.applied} files.`
  } catch (error) {
    status.textContent = error.message
  } finally {
    preview.disabled = limit.disabled = false
  }
})

try {
  const result = await request('/api/blueprint')
  source = result.body
  graph = JSON.parse(source)
  limit.value = graph.maxBytes
  select('client-path').textContent = result.client
  for (const step of graph.steps) {
    const item = document.createElement('li')
    const title = document.createElement('strong')
    const kind = document.createElement('code')
    title.textContent = labels[step.kind] ?? step.id
    kind.textContent = step.kind
    item.append(title, kind)
    select('steps').append(item)
  }
} catch (error) {
  preview.disabled = limit.disabled = true
  status.textContent = error.message
}
