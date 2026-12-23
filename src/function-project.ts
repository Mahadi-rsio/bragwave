export const databaseNode = 'sqlite'
export type Value = string | number | boolean
export type Field = { name: string; value: Value }
type Point = { x: number; y: number }
export type FunctionNode = (
  | { id: string; kind: 'data'; fields: Field[] }
  | { id: string; kind: 'query'; sql: string }
) & { position: Point }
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
const identifier = /^[A-Za-z][A-Za-z0-9_]{0,62}$/
const columnTypes = ['TEXT', 'INTEGER', 'REAL', 'BOOLEAN']
const sqlKinds = /^(SELECT|INSERT|UPDATE|DELETE)\b/i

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

function fieldNames(fields: Field[]) {
  return fields.every(field => field && typeof field.name === 'string' && identifier.test(field.name) &&
    (typeof field.value === 'string' && field.value.length <= 4096 ||
      typeof field.value === 'number' && Number.isFinite(field.value) || typeof field.value === 'boolean')) &&
    new Set(fields.map(field => field.name)).size === fields.length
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
      if (node.kind === 'data' && Array.isArray(node.fields) && node.fields.length <= 32 && fieldNames(node.fields)) continue
      if (node.kind === 'query' && typeof node.sql === 'string' && node.sql.length <= 8192) continue
      throw new Error('Use unique Data field names with string, number or boolean values, and valid Query settings.')
    }
    const targets = new Set<string>()
    for (const link of graph.links) {
      const from = graph.nodes.find(node => node.id === link?.source)
      const to = graph.nodes.find(node => node.id === link?.target)
      if (!link || to?.kind !== 'query' || targets.has(`${to.id}:${link.input}`) ||
          !(link.input === 'database' && link.source === databaseNode || link.input === 'data' && from?.kind === 'data')) {
        throw new Error('Connect SQLite to the Query database port and Data to the values port.')
      }
      targets.add(`${to.id}:${link.input}`)
    }
  }
  return project
}

export function executable(graph: FunctionGraph) {
  const queries = graph.nodes.filter(node => node.kind === 'query')
  if (!queries.length) throw new Error('Add a Query node before running the function.')
  return queries.map(node => {
    const sql = node.sql.trim()
    if (!sqlKinds.test(sql)) throw new Error(`${node.id}: enter a SELECT, INSERT, UPDATE or DELETE statement.`)
    if (!graph.links.some(link => link.target === node.id && link.input === 'database')) {
      throw new Error(`${node.id}: connect the SQLite database port.`)
    }
    const dataId = graph.links.find(link => link.target === node.id && link.input === 'data')?.source
    const data = graph.nodes.find(item => item.id === dataId)
    return { id: node.id, sql, values: data?.kind === 'data'
      ? Object.fromEntries(data.fields.map(field => [field.name, typeof field.value === 'boolean' ? Number(field.value) : field.value]))
      : {} }
  })
}
