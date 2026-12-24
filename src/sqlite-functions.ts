import { DatabaseSync } from 'node:sqlite'
import { drizzle } from 'drizzle-orm/node-sqlite'
import { sql, type SQL } from 'drizzle-orm'

export type Query = { id: string; sql: string; values: Record<string, string | number> }
export type Trace = { id: string; rows?: Record<string, unknown>[]; error?: string }
type Values = Record<string, unknown>
type Output = Values | Values[]

function parameter(value: unknown) {
  if (typeof value === 'boolean') return Number(value)
  if (value === null || typeof value === 'string' || typeof value === 'number') return value
  return JSON.stringify(value)
}

// Preserve SQL literals and comments while converting named parameters to Drizzle bindings.
function boundSql(statement: string, values: Values) {
  const tokens = statement.match(/'(?:''|[^'])*'|"(?:""|[^"])*"|`(?:``|[^`])*`|\[[^\]]*\]|--[^\n]*|\/\*[\s\S]*?\*\/|[$:@][A-Za-z_][A-Za-z0-9_]*|\?\d*|[\s\S]/g) ?? []
  const chunks: SQL[] = []
  let text = ''
  for (const token of tokens) {
    if (/^[$:@][A-Za-z_]/.test(token)) {
      const name = token.slice(1)
      if (!Object.hasOwn(values, name)) throw new Error(`Connect a Data or JSON node with the field ${name}.`)
      chunks.push(sql.raw(text), sql`${parameter(values[name])}`)
      text = ''
    } else {
      if (/^\?\d*$/.test(token)) throw new Error('Use named SQL parameters such as $name.')
      text += token
    }
  }
  chunks.push(sql.raw(text))
  return sql.join(chunks)
}

export function runWorkflow(path: string, test: boolean, database: boolean, execute: (operations: {
  data: (id: string, values: Values, expose?: boolean) => Values
  json: (id: string, input: Output | undefined, extras: Values, expose?: boolean) => Values
  query: (id: string, statement: string, input?: Output) => Values[]
}) => void): Trace[] {
  const client = database ? new DatabaseSync(path, { enableForeignKeyConstraints: true }) : null
  const db = client ? drizzle({ client }) : null
  const traces: Trace[] = test && client ? [{ id: 'sqlite', rows: [{ connected: true }] }] : []
  let failed = false
  function record<T extends Output>(id: string, expose: boolean, operation: () => T): T {
    try {
      const value = operation()
      if (test || expose) traces.push({ id, rows: Array.isArray(value) ? value : [value] })
      return value
    } catch (error) {
      failed = true
      if (test) traces.push({ id, error: error instanceof Error ? error.message : 'Node failed.' })
      throw error
    }
  }
  try {
    client?.exec('BEGIN')
    try {
      execute({
        data: (id, values, expose = false) => record(id, expose, () => values),
        json: (id, input, extras, expose = false) => record(id, expose, () =>
          ({ ...(Array.isArray(input) ? { rows: input } : input), ...extras })),
        query: (id, statement, input = {}) => record(id, true, () => {
          if (!client || !db) throw new Error('Connect SQLite to run this query.')
          if (Array.isArray(input)) throw new Error('Connect a JSON node to convert query rows to values.')
          const prepared = client.prepare(statement)
          if (prepared.sourceSQL.trim().replace(/;$/, '') !== statement.trim().replace(/;$/, '')) {
            throw new Error('Use exactly one SQL statement per Query.')
          }
          const rows = db.all(boundSql(statement, input))
          if (rows.length > 100) throw new Error('Limit the query to 100 returned rows.')
          return rows
        }),
      })
    } catch (error) {
      if (!test || !failed) throw error
    }
    client?.exec(test ? 'ROLLBACK' : 'COMMIT')
    return traces
  } finally {
    client?.close()
  }
}

// Existing generated functions use this signature.
export function runQueries(path: string, queries: Query[], test: boolean): Trace[] {
  return runWorkflow(path, test, true, ({ query }) => {
    for (const item of queries) query(item.id, item.sql, item.values)
  })
}
