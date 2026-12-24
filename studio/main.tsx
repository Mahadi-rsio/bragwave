import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Database, Plus, Table2, Trash2, Workflow, X } from 'lucide-react'
import { tableSql, type Column } from '../src/function-project'
import { WorkflowView } from './workspace'
import { useStudio } from './state'
import { Button } from './ui/button'
import { Card } from './ui/card'
import { Input } from './ui/input'
import { Label } from './ui/label'
import { Switch } from './ui/switch'

const navigation = [
  { id: 'functions', label: 'Functions', Icon: Workflow },
  { id: 'globals', label: 'Globals', Icon: Database },
  { id: 'db-table', label: 'DB Table', Icon: Table2 },
] as const

function Functions() {
  const { project, create, open, status } = useStudio()
  const [name, setName] = useState('')
  return <>
    <header className="page-heading"><div><h1>Functions</h1><p>Build a node graph and generate a server-side TypeScript function.</p></div></header>
    <Card className="settings-card">
      <form onSubmit={event => { event.preventDefault(); if (create(name)) setName('') }}>
        <div className="field"><Label htmlFor="function-name">Function name</Label>
          <Input id="function-name" placeholder="list-items" value={name} onChange={event => setName(event.target.value)} required />
        </div>
        <Button type="submit"><Plus /> Create function</Button>
      </form>
      {status && <p role="status">{status}</p>}
      {project?.functions.map(graph => <Button className="instance-link" key={graph.id} variant="ghost"
        onClick={() => open(`function:${graph.id}`)}>{graph.id}<Workflow /></Button>)}
    </Card>
  </>
}

function Globals() {
  const { project, connect, busy, status, open } = useStudio()
  const [url, setUrl] = useState('')
  async function save() {
    if (await connect(url.trim(), true)) setUrl('')
  }
  if (!project) return null
  return <>
    <header className="page-heading"><div><h1>Global nodes</h1><p>Every function uses the same PostgreSQL resource.</p></div></header>
    <Card className="settings-card">
      <h2>PostgreSQL or Neon</h2>
      <div className="field">
        <Label htmlFor="database-url">Database URL</Label>
        <Input id="database-url" type="password" autoComplete="off" spellCheck={false}
          placeholder="postgresql://user:password@host/database?sslmode=require"
          disabled={busy} value={url} onChange={event => setUrl(event.target.value)} />
        <p>Leave this blank to test the current connection. Saving replaces DATABASE_URL in .env.local for all functions.</p>
      </div>
      <div className="button-row">
        <Button disabled={busy || !url.trim()} onClick={() => void save()}>Save connection</Button>
        <Button variant="outline" disabled={busy} onClick={() => void connect(url.trim(), false)}>Test connection</Button>
        <Button variant="outline" onClick={() => open('db-table')}>Open DB Table</Button>
      </div>
      {status && <p role="status">{status}</p>}
    </Card>
  </>
}

function Tables() {
  const { project, edit, run, busy, status } = useStudio()
  const [preview, setPreview] = useState('')
  const [problem, setProblem] = useState('')
  if (!project) return null
  const update = (index: number, change: Partial<Column>) => edit(value => {
    Object.assign(value.table.columns[index], change)
  })
  function showPreview() {
    if (!project) return
    try { setPreview(tableSql(project.table)); setProblem('') }
    catch (error) { setPreview(''); setProblem(error instanceof Error ? error.message : 'Check the table settings.') }
  }
  let validPreview = false
  try { validPreview = Boolean(preview && tableSql(project.table) === preview) } catch {}
  return <>
    <header className="page-heading"><div><h1>DB Table</h1><p>Define a table in the shared PostgreSQL database.</p></div></header>
    <Card className="settings-card">
      <fieldset className="field" disabled={busy}>
        <Label htmlFor="table-name">Table name</Label>
        <Input id="table-name" value={project.table.name} onChange={event => edit(value => { value.table.name = event.target.value })} />
        <h2>Columns</h2>
        {project.table.columns.map((column, index) => <div className="record-row" key={index}>
          <Input aria-label={`Column ${index + 1} name`} value={column.name} onChange={event => update(index, { name: event.target.value })} />
          <select aria-label={`Column ${index + 1} type`} value={column.type} onChange={event => update(index, { type: event.target.value as Column['type'] })}>
            {(['TEXT', 'INTEGER', 'REAL', 'BOOLEAN'] as const).map(type => <option key={type}>{type}</option>)}
          </select>
          <label className="required-toggle"><Switch checked={column.required} onCheckedChange={required => update(index, { required })} /> Required</label>
          <Button variant="ghost" size="icon" aria-label={`Remove column ${index + 1}`} onClick={() => edit(value => { value.table.columns.splice(index, 1) })}><Trash2 /></Button>
        </div>)}
        <div className="button-row">
          <Button variant="outline" disabled={project.table.columns.length >= 32} onClick={() => edit(value => {
            let name = 'column'
            for (let index = 2; value.table.columns.some(column => column.name.toLowerCase() === name); index++) name = `column${index}`
            value.table.columns.push({ name, type: 'TEXT', required: true })
          })}><Plus /> Add column</Button>
          <Button variant="outline" onClick={showPreview}>Preview SQL</Button>
          <Button disabled={!validPreview} onClick={() => void run('table')}>Create table</Button>
          <Button variant="ghost" onClick={() => void run('save')}>Save settings</Button>
        </div>
      </fieldset>
      {(problem || status) && <p role="status">{problem || status}</p>}
      {preview && <pre>{preview}</pre>}
    </Card>
  </>
}

function Dashboard() {
  const { project, root, tabs, current, open, close, init, status } = useStudio()
  useEffect(() => { void init() }, [init])
  return <div className="dashboard">
    <aside className="activity"><div className="brand"><span className="brand-icon"><Workflow size={19} /></span><span>Bragwave <small>Studio</small></span></div>
      <nav className="activity-nav" aria-label="Studio navigation">{navigation.map(({ id, label, Icon }) => (
        <Button key={id} variant="ghost" aria-current={current === id || id === 'functions' && current.startsWith('function:') ? 'page' : undefined}
          onClick={() => open(id)}><Icon /> {label}</Button>
      ))}</nav>
    </aside>
    <main className="editor">
      <div className="editor-toolbar">
        <header className="project-bar"><span>Workspace</span><strong title={root}>{root.split(/[\\/]/).filter(Boolean).at(-1) ?? 'Bragwave Studio'}</strong></header>
        <div className="editor-tabs" aria-label="Open editors">{tabs.map(tab => {
          const entry = navigation.find(item => item.id === tab)
          const name = entry?.label ?? tab.slice('function:'.length)
          return <div key={tab} className="editor-tab" data-active={current === tab}>
            <Button variant="ghost" aria-pressed={current === tab} onClick={() => open(tab)}>{name}</Button>
            {tab !== 'functions' && <Button variant="ghost" size="icon" aria-label={`Close ${name}`} onClick={() => close(tab)}><X /></Button>}
          </div>
        })}</div>
      </div>
      {!project ? <p className="view" role="status">{status || 'Loading workspace…'}</p> :
        tabs.map(tab => <section className="view" hidden={tab !== current} key={tab}>
          {tab === 'functions' ? <Functions /> : tab === 'globals' ? <Globals /> : tab === 'db-table' ? <Tables />
            : <WorkflowView id={tab.slice('function:'.length)} active={tab === current} />}
        </section>)}
    </main>
  </div>
}

const root = document.getElementById('studio')
if (root) createRoot(root).render(<Dashboard />)
