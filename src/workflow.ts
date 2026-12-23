import { textSchema, textSettings, type ExtensionInstance } from './extensions.js'

type Port = { id: string; type: 'json' | 'text' }
export type FunctionDefinition = {
  label: string
  input?: Port
  output?: Port
  resource?: 'text-input-schema' | 'database'
}

export const functions = {
  request: { label: 'Text input', output: { id: 'body', type: 'json' } },
  validate: { label: 'Validate Text', input: { id: 'body', type: 'json' }, output: { id: 'text', type: 'text' }, resource: 'text-input-schema' },
  uppercase: { label: 'Uppercase', input: { id: 'text', type: 'text' }, output: { id: 'text', type: 'text' } },
  lowercase: { label: 'Lowercase', input: { id: 'text', type: 'text' }, output: { id: 'text', type: 'text' } },
  'save-text': { label: 'Save Text to Database', input: { id: 'text', type: 'text' }, output: { id: 'text', type: 'text' }, resource: 'database' },
  response: { label: 'JSON response', input: { id: 'text', type: 'text' } },
} as const satisfies Record<string, FunctionDefinition>

type Kind = keyof typeof functions
export type Node = {
  id: string
  kind: Kind
  position: { x: number; y: number }
  schema?: { instanceId: string; outputId: string }
}
export type Edge = { source: string; sourcePort: string; target: string; targetPort: string }
export type Workflow = { nodes: Node[]; edges: Edge[] }

const isId = (value: unknown): value is string => typeof value === 'string' && /^[a-z][a-z0-9-]{0,63}$/.test(value)
const isCoordinate = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= 100_000

export function readExtensions(value: unknown): ExtensionInstance[] {
  if (!Array.isArray(value) || value.length > 32) throw new Error('EXTENSIONS: provide up to 32 extension instances.')
  const ids = new Set<string>()
  return value.map(item => {
    if (!item || !isId(item.id) || ids.has(item.id) || item.extension !== textSchema.id || item.version !== textSchema.version) {
      throw new Error('EXTENSIONS: use a unique ID and a supported extension version.')
    }
    ids.add(item.id)
    return { id: item.id, extension: textSchema.id, version: textSchema.version, settings: textSettings(item.settings) }
  })
}

export function readWorkflow(value: unknown): Workflow {
  const flow = value as Partial<Workflow> | undefined
  if (!Array.isArray(flow?.nodes) || !Array.isArray(flow.edges) || flow.nodes.length > 32 || flow.edges.length > 32) {
    throw new Error('WORKFLOW: provide nodes and edges, with at most 32 of each.')
  }
  const ids = new Set<string>()
  const nodes = flow.nodes.map(node => {
    if (!node || !isId(node.id) || ids.has(node.id) || typeof node.kind !== 'string' || !Object.hasOwn(functions, node.kind) ||
        !isCoordinate(node.position?.x) || !isCoordinate(node.position?.y)) {
      throw new Error('WORKFLOW: invalid or duplicate function node.')
    }
    ids.add(node.id)
    const result: Node = { id: node.id, kind: node.kind, position: { x: node.position.x, y: node.position.y } }
    if (node.schema !== undefined) {
      if (node.kind !== 'validate' || !isId(node.schema?.instanceId) || !isId(node.schema.outputId)) {
        throw new Error('WORKFLOW: invalid schema reference.')
      }
      result.schema = { instanceId: node.schema.instanceId, outputId: node.schema.outputId }
    }
    return result
  })
  const edges = flow.edges.map(edge => {
    if (!edge || !isId(edge.source) || !isId(edge.target) || !isId(edge.sourcePort) || !isId(edge.targetPort)) {
      throw new Error('WORKFLOW: invalid port connection.')
    }
    return { source: edge.source, target: edge.target, sourcePort: edge.sourcePort, targetPort: edge.targetPort }
  })
  return { nodes, edges }
}

export function validateWorkflow(flow: Workflow, extensions: ExtensionInstance[], hasDatabase = false) {
  const nodes = new Map(flow.nodes.map(node => [node.id, node]))
  const outgoing = new Map<string, string>()
  const incoming = new Set<string>()
  for (const edge of flow.edges) {
    const source = nodes.get(edge.source)
    const target = nodes.get(edge.target)
    const output = source && functions[source.kind]
    const input = target && functions[target.kind]
    if (!output || !input || !('output' in output) || !('input' in input) ||
        output.output.id !== edge.sourcePort || input.input.id !== edge.targetPort || output.output.type !== input.input.type) {
      throw new Error('WORKFLOW: connect matching output and input ports.')
    }
    if (outgoing.has(edge.source) || incoming.has(edge.target)) throw new Error('WORKFLOW: branching is not available in this workflow.')
    outgoing.set(edge.source, edge.target)
    incoming.add(edge.target)
  }
  const roots = flow.nodes.filter(node => !incoming.has(node.id))
  const entry = roots[0]
  if (roots.length !== 1 || entry.kind !== 'request') throw new Error('WORKFLOW: start one connected chain at Text input.')
  const chain: Node[] = []
  const visited = new Set<string>()
  let current: Node | undefined = entry
  while (current) {
    if (visited.has(current.id)) throw new Error('WORKFLOW: cycles are not allowed.')
    visited.add(current.id)
    chain.push(current)
    current = nodes.get(outgoing.get(current.id) ?? '')
  }
  const operations = chain.slice(2, -1)
  if (chain.length !== nodes.size || chain[1]?.kind !== 'validate' || chain.at(-1)?.kind !== 'response' ||
      !operations.length || operations.some(node => node.kind !== 'uppercase' && node.kind !== 'lowercase' && node.kind !== 'save-text')) {
    throw new Error('WORKFLOW: connect Text input → Validate Text → Uppercase, Lowercase or Save Text to Database → JSON response.')
  }
  const reference = chain[1].schema
  const extension = reference?.outputId === 'input' && extensions.find(item => item.id === reference.instanceId)
  if (!extension) throw new Error('WORKFLOW: choose a Text Schema output in Validate Text settings.')
  const writes = operations.filter(node => node.kind === 'save-text').length
  if (writes && !hasDatabase) throw new Error('WORKFLOW: configure Database Connector before using Save Text to Database.')
  if (writes > 1) throw new Error('WORKFLOW: use at most one Save Text to Database node.')
  return { extension, operations: operations.map(node => node.kind), writes: writes === 1 }
}

export function legacyWorkflow(operation?: 'uppercase' | 'lowercase'): Workflow {
  if (!operation) return { nodes: [], edges: [] }
  return {
    nodes: [
      { id: 'request', kind: 'request', position: { x: 0, y: 0 } },
      { id: 'validate', kind: 'validate', position: { x: 0, y: 100 }, schema: { instanceId: 'text-schema', outputId: 'input' } },
      { id: operation, kind: operation, position: { x: 0, y: 200 } },
      { id: 'response', kind: 'response', position: { x: 0, y: 300 } },
    ],
    edges: [
      { source: 'request', sourcePort: 'body', target: 'validate', targetPort: 'body' },
      { source: 'validate', sourcePort: 'text', target: operation, targetPort: 'text' },
      { source: operation, sourcePort: 'text', target: 'response', targetPort: 'text' },
    ],
  }
}
