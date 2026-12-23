import { useEffect, useRef, useState } from 'react'
import { Background, Controls, Handle, Position, ReactFlow, type Connection, type Node as FlowNode, type NodeProps, type ReactFlowInstance } from '@xyflow/react'
import { Database, Play, Plus, Trash2 } from 'lucide-react'
import { databaseNode, type Field, type FunctionNode, type Link, type Value } from '../src/function-project'
import { Button } from './ui/button'
import { Card } from './ui/card'
import { Input } from './ui/input'
import { Label } from './ui/label'
import { Switch } from './ui/switch'
import { graphById, useStudio } from './state'

type CanvasNode = FlowNode<{ label: string; kind: 'database' | 'data' | 'query' }, 'function'>
const linkId = (link: Link) => `${link.source}:${link.target}:${link.input}`

function GraphNode({ data, selected }: NodeProps<CanvasNode>) {
  return <div className={selected ? 'flow-node selected' : 'flow-node'}>
    {data.kind === 'query' && <>
      <Handle id="database" type="target" position={Position.Top} style={{ left: '25%' }} title="Database" />
      <Handle id="data" type="target" position={Position.Top} style={{ left: '75%' }} title="Values" />
    </>}
    <strong>{data.label}</strong>
    <small>{data.kind === 'query' ? 'Database · Values' : data.kind === 'database' ? 'Shared connection' : 'Values'}</small>
    {data.kind !== 'query' && <Handle id={data.kind} type="source" position={Position.Bottom} title={data.kind} />}
  </div>
}

const nodeTypes = { function: GraphNode }

function newField(fields: Field[]): Field {
  let name = 'value'
  for (let i = 2; fields.some(field => field.name === name); i++) name = `value${i}`
  return { name, value: '' }
}

function DataEditor({ fields, update }: { fields: Field[]; update: (fields: Field[]) => void }) {
  function editField(index: number, next: Partial<Field>) {
    update(fields.map((field, i) => i === index ? { ...field, ...next } : field))
  }
  return <div className="data-editor">
    {fields.map((field, index) => <div className="record-row" key={index}>
      <Input aria-label={`Field ${index + 1} name`} value={field.name} onChange={event => editField(index, { name: event.target.value })} />
      <select aria-label={`Field ${index + 1} type`} value={typeof field.value} onChange={event => {
        const defaults: Record<string, Value> = { string: '', number: 0, boolean: false }
        editField(index, { value: defaults[event.target.value] })
      }}><option>string</option><option>number</option><option>boolean</option></select>
      {typeof field.value === 'boolean' ? <Switch aria-label={`Field ${index + 1} value`} checked={field.value}
        onCheckedChange={value => editField(index, { value })} />
        : <Input aria-label={`Field ${index + 1} value`} type={typeof field.value === 'number' ? 'number' : 'text'}
          value={field.value} onChange={event => editField(index, { value: event.target.type === 'number' ? Number(event.target.value) : event.target.value })} />}
      <Button size="icon" variant="ghost" aria-label={`Remove field ${index + 1}`}
        onClick={() => update(fields.filter((_, i) => i !== index))}><Trash2 /></Button>
    </div>)}
    <Button variant="outline" size="sm" disabled={fields.length >= 32} onClick={() => update([...fields, newField(fields)])}><Plus /> Add field</Button>
  </div>
}

export function WorkflowView({ id, active }: { id: string; active: boolean }) {
  const { project, selected, trace, plan, busy, status, edit, select, run, open } = useStudio()
  const graph = graphById(project, id)
  const [flow, setFlow] = useState<ReactFlowInstance<CanvasNode> | null>(null)
  const wrapper = useRef<HTMLDivElement>(null)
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
    { id: databaseNode, type: 'function', position: { x: -100, y: 0 }, data: { label: 'SQLite', kind: 'database' }, draggable: false, deletable: false },
    ...graph.nodes.map(item => ({
      id: item.id, type: 'function' as const, position: item.position, selected: item.id === selected, deletable: false,
      data: { label: item.kind === 'data' ? 'Data' : 'Query', kind: item.kind },
    })),
  ]
  const edges = graph.links.map(link => ({ ...link, id: linkId(link), sourceHandle: link.input, targetHandle: link.input }))
  function update(change: (graph: NonNullable<ReturnType<typeof graphById>>) => void) {
    edit(project => {
      const current = graphById(project, id)
      if (current) change(current)
    })
  }
  function valid(connection: Pick<Connection, 'source' | 'target'> & { targetHandle?: string | null }) {
    const source = graph?.nodes.find(item => item.id === connection.source)
    return Boolean(!busy && graph?.nodes.some(item => item.id === connection.target && item.kind === 'query') &&
      (connection.targetHandle === 'database' && connection.source === databaseNode ||
        connection.targetHandle === 'data' && source?.kind === 'data'))
  }
  function add(kind: FunctionNode['kind']) {
    const id = `node-${crypto.randomUUID()}`
    update(current => {
      const position = { x: kind === 'data' ? 120 : 10, y: kind === 'data' ? 0 : 130 + 90 * current.nodes.filter(item => item.kind === 'query').length }
      current.nodes.push(kind === 'data' ? { id, kind, position, fields: [{ name: 'name', value: 'Example' }] }
        : { id, kind, position, sql: 'SELECT 1 AS ready' })
    })
    select(id)
  }
  return <>
    <header className="page-heading"><div><h1>{id}</h1><p>Connect SQLite and optional Data values to each Query.</p></div>
      <div className="button-row">
        <Button disabled={busy} variant="outline" onClick={() => void run('save')}>Save</Button>
        <Button disabled={busy} variant="outline" onClick={() => void run('test', id)}><Play /> Test</Button>
        <Button disabled={busy} onClick={() => void run('plan', id)}>Generate TypeScript</Button>
      </div>
    </header>
    <div className="workflow-grid">
      <Card className="canvas-card"><div className="section-heading"><h2>Canvas</h2><div className="button-row">
        <Button size="sm" variant="outline" disabled={busy || count >= 32} onClick={() => add('data')}><Plus /> Data</Button>
        <Button size="sm" variant="outline" disabled={busy || count >= 32} onClick={() => add('query')}><Plus /> Query</Button>
      </div></div>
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
        <h2>{selected === databaseNode ? 'Global SQLite' : node?.kind === 'data' ? 'Data values' : node?.kind === 'query' ? 'SQL query' : 'Node settings'}</h2>
        {selected === databaseNode ? <Button variant="outline" onClick={() => open('globals')}><Database /> Open Globals</Button>
          : node ? <fieldset disabled={busy} className="field">
            {node.kind === 'data' ? <DataEditor fields={node.fields} update={fields => update(graph => {
              const current = graph.nodes.find(item => item.id === node.id)
              if (current?.kind === 'data') current.fields = fields
            })} /> : <><Label htmlFor={`sql-${id}`}>SQL statement</Label>
              <textarea id={`sql-${id}`} value={node.sql} rows={5} onChange={event => update(graph => {
                const current = graph.nodes.find(item => item.id === node.id)
                if (current?.kind === 'query') current.sql = event.target.value
              })} />
              <p>Use named values such as <code>$name</code> from a connected Data node.</p>
            </>}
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
      {plan && <><h2>Generated changes</h2>{plan.changes.map(change => <details key={change.path}>
        <summary>{change.path}</summary><pre>{change.after}</pre></details>)}
        <Button disabled={busy || !plan.changes.length} onClick={() => void run('apply', id)}>Apply files</Button></>}
    </Card>}
  </>
}
