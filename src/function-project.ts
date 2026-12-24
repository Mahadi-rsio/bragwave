import { identifier, isNodeKind, nodeCatalog, type NodeKind } from './nodes.js'
import type { NodeField, NodeValue, NodeValues, Port } from './node-kit.js'

export const databaseNode = 'sqlite'
export type Value = NodeValue
export type Field = NodeField
type Point = { x: number; y: number }
export type FunctionNode = {
  [K in NodeKind]: { id: string; kind: K; position: Point } & (typeof nodeCatalog)[K]['defaults']
}[NodeKind]
export type Link = { source: string; target: string; input: 'database' | 'data' }
export type FunctionGraph = { id: string; nodes: FunctionNode[]; links: Link[] }
export type Column = { name: string; type: 'TEXT' | 'INTEGER' | 'REAL' | 'BOOLEAN'; required: boolean }
export type Table = { name: string; columns: Column[] }
export type FunctionProject = { version: 1; path: string; functions: FunctionGraph[]; table: Table }

export const functionProjectFile = '.bragwave/functions.json'
export const functionDefaults: FunctionProject = {
  version: 1, path: '.bragwave/studio.sqlite', functions: [],
  table: { name: 'items', columns: [{ name: 'name', type: 'TEXT', required: true }] },
}

export function createFunction(id: string): FunctionGraph {
  return { id, nodes: [], links: [] }
}

export const functionName = /^[a-z][a-z0-9-]{0,62}$/
const columnTypes = ['TEXT', 'INTEGER', 'REAL', 'BOOLEAN']

export function tableSql(table: Table) {
  if (!identifier.test(table.name) || table.name.toLowerCase().startsWith('sqlite_') || !table.columns.length ||
      table.columns.length > 32 || new Set(table.columns.map(column => column.name.toLowerCase())).size !== table.columns.length ||
      table.columns.some(column => !identifier.test(column.name) || !columnTypes.includes(column.type) || typeof column.required !== 'boolean')) {
    throw new Error('Enter a table name and up to 32 unique column names using letters, digits and underscores.')
  }
  return `CREATE TABLE IF NOT EXISTS "${table.name}" (\n${table.columns.map(column =>
    `  "${column.name}" ${column.type === 'BOOLEAN' ? 'INTEGER' : column.type}${column.required ? ' NOT NULL' : ''}${column.type === 'BOOLEAN' ? ` CHECK ("${column.name}" IN (0, 1))` : ''}`,
  ).join(',\n')}\n);`
}

export function compatible(source: FunctionNode | 'sqlite' | undefined, target: FunctionNode | undefined, input: string) {
  if (!target || !source || (source !== 'sqlite' && source.id === target.id)) return false
  const type = source === 'sqlite' ? 'sqlite' : source && nodeCatalog[source.kind].output.type
  const inputs: readonly Port[] = nodeCatalog[target.kind].inputs
  return inputs.some(port => port.id === input && (port.type === type || port.accepts?.includes(type)))
}

export function parseFunctionProject(body: string): FunctionProject {
  if (Buffer.byteLength(body) > 64 * 1024) throw new Error('Keep the function project below 64 KiB.')
  const project = JSON.parse(body) as FunctionProject
  if (project?.version !== 1 || typeof project.path !== 'string' || !/\.sqlite[3]?$/.test(project.path) ||
      project.path.split('/').some(part => !/^[A-Za-z0-9_.-]+$/.test(part) || part === '..' || part === '.')) {
    throw new Error('Use a project-relative SQLite file path such as .bragwave/studio.sqlite.')
  }
  if (!Array.isArray(project.functions) || project.functions.length > 32 || !Array.isArray(project.table?.columns) ||
      typeof project.table.name !== 'string') throw new Error('Invalid function project.')
  for (const column of project.table.columns) {
    if (!column || typeof column.name !== 'string' || !columnTypes.includes(column.type) || typeof column.required !== 'boolean') {
      throw new Error('Invalid table column.')
    }
  }
  const ids = new Set<string>()
  for (const graph of project.functions) {
    if (!graph || typeof graph.id !== 'string' || !functionName.test(graph.id) || ids.has(graph.id) ||
        !Array.isArray(graph.nodes) || graph.nodes.length > 32 || !Array.isArray(graph.links) || graph.links.length > 64) {
      throw new Error('Use a unique function name and up to 32 nodes.')
    }
    ids.add(graph.id)
    const nodeIds = new Set<string>([databaseNode])
    for (const node of graph.nodes) {
      if (!node || typeof node.id !== 'string' || !functionName.test(node.id) || nodeIds.has(node.id) ||
          !Number.isFinite(node.position?.x) || !Number.isFinite(node.position?.y)) throw new Error('Invalid function node.')
      nodeIds.add(node.id)
      if (!isNodeKind(node.kind) || !nodeCatalog[node.kind].validate(node)) {
        if (node.kind === 'json') throw new Error(`${node.id}: enter a valid JSON object with up to 32 named fields and valid extra fields.`)
        throw new Error(`${node.id}: invalid node settings.`)
      }
    }
    const targets = new Set<string>()
    for (const link of graph.links) {
      const from = graph.nodes.find(node => node.id === link?.source)
      const to = graph.nodes.find(node => node.id === link?.target)
      if (!link || !to || targets.has(`${to.id}:${link.input}`) ||
          !compatible(link.source === databaseNode ? databaseNode : from, to, link.input)) {
        throw new Error('Connect SQLite to Database, object values to Values, or rows and objects to JSON Input.')
      }
      targets.add(`${to.id}:${link.input}`)
    }
    orderedNodes(graph)
  }
  return project
}

export function orderedNodes(graph: FunctionGraph) {
  const ordered: FunctionNode[] = []
  const visiting = new Set<string>()
  const visited = new Set<string>()
  function visit(node: FunctionNode) {
    if (visited.has(node.id)) return
    if (visiting.has(node.id)) throw new Error(`${node.id}: workflow connections cannot contain a cycle.`)
    visiting.add(node.id)
    for (const link of graph.links.filter(link => link.target === node.id && link.source !== databaseNode)) {
      const source = graph.nodes.find(item => item.id === link.source)
      if (source) visit(source)
    }
    visiting.delete(node.id)
    visited.add(node.id)
    ordered.push(node)
  }
  graph.nodes.forEach(visit)
  return ordered
}

export type Step =
  | { kind: 'data' | 'json'; id: string; source?: string; values: NodeValues; expose: boolean }
  | { kind: 'query'; id: string; source?: string; sql: string }

export function executable(graph: FunctionGraph): Step[] {
  if (!graph.nodes.length) throw new Error('Add a node before running the function.')
  const known = new Map<string, NodeValues>()
  return orderedNodes(graph).map(node => {
    const definition = nodeCatalog[node.kind]
    for (const port of definition.inputs) {
      if (port.required && !graph.links.some(link => link.target === node.id && link.input === port.id)) {
        throw new Error(port.id === 'database'
          ? `${node.id}: connect the SQLite database port.` : `${node.id}: connect the Values port to a Data or JSON node.`)
      }
    }
    const source = graph.links.find(link => link.target === node.id && link.input === 'data')?.source
    const upstream = source ? known.get(source) : {}
    try {
      const result = upstream === undefined ? definition.template(node) : definition.prepare(node, upstream)
      if ('sql' in result) return { kind: 'query', id: node.id, source, sql: result.sql }
      if (upstream !== undefined) known.set(node.id, result.object)
      const own = definition.prepare(node)
      if ('object' in own) return {
        kind: node.kind === 'json' ? 'json' : 'data', id: node.id, source, values: own.object,
        expose: !graph.links.some(link => link.source === node.id),
      }
    } catch (error) {
      throw new Error(`${node.id}: ${error instanceof Error ? error.message : 'Invalid node settings.'}`)
    }
    throw new Error(`${node.id}: invalid operation.`)
  })
}

export function nextPosition(nodes: FunctionNode[]) {
  for (let slot = 0; ; slot++) {
    const position = { x: (slot % 4) * 180, y: 130 + Math.floor(slot / 4) * 115 }
    if (!nodes.some(node => Math.abs(node.position.x - position.x) < 155 && Math.abs(node.position.y - position.y) < 95)) return position
  }
}
