import { useEffect, useRef, useState } from 'react'
import { Background, Controls, Handle, Position, ReactFlow, type Connection, type Node as FlowNode, type NodeProps, type ReactFlowInstance } from '@xyflow/react'
import { ChevronDown, Database, Play, Plus, Trash2 } from 'lucide-react'
import { compatible, databaseNode, nextPosition, orderedNodes, type FunctionNode, type Link } from '../src/function-project'
import { nodeCatalog, nodeKinds, type NodeKind } from '../src/nodes'
import type { Port } from '../src/node-kit'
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
    <Handle id={data.output.id} type="source" position={Position.Bottom} title={data.output.label} />
  </div>
}

const nodeTypes = { function: GraphNode }

export function WorkflowView({ id, active }: { id: string; active: boolean }) {
  const { project, selected, trace, plan, busy, status, edit, select, run, open } = useStudio()
  const graph = graphById(project, id)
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
      const position = nextPosition(current.nodes)
      current.nodes.push({ id, kind, position, ...structuredClone(nodeCatalog[kind].defaults) } as FunctionNode)
    })
    if (menu.current) menu.current.open = false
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
    <header className="page-heading"><div><h1>{id}</h1><p>Test rolls back writes. Run &amp; save commits changes to PostgreSQL.</p></div>
      <div className="button-row">
        <Button disabled={busy} variant="outline" onClick={() => void run('save')}>Save</Button>
        <Button disabled={busy} variant="outline" onClick={() => void run('test', id)}><Play /> Test</Button>
        <Button disabled={busy} onClick={() => void run('run', id)}><Play /> Run &amp; save</Button>
        <Button disabled={busy} variant="outline" onClick={() => void run('plan', id)}>Generate TypeScript</Button>
      </div>
    </header>
    <div className="workflow-grid">
      <Card className="canvas-card"><div className="section-heading"><h2>Canvas</h2>
        <details className="node-menu" ref={menu}><summary><Plus size={15} /> Add node <ChevronDown size={14} /></summary>
          <div className="node-options">{nodeKinds.map(kind => <Button key={kind} size="sm" variant="ghost"
            disabled={busy || count >= 32} onClick={() => add(kind)}>{nodeCatalog[kind].title}</Button>)}</div>
        </details>
      </div>
      <div className="graph" ref={wrapper} aria-label="Function graph">
        <ReactFlow<CanvasNode> nodes={nodes} edges={edges} onInit={setFlow} nodeTypes={nodeTypes}
          nodesDraggable={!busy} nodesConnectable={!busy} connectOnClick isValidConnection={valid}
          onNodeClick={(_, node) => select(node.id)} onPaneClick={() => select('')}
          onConnect={connection => {
            if (!valid(connection)) return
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
          onEdgesDelete={deleted => update(graph => { graph.links = graph.links.filter(link => !deleted.some(edge => edge.id === linkId(link))) })}>
          <Background color="#cdd6e5" gap={18} /><Controls showInteractive={false} />
        </ReactFlow>
      </div></Card>
      <Card className="inspector">
        <h2>{selected === databaseNode ? 'Global PostgreSQL' : node ? nodeCatalog[node.kind].title + ' settings' : 'Node settings'}</h2>
        {selected === databaseNode ? <Button variant="outline" onClick={() => open('globals')}><Database /> Open Globals</Button>
          : node ? <fieldset disabled={busy} className="field">
            <NodeSettings controls={nodeCatalog[node.kind].controls} settings={node} update={(key, value) => update(graph => {
              const current = graph.nodes.find(item => item.id === node.id)
              if (current) Object.assign(current, { [key]: value })
            })} />
            {sqlPreview && <details><summary>SQL preview</summary><pre>{sqlPreview}</pre></details>}
            <Button size="sm" variant="ghost" onClick={() => {
              update(graph => { graph.nodes = graph.nodes.filter(item => item.id !== node.id)
                graph.links = graph.links.filter(link => link.source !== node.id && link.target !== node.id) })
              select('')
            }}><Trash2 /> Remove node</Button>
          </fieldset> : <p>Select a node to edit it.</p>}
      </Card>
    </div>
    {(trace || plan || status) && <Card className="settings-card configured">
      <p role="status">{status}</p>
      {trace?.map(step => <details open key={step.id}><summary>{step.id} · {step.error ? 'Error' : 'Result'}</summary>
        <pre>{step.error ?? JSON.stringify(step.rows, null, 2)}</pre></details>)}
      {plan && <><h2>Generated changes</h2>{plan.install?.length ? <p>Install {plan.install.join(', ')}</p> : null}{plan.changes.map(change => <details key={change.path}>
        <summary>{change.path}</summary><pre>{change.after}</pre></details>)}
        <Button disabled={busy || !plan.changes.length && !plan.install?.length} onClick={() => void run('apply', id)}>Apply files</Button></>}
    </Card>}
  </>
}
