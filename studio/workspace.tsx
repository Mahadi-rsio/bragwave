import { useEffect, useRef, useState } from 'react'
import {
  Background, Controls, Handle, Position, ReactFlow,
  type Edge as FlowEdge, type Node as FlowNode, type NodeProps, type ReactFlowInstance,
} from '@xyflow/react'
import { Box, ChevronLeft, Plus, Trash2, Workflow as WorkflowIcon } from 'lucide-react'
import { functions, type Edge, type FunctionDefinition, type Node } from '../src/workflow'
import { Button } from './ui/button'
import { Card } from './ui/card'
import { Label } from './ui/label'
import { useStudio } from './state'

const edgeId = (edge: Edge) => `${edge.source}:${edge.sourcePort}>${edge.target}:${edge.targetPort}`
type GraphNode = FlowNode<FunctionDefinition & Record<string, unknown>, 'function'>

function FunctionNode({ data, selected }: NodeProps<GraphNode>) {
  return <div className={selected ? 'flow-node selected' : 'flow-node'}>
    {data.input && <Handle id={data.input.id} type="target" position={Position.Top} title={data.input.type} />}
    <strong>{data.label}</strong>
    <small>{[data.input?.type, data.output?.type].filter(Boolean).join(' → ')}</small>
    {data.output && <Handle id={data.output.id} type="source" position={Position.Bottom} title={data.output.type} />}
  </div>
}

const nodeTypes = { function: FunctionNode }

function canConnect(connection: Pick<FlowEdge, 'source' | 'target' | 'sourceHandle' | 'targetHandle'>) {
  const { draft, busy } = useStudio.getState()
  const { source, target, sourceHandle, targetHandle } = connection
  if (!draft || busy === 'apply' || source === target) return false
  const from = draft.workflow.nodes.find(node => node.id === source)
  const to = draft.workflow.nodes.find(node => node.id === target)
  const output: FunctionDefinition | undefined = from && functions[from.kind]
  const input: FunctionDefinition | undefined = to && functions[to.kind]
  if (!output?.output || !input?.input || output.output.id !== sourceHandle ||
      input.input.id !== targetHandle || output.output.type !== input.input.type) return false
  const edges = draft.workflow.edges.filter(edge => edge.source !== source && edge.target !== target)
  const visited = new Set<string>()
  let current: string | undefined = target
  while (current && !visited.has(current)) {
    if (current === source) return false
    visited.add(current)
    current = edges.find(edge => edge.source === current)?.target
  }
  return true
}

function Inspector() {
  const { draft, nodeId, edit, selectNode, busy, open } = useStudio()
  const selected = draft?.workflow.nodes.find(node => node.id === nodeId)
  if (!draft || !selected) return null
  const disabled = busy === 'apply'
  const update = (change: (node: Node) => void) => edit(value => {
    const node = value.workflow.nodes.find(node => node.id === nodeId)
    if (node) change(node)
  })
  return <Card className="inspector">
    <h2>{functions[selected.kind].label} settings</h2>
    {selected.kind === 'validate' && <div className="field">
      <Label htmlFor="schema-output">Text schema</Label>
      <select id="schema-output" disabled={disabled} value={selected.schema?.instanceId ?? ''}
        onChange={event => update(node => {
          if (event.target.value) node.schema = { instanceId: event.target.value, outputId: 'input' }
          else delete node.schema
        })}>
        <option value="">Choose a schema</option>
        {draft.extensions.map(item => <option key={item.id} value={item.id}>{item.id}</option>)}
      </select>
      {draft.extensions.length === 0 && <Button variant="outline" onClick={() => open('schema:new')}>Configure a text schema</Button>}
    </div>}
    {selected.kind === 'save-text' && <div className="field">
      <p>Uses the configured database. Apply the generated SQL and set BRAGWAVE_DATABASE_WRITE_TOKEN on the server before calling this route.</p>
      <Button variant="outline" onClick={() => open('database')}>Open Database Connector</Button>
    </div>}
    {(selected.kind === 'uppercase' || selected.kind === 'lowercase') && <div className="field">
      <Label htmlFor="transform-operation">Text case</Label>
      <select id="transform-operation" value={selected.kind} disabled={disabled} onChange={event => {
        const operation = event.target.value === 'lowercase' ? 'lowercase' : 'uppercase'
        update(node => { node.kind = operation })
      }}><option value="uppercase">Uppercase</option><option value="lowercase">Lowercase</option></select>
    </div>}
    <div className="inspector-actions">
      {draft.workflow.edges.filter(edge => edge.source === nodeId || edge.target === nodeId).map(edge => {
        const other = draft.workflow.nodes.find(node => node.id === (edge.source === nodeId ? edge.target : edge.source))
        return <Button key={edgeId(edge)} variant="ghost" size="sm" disabled={disabled} onClick={() => edit(value => {
          value.workflow.edges = value.workflow.edges.filter(item => edgeId(item) !== edgeId(edge))
        })}>Disconnect {other ? functions[other.kind].label : 'node'}</Button>
      })}
      <Button variant="ghost" size="sm" disabled={disabled} onClick={() => {
        edit(value => {
          value.workflow.nodes = value.workflow.nodes.filter(node => node.id !== nodeId)
          value.workflow.edges = value.workflow.edges.filter(edge => edge.source !== nodeId && edge.target !== nodeId)
        })
        selectNode(null)
      }}><Trash2 /> Remove node</Button>
    </div>
  </Card>
}

function Palette() {
  const { draft, metadata, busy, edit, addPlugin, addDatabaseStep, open, selectNode, showPalette } = useStudio()
  if (!draft || !metadata) return null
  return <Card className="palette">
    <div className="section-heading">
      <h2>Functions</h2>
      <Button className="mobile-back" size="sm" variant="ghost" onClick={() => showPalette(false)}><ChevronLeft /> Canvas</Button>
    </div>
    <div className="function-list">{(Object.keys(functions) as Node['kind'][]).map(kind => (
      kind === 'save-text' ? <Button variant="outline" key={kind} disabled={busy === 'apply' || draft.workflow.nodes.length >= 32}
        onClick={() => draft.database ? addDatabaseStep() : open('database')}><Plus /> {functions[kind].label}</Button> :
      <Button variant="outline" key={kind} disabled={busy === 'apply' || draft.workflow.nodes.length >= 32} onClick={() => {
        const id = `node-${crypto.randomUUID()}`
        edit(value => {
          const last = value.workflow.nodes.at(-1)
          value.workflow.nodes.push({ id, kind, position: last ? { x: last.position.x, y: last.position.y + 110 } : { x: 0, y: 0 } })
          if (!value.plugins.includes('text-transform')) value.plugins.push('text-transform')
        })
        selectNode(id)
        showPalette(false)
      }}><Plus /> {functions[kind].label}</Button>
    ))}</div>
    <details className="standalone">
      <summary>Standalone functions</summary>
      {(['health-check', 'text-stats', 'database-check', 'database-notes'] as const).map(plugin => {
        const added = draft.plugins.includes(plugin)
        const needsDatabase = plugin.startsWith('database-') && !draft.plugins.includes('database')
        return <div className="standalone-item" key={plugin}>
          <span>{metadata.plugins[plugin].title}</span>
          {added ? <span className="badge">Added</span> : <Button size="sm" variant="outline" disabled={busy === 'apply'}
            onClick={() => needsDatabase ? open('database') : addPlugin(plugin)}>
            {needsDatabase ? 'Set up database' : 'Add'}
          </Button>}
        </div>
      })}
    </details>
  </Card>
}

export function WorkflowView({ active }: { active: boolean }) {
  const { draft, nodeId, edit, paletteOpen, showPalette, open, preview, selectNode, busy, startText } = useStudio()
  const wrapper = useRef<HTMLDivElement>(null)
  const [flow, setFlow] = useState<ReactFlowInstance<GraphNode> | null>(null)
  const nodes = draft?.workflow.nodes ?? []
  useEffect(() => {
    const element = wrapper.current
    if (!element || !flow || !active || !nodes.length || paletteOpen) return
    let frame = 0
    function fit() {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        frame = requestAnimationFrame(() => {
          if (element?.clientWidth && element.clientHeight) void flow?.fitView({ padding: 0.2 })
        })
      })
    }
    const observer = new ResizeObserver(fit)
    observer.observe(element)
    fit()
    return () => { observer.disconnect(); cancelAnimationFrame(frame) }
  }, [active, flow, nodes.length, paletteOpen])
  if (!draft) return null
  const edges = draft.workflow.edges.map(edge => ({
    ...edge, id: edgeId(edge), sourceHandle: edge.sourcePort, targetHandle: edge.targetPort,
  }))
  return <>
    <header className="page-heading">
      <div><h1>Workflow</h1><p>Connect functions to generate a Next.js route.</p></div>
      <Button onClick={() => { open('changes'); void preview() }}>Review changes</Button>
    </header>
    <div className="workflow-grid" data-palette={paletteOpen}>
      <Card className="canvas-card">
        <div className="section-heading"><h2>Canvas</h2><Button className="show-palette" variant="outline" size="sm" onClick={() => showPalette(true)}><Plus /> Add function</Button></div>
        <div className="graph" ref={wrapper} aria-label="Function graph">
          <ReactFlow<GraphNode>
            nodes={nodes.map(node => ({ id: node.id, position: node.position, type: 'function', data: { ...functions[node.kind] }, selected: node.id === nodeId, deletable: false }))}
            edges={edges} nodeTypes={nodeTypes} onInit={setFlow} minZoom={0.3} connectOnClick
            nodesDraggable={busy !== 'apply'} nodesConnectable={busy !== 'apply'} isValidConnection={canConnect}
            onNodeClick={(_, node) => selectNode(node.id)} onPaneClick={() => selectNode(null)}
            onNodesChange={updates => {
              const moves = updates.filter(update => update.type === 'position' && update.position)
              if (moves.length) edit(value => {
                for (const move of moves) {
                  if (move.type !== 'position' || !move.position) continue
                  const node = value.workflow.nodes.find(item => item.id === move.id)
                  if (node) node.position = move.position
                }
              })
            }}
            onConnect={connection => {
              if (!canConnect(connection) || !connection.sourceHandle || !connection.targetHandle) return
              const { source, target, sourceHandle: sourcePort, targetHandle: targetPort } = connection
              edit(value => {
                value.workflow.edges = value.workflow.edges.filter(edge => edge.source !== source && edge.target !== target)
                value.workflow.edges.push({ source, target, sourcePort, targetPort })
              })
            }}
            onEdgesDelete={removed => edit(value => {
              const ids = new Set(removed.map(edge => edge.id))
              value.workflow.edges = value.workflow.edges.filter(edge => !ids.has(edgeId(edge)))
            })}
          ><Background color="#cdd6e5" gap={18} /><Controls showInteractive={false} /></ReactFlow>
          {!nodes.length && <div className="empty-workflow"><div>
            <span className="tile-icon"><WorkflowIcon size={22} /></span>
            <h3>Build your first workflow</h3>
            <p>Start with connected functions, or add your own.</p>
            <Button disabled={busy === 'apply'} onClick={startText}><Box /> Start with Text Transform</Button>
          </div></div>}
        </div>
        {nodes.length > 0 && <p className="canvas-note">Connect matching ports. Select a node to edit its settings below.</p>}
      </Card>
      <Palette />
      <Inspector />
    </div>
  </>
}
