import { useEffect, useRef, type KeyboardEvent, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { Braces, Database, FileDiff, LayoutGrid, Workflow, X } from 'lucide-react'
import { DatabaseView, ExtensionsView, SchemaView } from './extension-views'
import { WorkflowView } from './workspace'
import { useStudio, type Tab } from './state'
import { Button } from './ui/button'
import { Card } from './ui/card'

const destinations = [
  { id: 'workflow', title: 'Workflow', Icon: Workflow },
  { id: 'extensions', title: 'Extensions', Icon: LayoutGrid },
  { id: 'changes', title: 'Changes', Icon: FileDiff },
] as const

function tabInfo(id: Tab) {
  const entry = destinations.find(item => item.id === id)
  if (entry) return entry
  if (id === 'database') return { id, title: 'Database Connector', Icon: Database }
  return { id, title: id === 'schema:new' ? 'Text Schema' : id.slice(7), Icon: Braces }
}

const domId = (prefix: string, id: Tab) => `${prefix}-${id.replace(':', '--')}`

function EditorTabs() {
  const { active, tabs, open, close } = useStudio()
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => {
    window.scrollTo({ top: 0 })
    const tab = list.current?.querySelector('[aria-selected=true]')
    tab?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [active])
  function navigate(event: KeyboardEvent<HTMLDivElement>) {
    const current = tabs.indexOf(active)
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1
      : event.key === 'ArrowLeft' ? (current + tabs.length - 1) % tabs.length
      : event.key === 'ArrowRight' ? (current + 1) % tabs.length : -1
    if (next < 0) return
    event.preventDefault()
    open(tabs[next])
    document.getElementById(domId('tab', tabs[next]))?.focus()
  }
  return <div ref={list} className="editor-tabs" role="tablist" aria-label="Open editors" onKeyDown={navigate}>
    {tabs.map(id => {
      const { title, Icon } = tabInfo(id)
      return <div key={id} className="editor-tab" data-active={active === id}>
        <Button id={domId('tab', id)} variant="ghost" role="tab" aria-selected={active === id}
          aria-controls={domId('panel', id)} tabIndex={active === id ? 0 : -1} onClick={() => open(id)}>
          <Icon /> <span>{title}</span>
        </Button>
        {id !== 'workflow' && <Button variant="ghost" size="icon" aria-label={`Close ${title}`} onClick={() => close(id)}><X /></Button>}
      </div>
    })}
  </div>
}

function ChangesView() {
  const { metadata, draft, plan, busy, message, preview, apply } = useStudio()
  return <>
    <header className="page-heading"><div><h1>Changes</h1><p>Review what Studio will write to the project.</p></div></header>
    <Card className="settings-card">
      <div className="section-heading">
        <h2>Generated files</h2>
        <div className="button-row">
          <Button variant="outline" disabled={Boolean(busy)} onClick={() => void preview()}>{busy === 'preview' ? 'Checking…' : 'Preview changes'}</Button>
          <Button disabled={Boolean(busy) || !plan || (!plan.changes.length && !plan.install.length)} onClick={() => void apply()}>{busy === 'apply' ? 'Applying…' : 'Apply'}</Button>
        </div>
      </div>
      <p role="status">{message || (plan ? `${plan.changes.length} files to change.` : busy ? '' : 'Preview the changes before applying them.')}</p>
      {plan?.install.length ? <p>Install <code>{plan.install.join(', ')}</code></p> : null}
      {plan?.changes.map(change => <details className="file-diff" key={change.path}>
        <summary><span className="badge">{change.after === null ? 'Delete' : change.before === null ? 'Create' : 'Update'}</span> {change.path}</summary>
        <pre>{change.after === null ? change.before : change.before === null ? change.after : `Before\n${change.before}\nAfter\n${change.after}`}</pre>
      </details>)}
    </Card>
    {metadata && draft && <Card className="settings-card client-card">
      <details><summary>Use in your app</summary><p>{metadata.client}</p>
        <pre>{draft.plugins.map(plugin => plugin === 'text-transform' && draft.workflow.nodes.some(node => node.kind === 'save-text')
          ? "Server only: await api.textTransform.run(input, { token, origin })"
          : metadata.plugins[plugin].usage).join('\n')}</pre>
      </details>
    </Card>}
  </>
}

function Dashboard() {
  const { metadata, active, tabs, open, init, loading, message } = useStudio()
  useEffect(() => { void init() }, [init])
  const current = active === 'workflow' || active === 'changes' ? active : 'extensions'
  const project = metadata?.project.split(/[\\/]/).filter(Boolean).at(-1)
  const pages: Record<string, ReactNode> = {
    workflow: <WorkflowView active={active === 'workflow'} />, extensions: <ExtensionsView />,
    changes: <ChangesView />, database: <DatabaseView />,
  }
  return <div className="dashboard">
    <aside className="activity">
      <div className="brand"><span className="brand-icon" aria-hidden="true"><Workflow size={19} /></span><span>Bragwave <small>Studio</small></span></div>
      <nav className="activity-nav" aria-label="Studio navigation">{destinations.map(({ id, title, Icon }) => (
        <Button key={id} variant="ghost" aria-current={current === id ? 'page' : undefined} onClick={() => open(id)}>
          <Icon /> {title}
        </Button>
      ))}</nav>
    </aside>
    <main className="editor">
      <div className="editor-toolbar">
        <header className="project-bar"><span>Workspace</span><strong title={metadata?.project}>{project ?? 'Bragwave Studio'}</strong></header>
        <EditorTabs />
      </div>
      {loading ? <p className="view" role="status">Loading workspace…</p> : !metadata ? <p className="view" role="alert">{message}</p> :
        tabs.map(id => <section className="view" role="tabpanel" key={id} id={domId('panel', id)}
          aria-labelledby={domId('tab', id)} hidden={id !== active}>
          {id.startsWith('schema:') ? <SchemaView tab={id as Extract<Tab, `schema:${string}`>} /> : pages[id]}
        </section>)}
    </main>
  </div>
}

const root = document.getElementById('studio')
if (root) createRoot(root).render(<Dashboard />)
