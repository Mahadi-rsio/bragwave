import { identifier, isNodeKind, nodeCatalog, type NodeKind } from './nodes.js'
import type { NodeField, NodeValue } from './node-kit.js'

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
  if (!target) return false
  const type = source === 'sqlite' ? 'sqlite' : source && nodeCatalog[source.kind].output.type
  return nodeCatalog[target.kind].inputs.some(port => port.id === input && port.type === type)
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
        throw new Error(`${node.id}: invalid node settings.`)
      }
    }
    const targets = new Set<string>()
    for (const link of graph.links) {
      const from = graph.nodes.find(node => node.id === link?.source)
      const to = graph.nodes.find(node => node.id === link?.target)
      if (!link || !to || targets.has(`${to.id}:${link.input}`) ||
          !compatible(link.source === databaseNode ? databaseNode : from, to, link.input)) {
        throw new Error('Connect SQLite to a Database port and Data to a Values port.')
      }
      targets.add(`${to.id}:${link.input}`)
    }
  }
  return project
}

export function dataValues(source: FunctionNode | undefined) {
  if (!source) return {}
  const result = nodeCatalog[source.kind].prepare(source)
  if ('object' in result) return result.object
  throw new Error(`${source.id}: expected a Data output.`)
}

export function executable(graph: FunctionGraph) {
  const queries = graph.nodes.filter(node => nodeCatalog[node.kind].category === 'database')
  if (!queries.length) throw new Error('Add a database operation before running the function.')
  return queries.map(node => {
    const definition = nodeCatalog[node.kind]
    for (const port of definition.inputs) {
      if (port.required && !graph.links.some(link => link.target === node.id && link.input === port.id)) {
        throw new Error(port.id === 'database'
          ? `${node.id}: connect the SQLite database port.` : `${node.id}: connect the Values port to a Data node.`)
      }
    }
    const dataId = graph.links.find(link => link.target === node.id && link.input === 'data')?.source
    const data = graph.nodes.find(item => item.id === dataId)
    try {
      const result = definition.prepare(node, dataValues(data))
      if ('sql' in result) return {
        id: node.id, sql: result.sql,
        values: Object.fromEntries(Object.entries(result.values).map(([key, value]) => [key, typeof value === 'boolean' ? Number(value) : value])),
      }
    } catch (error) {
      throw new Error(`${node.id}: ${error instanceof Error ? error.message : 'Invalid query settings.'}`)
    }
    throw new Error(`${node.id}: expected a database operation.`)
  })
}

export function nextPosition(nodes: FunctionNode[]) {
  for (let slot = 0; ; slot++) {
    const position = { x: (slot % 4) * 180, y: 130 + Math.floor(slot / 4) * 115 }
    if (!nodes.some(node => Math.abs(node.position.x - position.x) < 155 && Math.abs(node.position.y - position.y) < 95)) return position
  }
}
