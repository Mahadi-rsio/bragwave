import { identifier, isNodeKind, nodeCatalog, nodeKinds, type NodeKind } from './nodes.js'
import type { NodeField, NodeValue, NodeValues, Port } from './node-kit.js'

export const databaseNode = 'postgres'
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
export type FunctionProject = { version: 2; functions: FunctionGraph[]; table: Table }

export const functionProjectFile = '.bragwave/functions.json'
export const functionDefaults: FunctionProject = {
  version: 2, functions: [],
  table: { name: 'items', columns: [{ name: 'name', type: 'TEXT', required: true }] },
}

export type ApiProject = { version: 1; apis: FunctionGraph[]; table: Table }
export const apiProjectFile = '.bragwave/apis.json'

export function createApi(id: string): FunctionGraph {
  return {
    id,
    nodes: [
      { id: 'request', kind: 'httpRequest', position: { x: 195, y: 0 }, ...structuredClone(nodeCatalog.httpRequest.defaults) },
      { id: 'response', kind: 'httpResponse', position: { x: 195, y: 260 }, status: 200 },
    ],
    links: [],
  }
}

export function apiDefaults(legacy?: FunctionProject): ApiProject {
  const apis: FunctionGraph[] = []
  for (const graph of legacy?.functions ?? []) {
    // Only migrate simple flows whose JSON output wraps the upstream rows.
    const data = graph.nodes.find(node => node.kind === 'data')
    const json = graph.nodes.find(node => node.kind === 'json')
    if (data?.kind !== 'data' || json?.kind !== 'json' || json.fields?.length ||
        json.json.trim() !== '{}' || graph.nodes.some(node => node !== data && node !== json && nodeCatalog[node.kind].category !== 'database')) continue
    if (!graph.links.some(link => link.target === json.id) || graph.links.some(link => link.source === json.id)) continue
    const fields = data.fields.map(field => ({
      name: field.name, type: typeof field.value as 'string' | 'number' | 'boolean', required: true,
    }))
    const nodes = graph.nodes.map(node => {
      if (node === data) return { id: node.id, position: node.position, kind: 'httpRequest' as const, fields }
      if (node === json) return { id: node.id, position: node.position, kind: 'httpResponse' as const, status: 200 }
      return node
    })
    apis.push({ ...graph, nodes })
  }
  return { version: 1, apis, table: legacy?.table ?? functionDefaults.table }
}

export const functionName = /^[a-z][a-z0-9-]{0,62}$/
const columnTypes = ['TEXT', 'INTEGER', 'REAL', 'BOOLEAN']

export function tableSql(table: Table) {
  if (!identifier.test(table.name) || table.name.toLowerCase().startsWith('pg_') || !table.columns.length ||
      table.columns.length > 32 || new Set(table.columns.map(column => column.name.toLowerCase())).size !== table.columns.length ||
      table.columns.some(column => !identifier.test(column.name) || !columnTypes.includes(column.type) || typeof column.required !== 'boolean')) {
    throw new Error('Enter a table name and up to 32 unique column names using letters, digits and underscores.')
  }
  return `CREATE TABLE IF NOT EXISTS "${table.name}" (\n${table.columns.map(column =>
    `  "${column.name}" ${column.type}${column.required ? ' NOT NULL' : ''}`,
  ).join(',\n')}\n);`
}

export function compatible(source: FunctionNode | 'postgres' | undefined, target: FunctionNode | undefined, input: string) {
  if (!target || !source || (source !== 'postgres' && source.id === target.id)) return false
  const type = source === 'postgres' ? 'postgres' : source && nodeCatalog[source.kind].output.type
  const inputs: readonly Port[] = nodeCatalog[target.kind].inputs
  return inputs.some(port => port.id === input && (port.type === type || port.accepts?.includes(type)))
}

export function parseApiProject(body: string): ApiProject {
  const project = parseGraphs(body, true)
  return { version: 1, apis: project.functions, table: project.table }
}

export function parseFunctionProject(body: string): FunctionProject {
  return parseGraphs(body, false)
}

function parseGraphs(body: string, api: boolean): FunctionProject {
  if (Buffer.byteLength(body) > 64 * 1024) throw new Error('Keep the project below 64 KiB.')
  const source = JSON.parse(body)
  if (api && (source?.version !== 1 || Object.keys(source).some(key => !['version', 'apis', 'table'].includes(key)))) {
    throw new Error('Use a version 1 API project.')
  }
  const legacy = !api && source?.version === 1
  if (!api && ((!legacy && source?.version !== 2) || Object.keys(source).some(key =>
    !['version', 'functions', 'table'].includes(key) && !(legacy && key === 'path')))) {
    throw new Error('Use a version 2 function project with server-side DATABASE_URL configuration.')
  }
  const project: FunctionProject = { version: 2, functions: api ? source.apis : source.functions, table: source.table }
  if (!Array.isArray(project.functions) || project.functions.length > 32 || !Array.isArray(project.table?.columns) ||
      typeof project.table.name !== 'string') throw new Error('Invalid workflow project.')
  for (const column of project.table.columns) {
    if (!column || typeof column.name !== 'string' || !columnTypes.includes(column.type) || typeof column.required !== 'boolean') {
      throw new Error('Invalid table column.')
    }
  }
  const ids = new Set<string>()
  for (const graph of project.functions) {
    if (!graph || typeof graph.id !== 'string' || !functionName.test(graph.id) || ids.has(graph.id) ||
        !Array.isArray(graph.nodes) || graph.nodes.length > 32 || !Array.isArray(graph.links) || graph.links.length > 64) {
      throw new Error('Use a unique name and up to 32 nodes.')
    }
    ids.add(graph.id)
    const nodeIds = new Set<string>([databaseNode])
    for (const node of graph.nodes) {
      if (!node || typeof node.id !== 'string' || !functionName.test(node.id) || nodeIds.has(node.id) ||
          !Number.isFinite(node.position?.x) || !Number.isFinite(node.position?.y)) throw new Error('Invalid workflow node.')
      nodeIds.add(node.id)
      if (!isNodeKind(node.kind) || (api ? !nodeKinds.includes(node.kind) : node.kind.startsWith('http')) || !nodeCatalog[node.kind].validate(node)) {
        if (node.kind === 'json') throw new Error(`${node.id}: enter a valid JSON object with up to 32 named fields and valid extra fields.`)
        throw new Error(`${node.id}: invalid node settings.`)
      }
    }
    const targets = new Set<string>()
    for (const link of graph.links) {
      if (legacy && link?.source === 'sqlite') link.source = databaseNode
      const from = graph.nodes.find(node => node.id === link?.source)
      const to = graph.nodes.find(node => node.id === link?.target)
      if (!link || !to || targets.has(`${to.id}:${link.input}`) ||
          !compatible(link.source === databaseNode ? databaseNode : from, to, link.input)) {
        throw new Error('Connect PostgreSQL to Database, object values to Values, or rows and objects to the response body.')
      }
      targets.add(`${to.id}:${link.input}`)
    }
    orderedNodes(graph)
    if (api && ['httpRequest', 'httpResponse'].some(kind => graph.nodes.filter(node => node.kind === kind).length !== 1)) {
      throw new Error(graph.id + ' needs one HttpRequest and one HttpResponse.')
    }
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
          ? `${node.id}: connect the PostgreSQL database port.` : `${node.id}: connect the Values port to a Data or JSON node.`)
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
