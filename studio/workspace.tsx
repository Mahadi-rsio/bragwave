import { useEffect, useRef, useState } from 'react'
import { Background, Controls, Handle, Position, ReactFlow, type Connection, type Node as FlowNode, type NodeProps, type ReactFlowInstance } from '@xyflow/react'
import { ChevronDown, Database, Play, Plus, Trash2 } from 'lucide-react'
import { compatible, databaseNode, nextPosition, orderedNodes, type FunctionNode, type Link } from '../src/function-project'
import { nodeCatalog, nodeKinds, type NodeKind } from '../src/nodes'
import type { Port } from '../src/node-kit'
import { requestExample } from '../src/request-schema'
import { InsertBuilder } from './insert-builder'
import { RequestBuilder } from './request-builder'
import { NodeSettings } from './node-settings'
import { Button } from './ui/button'
import { Card } from './ui/card'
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

export function WorkflowView({ id, active }: { id: string; active: boolean }) {
  const { project, selected, trace, plan, busy, status, edit, select, run, open } = useStudio()
  const graph = graphById(project, id)
  const [edge, setEdge] = useState('')
  const [body, setBody] = useState<string | null>(null)
  const [problem, setProblem] = useState('')
  const [flow, setFlow] = useState<ReactFlowInstance<CanvasNode> | null>(null)
  const wrapper = useRef<HTMLDivElement>(null)
  const menu = useRef<HTMLDetailsElement>(null)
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
    try {
      const input = JSON.parse(body ?? example)
      setProblem('')
      void run(action, id, input)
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
    if (menu.current) menu.current.open = false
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
  return <>
    <header className="page-heading"><div><h1>POST /api/{id}</h1>
      {database && <p>Requires a bearer token from BRAGWAVE_DATABASE_WRITE_TOKEN. Test rolls back writes. Run &amp; save commits them.</p>}</div>
      <div className="button-row">
        <Button disabled={busy} variant="outline" onClick={() => void run('save')}>Save</Button>
        <Button disabled={busy} variant="outline" onClick={() => test('test')}><Play /> Test</Button>
        {database && <Button disabled={busy} onClick={() => test('run')}><Play /> Run &amp; save</Button>}
        <Button disabled={busy} variant="outline" onClick={() => void run('plan', id)}>Generate route</Button>
      </div>
    </header>
    <div className="workflow-grid">
      <Card className="canvas-card"><div className="section-heading"><h2>Canvas</h2>
        <details className="node-menu" ref={menu}><summary><Plus size={15} /> Add node <ChevronDown size={14} /></summary>
          <div className="node-options">{nodeKinds.map(kind => <Button key={kind} size="sm" variant="ghost"
            disabled={busy || count >= 32 || (kind === 'httpRequest' || kind === 'httpResponse') && graph.nodes.some(item => item.kind === kind)} onClick={() => add(kind)}>{nodeCatalog[kind].title}</Button>)}</div>
        </details>
      </div>
      <div className="graph" ref={wrapper} aria-label="API graph">
        <ReactFlow<CanvasNode> nodes={nodes} edges={edges} onInit={setFlow} nodeTypes={nodeTypes}
          nodesDraggable={!busy} nodesConnectable={!busy} connectOnClick isValidConnection={valid}
          onNodeClick={(_, node) => { setEdge(''); select(node.id) }}
          onPaneClick={() => { setEdge(''); select('') }}
          onEdgeClick={(_, item) => { select(''); setEdge(item.id) }}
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
      </div></Card>
      <Card className="inspector">
        {connections.map(link => <div className="connection-row" key={linkId(link)}>
          <span>{title(link.source)} → {title(link.target)}</span>
          <Button size="sm" variant="outline" disabled={busy} onClick={() => disconnect(link)}>Disconnect</Button>
        </div>)}
        <h2>{selected === databaseNode ? 'Global PostgreSQL' : node ? nodeCatalog[node.kind].title + ' settings' : 'Node settings'}</h2>
        {selected === databaseNode ? <Button variant="outline" onClick={() => open('globals')}><Database /> Open Globals</Button>
          : node ? <fieldset disabled={busy} className="field">
            {node.kind === 'httpRequest' ? <RequestBuilder fields={node.fields} update={fields => update(graph => {
              const current = graph.nodes.find(item => item.id === node.id)
              if (current?.kind === 'httpRequest') current.fields = fields
            })} /> : node.kind === 'httpResponse' ? <label className="field">Success status
              <select value={node.status} onChange={event => update(graph => {
                const current = graph.nodes.find(item => item.id === node.id)
                if (current?.kind === 'httpResponse') current.status = Number(event.target.value)
              })}>
                <option value="200">200 OK</option><option value="201">201 Created</option><option value="202">202 Accepted</option>
              </select>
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
            {sqlPreview && <details><summary>SQL preview</summary><pre>{sqlPreview}</pre></details>}
            {node.kind !== 'httpRequest' && node.kind !== 'httpResponse' && <Button size="sm" variant="ghost" onClick={() => {
              update(graph => { graph.nodes = graph.nodes.filter(item => item.id !== node.id)
                graph.links = graph.links.filter(link => link.source !== node.id && link.target !== node.id) })
              select('')
            }}><Trash2 /> Remove node</Button>}
          </fieldset> : !connections.length && <p>Select a node to edit it or a connection to disconnect it.</p>}
      </Card>
    </div>
    <Card className="settings-card configured test-body">
      <label className="field">Test request body
        <textarea rows={4} spellCheck={false} disabled={busy} value={body ?? example} onChange={event => {
          setBody(event.target.value)
          setProblem('')
        }} />
      </label>
      {problem && <p role="alert">{problem}</p>}
      <div className="button-row">
        <Button disabled={busy} variant="outline" onClick={() => test('test')}><Play /> Test request</Button>
        <Button disabled={busy || body === null} variant="ghost" onClick={() => { setBody(null); setProblem('') }}>Reset example</Button>
      </div>
    </Card>
    {(trace || plan || status) && <Card className="settings-card configured">
      <p role="status">{status}</p>
      {trace?.map(step => <details open key={step.id}><summary>{step.id} · {step.error ? 'Error' : 'Result'}</summary>
        <pre>{step.error ?? JSON.stringify(step.id === graph.nodes.find(node => node.kind === 'httpResponse')?.id
          ? step.rows?.[0] : step.rows, null, 2)}</pre></details>)}
      {plan && <><h2>Generated changes</h2>{plan.install?.length ? <p>Install {plan.install.join(', ')}</p> : null}{plan.changes.map(change => <details key={change.path}>
        <summary>{change.path}</summary><pre>{change.after}</pre></details>)}
        <Button disabled={busy || !plan.changes.length && !plan.install?.length} onClick={() => void run('apply', id)}>Apply files</Button></>}
    </Card>}
  </>
}
