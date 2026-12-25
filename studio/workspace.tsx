import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Background, Controls, Handle, Position, ReactFlow, type Connection, type Node as FlowNode, type NodeProps, type ReactFlowInstance } from '@xyflow/react'
import { ChevronDown, Code2, Database, Play, Plus, Save, Trash2 } from 'lucide-react'
import { compatible, databaseNode, nextPosition, orderedNodes, type FunctionNode, type Link } from '../src/function-project'
import { nodeCatalog, nodeKinds, type NodeKind } from '../src/nodes'
import type { Port } from '../src/node-kit'
import { requestExample } from '../src/request-schema'
import { InsertBuilder } from './insert-builder'
import { RequestBuilder } from './request-builder'
import { NodeSettings } from './node-settings'
import { Button } from './ui/button'
import { BottomPanel } from './ui/bottom-panel'
import { Dropdown } from './ui/dropdown'
import { CodePreview } from './ui/code-preview'
import { graphById, useStudio } from './state'

const linkId = (link: Link) => `${link.source}:${link.target}:${link.input}`

type CanvasNode = FlowNode<{ label: string; inputs: readonly Port[]; output: Port }, 'function'>

function GraphNode({ data, selected }: NodeProps<CanvasNode>) {
  return <div className={selected ? 'flow-node selected' : 'flow-node'}>
    {data.inputs.map((port, index) => <Handle key={port.id} id={port.id} type="target" position={Position.Top}
      style={{ left: ((index + 1) / (data.inputs.length + 1)) * 100 + '%' }} title={port.label} />)}
    <strong>{data.label}</strong>
    <small>{data.inputs.length ? data.inputs.map(port => port.label).join(' · ') : data.output.label}</small>
    {data.output.type !== 'response' && <Handle id={data.output.id} type="source" position={Position.Bottom} title={data.output.label} />}
  </div>
}

const nodeTypes = { function: GraphNode }

const actions = {
  save: { label: 'Save', icon: Save },
  plan: { label: 'Generate', icon: Code2 },
  test: { label: 'Test', icon: Play },
  run: { label: 'Run & save', icon: Play },
}

export function WorkflowView({ id, active, tabs }: { id: string; active: boolean; tabs: ReactNode }) {
  const { project, selected, trace, plan, busy, status, edit, select, run, open } = useStudio()
  const graph = graphById(project, id)
  const [edge, setEdge] = useState('')
  const [body, setBody] = useState<string | null>(null)
  const [problem, setProblem] = useState('')
  const [flow, setFlow] = useState<ReactFlowInstance<CanvasNode> | null>(null)
  const wrapper = useRef<HTMLDivElement>(null)
  const [action, setAction] = useState<keyof typeof actions>('save')
  const [panel, setPanel] = useState('Settings')
  const content = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (content.current) content.current.scrollTop = 0
  }, [panel, selected, edge])
  const count = graph?.nodes.length ?? 0
  useEffect(() => {
    const element = wrapper.current
    if (!flow || !active || !element) return
    let frame = 0
    const fit = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        frame = requestAnimationFrame(() => { if (element.clientWidth) void flow.fitView({ padding: 0.24 }) })
      })
    }
    const observer = new ResizeObserver(fit)
    observer.observe(element)
    fit()
    return () => { observer.disconnect(); cancelAnimationFrame(frame) }
  }, [flow, active, count])
  if (!graph) return null
  const node = graph.nodes.find(item => item.id === selected)
  const request = graph.nodes.find(item => item.kind === 'httpRequest')
  const example = JSON.stringify(requestExample(request?.fields ?? []), null, 2)
  const database = graph.nodes.some(item => nodeCatalog[item.kind].category === 'database')
  function test(action: 'test' | 'run') {
    setPanel('Test')
    try {
      const input = JSON.parse(body ?? example)
      setProblem('')
      void run(action, id, input).then(() => {
        if (useStudio.getState().current === 'api:' + id) setPanel('Results')
      })
    } catch { setProblem('Enter valid JSON in the test body.') }
  }
  const nodes: CanvasNode[] = [
    { id: databaseNode, type: 'function', position: { x: 0, y: 0 }, draggable: false, deletable: false,
      data: { label: 'PostgreSQL', inputs: [], output: { id: 'database', label: 'Shared connection', type: 'postgres' } } },
    ...graph.nodes.map(item => {
      const definition = nodeCatalog[item.kind]
      return { id: item.id, type: 'function' as const, position: item.position, selected: item.id === selected,
        deletable: false, data: { label: definition.title, inputs: definition.inputs, output: definition.output } }
    }),
  ]
  const edges = graph.links.map(link => ({ ...link, id: linkId(link), sourceHandle: link.source === databaseNode ? 'database' : nodeCatalog[graph.nodes.find(node => node.id === link.source)!.kind].output.id, targetHandle: link.input }))
  function update(change: (graph: NonNullable<ReturnType<typeof graphById>>) => void) {
    edit(project => {
      const current = graphById(project, id)
      if (current) change(current)
    })
  }
  const connections = graph.links.filter(link => edge ? linkId(link) === edge : link.source === selected || link.target === selected)
  function title(id: string) {
    const item = graph?.nodes.find(node => node.id === id)
    return item ? nodeCatalog[item.kind].title : 'PostgreSQL'
  }
  function disconnect(link: Link) {
    update(current => { current.links = current.links.filter(item => linkId(item) !== linkId(link)) })
    setEdge('')
  }
  function valid(connection: Pick<Connection, 'source' | 'target'> & { targetHandle?: string | null }) {
    const source = graph?.nodes.find(item => item.id === connection.source)
    const target = graph?.nodes.find(item => item.id === connection.target)
    if (!graph || busy || !compatible(connection.source === databaseNode ? databaseNode : source, target, connection.targetHandle ?? '')) return false
    const input = connection.targetHandle === 'database' ? 'database' : 'data'
    const links = graph.links.filter(link => link.target !== connection.target || link.input !== input)
    try {
      orderedNodes({ ...graph, links: [...links, { source: connection.source, target: connection.target, input }] })
      return true
    } catch { return false }
  }
  function add(kind: NodeKind) {
    const id = `node-${crypto.randomUUID()}`
    update(current => {
      const response = current.nodes.find(item => item.kind === 'httpResponse')
      const insert = kind === 'insert' && current.nodes.length === 2 && request && response
      const position = insert ? { x: request.position.x, y: (request.position.y + response.position.y) / 2 }
        : nextPosition(current.nodes)
      if (insert) {
        current.links = [
          { source: request.id, target: id, input: 'data' },
          { source: databaseNode, target: id, input: 'database' },
          { source: id, target: response.id, input: 'data' },
        ]
      }
      current.nodes.push({ id, kind, position, ...structuredClone(nodeCatalog[kind].defaults) } as FunctionNode)
    })
    setPanel('Settings')
    setEdge('')
    select(id)
  }

  let sqlPreview = ''
  if (node && nodeCatalog[node.kind].category === 'database') {
    try {
      const result = nodeCatalog[node.kind].template(node)
      if ('sql' in result) sqlPreview = result.sql
    } catch (error) { sqlPreview = error instanceof Error ? error.message : '' }
  }
  const selectedAction = action === 'run' && !database ? 'save' : action
  const { icon: Icon, label } = actions[selectedAction]
  const panels = ['Settings', 'Test', ...(trace || status && panel === 'Results' ? ['Results'] : []),
    ...(plan || status && panel === 'Code' ? ['Code'] : [])]
  function execute() {
    if (selectedAction === 'test' || selectedAction === 'run') return test(selectedAction)
    if (selectedAction === 'plan') setPanel('Code')
    void run(selectedAction, id)
  }
  return <div className="workflow-editor">
    <header className="workflow-toolbar">
      {tabs}
      <div className="action-control">
        <Button disabled={busy} onClick={execute}><Icon /> {label}</Button>
        <Dropdown label="Choose action" value={selectedAction} disabled={busy} trigger={<ChevronDown />}
          options={Object.entries(actions).filter(([key]) => key !== 'run' || database)
            .map(([value, item]) => ({ value, label: item.label }))}
          onChange={value => {
            setAction(value as keyof typeof actions)
            if (value === 'test' || value === 'run') setPanel('Test')
          }} />
      </div>
    </header>
    <div className="canvas-area">
      <Dropdown label="Add node" disabled={busy || count >= 32} trigger={<><Plus /> Add node <ChevronDown /></>}
        options={nodeKinds.filter(kind => !graph.nodes.some(item => item.kind === kind && kind.startsWith('http')))
          .map(kind => ({ value: kind, label: nodeCatalog[kind].title }))}
        onChange={kind => add(kind as NodeKind)} />
      <div className="graph" ref={wrapper} aria-label="API graph">
        <ReactFlow<CanvasNode> nodes={nodes} edges={edges} onInit={setFlow} nodeTypes={nodeTypes}
          nodesDraggable={!busy} nodesConnectable={!busy} connectOnClick isValidConnection={valid}
          onNodeClick={(_, node) => { setEdge(''); select(node.id); setPanel('Settings') }}
          onPaneClick={() => { setEdge(''); select('') }}
          onEdgeClick={(_, item) => { select(''); setEdge(item.id); setPanel('Settings') }}
          edgesFocusable={!busy} edgesReconnectable={false} deleteKeyCode={busy ? null : ['Backspace', 'Delete']}
          onConnect={connection => {
            if (!valid(connection)) return
            setEdge('')
            const input = connection.targetHandle === 'database' ? 'database' : 'data'
            update(graph => {
              graph.links = graph.links.filter(link => link.target !== connection.target || link.input !== input)
              graph.links.push({ source: connection.source, target: connection.target, input })
            })
          }}
          onNodesChange={moves => {
            if (!moves.some(move => move.type === 'position' && move.position)) return
            update(graph => {
              for (const move of moves) {
                if (move.type !== 'position' || !move.position) continue
                const node = graph.nodes.find(item => item.id === move.id)
                if (node) node.position = move.position
              }
            })
          }}
          onEdgesDelete={deleted => {
            setEdge('')
            update(graph => { graph.links = graph.links.filter(link => !deleted.some(edge => edge.id === linkId(link))) })
          }}>
          <Background color="#cdd6e5" gap={18} /><Controls showInteractive={false} />
        </ReactFlow>
      </div>
    </div>
    <BottomPanel>
      <nav className="panel-tabs" aria-label="Bottom panel">
        {panels.map(name => <Button variant="ghost" key={name} aria-pressed={panel === name}
          onClick={() => setPanel(name)}>{name}</Button>)}
        {busy && <span role="status">Working…</span>}
      </nav>
      <div className="panel-content" ref={content}>
        {status && <p className="panel-status" role="status">{status}</p>}
        {panel === 'Settings' && <div className="inspector">
          <div className="inspector-heading">
            <h2>{selected === databaseNode ? 'Global PostgreSQL' : node ? nodeCatalog[node.kind].title + ' settings' : edge ? 'Connection' : 'Node settings'}</h2>
            {node && node.kind !== 'httpRequest' && node.kind !== 'httpResponse' && <Button size="sm" variant="ghost" disabled={busy} onClick={() => {
              update(graph => { graph.nodes = graph.nodes.filter(item => item.id !== node.id)
                graph.links = graph.links.filter(link => link.source !== node.id && link.target !== node.id) })
              select('')
            }}><Trash2 /> Remove node</Button>}
          </div>
          <div className="settings-layout">
            <div className="settings-form">
        {selected === databaseNode ? <Button variant="outline" onClick={() => open('globals')}><Database /> Open Globals</Button>
          : node ? <fieldset disabled={busy} className="field">
            {node.kind === 'httpRequest' ? <RequestBuilder fields={node.fields} update={fields => update(graph => {
              const current = graph.nodes.find(item => item.id === node.id)
              if (current?.kind === 'httpRequest') current.fields = fields
            })} /> : node.kind === 'httpResponse' ? <label className="field">Success status
              <Dropdown label="Success status" value={String(node.status)} disabled={busy}
                options={[{ value: '200', label: '200 OK' }, { value: '201', label: '201 Created' }, { value: '202', label: '202 Accepted' }]}
                onChange={value => update(graph => {
                  const current = graph.nodes.find(item => item.id === node.id)
                  if (current?.kind === 'httpResponse') current.status = Number(value)
                })} />
              <p>Returns the connected JSON object. Query results appear under rows.</p>
            </label> : node.kind === 'insert' ? <InsertBuilder key={node.id} node={node}
              fields={graph.links.some(link => link.source === request?.id && link.target === node.id && link.input === 'data')
                ? request?.fields : undefined}
              update={settings => update(graph => {
                const index = graph.nodes.findIndex(item => item.id === node.id)
                if (index >= 0) graph.nodes[index] = { id: node.id, position: node.position, kind: 'insert', ...settings }
              })} /> : <NodeSettings controls={nodeCatalog[node.kind].controls} settings={node} update={(key, value) => update(graph => {
              const current = graph.nodes.find(item => item.id === node.id)
              if (current) Object.assign(current, { [key]: value })
            })} />}
            {sqlPreview && <CodePreview title="SQL preview" language="sql" code={sqlPreview} />}
          </fieldset> : !connections.length && <p>Select a node to edit it or a connection to disconnect it.</p>}
            </div>
            {connections.length > 0 && <aside className="connections">
              <h3>Connections</h3>
              {connections.map(link => <div className="connection-row" key={linkId(link)}>
                <span>{title(link.source)} → {title(link.target)}</span>
                <Button size="sm" variant="ghost" disabled={busy} onClick={() => disconnect(link)}>Disconnect</Button>
              </div>)}
            </aside>}
          </div>
        </div>}
        {panel === 'Test' && <div className="test-body">
          <div className="inspector-heading"><h2>Test request body</h2>
            <Button disabled={busy || body === null} variant="ghost" size="sm"
              onClick={() => { setBody(null); setProblem('') }}>Reset example</Button>
          </div>
          <textarea rows={6} aria-label="Test request body" spellCheck={false} disabled={busy} value={body ?? example}
            onChange={event => { setBody(event.target.value); setProblem('') }} />
          {problem && <p role="alert">{problem}</p>}
          {database && <p>Test rolls back writes. Run &amp; save commits them.</p>}
        </div>}
        {panel === 'Results' && trace?.map(step => step.error
          ? <p role="alert" key={step.id}>{step.id} · {step.error}</p>
          : <CodePreview key={step.id} title={title(step.id)} language="json"
            code={JSON.stringify(step.id === graph.nodes.find(node => node.kind === 'httpResponse')?.id
              ? step.rows?.[0] : step.rows, null, 2)} />)}
        {panel === 'Code' && plan && <>
          <div className="inspector-heading">
            <h2>Generated changes</h2>
            <Button disabled={busy || !plan.changes.length && !plan.install?.length}
              onClick={() => void run('apply', id)}>Apply files</Button>
          </div>
          {plan.install?.length ? <p>Install {plan.install.join(', ')}</p> : null}
          {plan.changes.map(change => change.after === null ? <p key={change.path}>Remove {change.path}</p>
            : <CodePreview key={change.path} title={change.path} code={change.after}
              language={change.path.endsWith('.json') ? 'json' : 'ts'} />)}
        </>}
      </div>
    </BottomPanel>
  </div>
}
