import postgres from 'postgres'
import { drizzle } from 'drizzle-orm/postgres-js'
import { sql, type SQL } from 'drizzle-orm'

export type Trace = { id: string; rows?: Record<string, unknown>[]; error?: string }
type Values = Record<string, unknown>
type Output = Values | Values[]
type Operations = {
  data: (id: string, values: Values, expose?: boolean) => Values
  json: (id: string, input: Output | undefined, extras: Values, expose?: boolean) => Values
  query: (id: string, statement: string, input?: Output) => Promise<Values[]>
}

export function connect(url: string | undefined) {
  if (!url || !/^postgres(?:ql)?:\/\//i.test(url)) {
    throw new Error('Set DATABASE_URL to a PostgreSQL connection URL in the server environment.')
  }
  try {
    const address = new URL(url)
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(address.hostname.toLowerCase())
    const mode = address.searchParams.get('sslmode') ?? address.searchParams.get('ssl')
    // Postgres.js defaults to plaintext and skips certificate checks for sslmode=require.
    const ssl = !local && (!mode || mode === 'require') ? 'verify-full' : undefined
    return postgres(url, {
      ssl, max: 1, connect_timeout: 8, onnotice: () => {},
      connection: { statement_timeout: 15000, standard_conforming_strings: 'on' },
    })
  } catch {
    throw new Error('Check the PostgreSQL connection URL in DATABASE_URL.')
  }
}

export async function executeDatabase(url: string | undefined, statement: string) {
  const client = connect(url)
  try {
    await drizzle({ client }).execute(statement)
  } catch {
    throw new Error('PostgreSQL request failed. Check DATABASE_URL, connectivity and database permissions.')
  } finally {
    await client.end()
  }
}

// Keep quoted strings, identifiers, dollar quotes and comments intact. Only bind named values.
function boundSql(client: ReturnType<typeof postgres>, statement: string, values: Values) {
  const tokens = statement.match(/(?:[eE]'(?:\\[\s\S]|''|[^'\\])*'|'(?:''|[^'])*'|"(?:""|[^"])*"|(\$(?:[A-Za-z_][A-Za-z0-9_]*)?\$)[\s\S]*?\1|--[^\r\n]*|\/\*[\s\S]*?\*\/|::|[$:@][A-Za-z_][A-Za-z0-9_]*|\$\d+|[\s\S])/g) ?? []
  const chunks: SQL[] = []
  let text = ''
  let ended = false
  for (const token of tokens) {
    if (token.startsWith('/*') && token.slice(2).includes('/*')) {
      throw new Error('Remove nested SQL comments.')
    }
    if (ended && token.trim() && !token.startsWith('--') && !token.startsWith('/*')) {
      throw new Error('Use exactly one SQL statement per Query.')
    }
    if (token === ';') ended = true
    if (/^\$\d/.test(token)) throw new Error('Use named SQL parameters such as $name.')
    if (/^[$:@][A-Za-z_]/.test(token) && !token.endsWith('$')) {
      const name = token.slice(1)
      if (!Object.hasOwn(values, name)) throw new Error(`Connect a Data or JSON node with the field ${name}.`)
      const value = values[name]
      const parameter = value && typeof value === 'object' ? client.json(value as postgres.JSONValue) : value
      chunks.push(sql.raw(text), sql`${parameter}`)
      text = ''
    } else {
      text += token
    }
  }
  chunks.push(sql.raw(text))
  return sql.join(chunks)
}

export async function runWorkflow(url: string | undefined, mode: 'test' | 'run' | 'generated', database: boolean,
  execute: (operations: Operations) => Promise<void>): Promise<Trace[]> {
  const studio = mode !== 'generated'
  const traces: Trace[] = []
  function record<T extends Output>(id: string, value: T, expose: boolean) {
    if (studio || expose) traces.push({ id, rows: Array.isArray(value) ? value : [value] })
    return value
  }
  const operations: Operations = {
    data: (id, values, expose = false) => record(id, values, expose),
    json: (id, input, extras, expose = false) => record(id,
      { ...(Array.isArray(input) ? { rows: input } : input), ...extras }, expose),
    query: async () => { throw new Error('Connect PostgreSQL to run this query.') },
  }
  if (!database) {
    await execute(operations)
    return traces
  }

  const client = connect(url)
  const rollback = new Error('Roll back workflow')
  try {
    await drizzle({ client }).transaction(async tx => {
      if (studio) traces.push({ id: 'postgres', rows: [{ connected: true }] })
      operations.query = async (id, statement, input = {}) => {
        try {
          if (Array.isArray(input)) throw new Error('Connect a JSON node to convert query rows to values.')
          const query = boundSql(client, statement, input)
          const rows = await tx.execute(query, 'objects').catch(error => {
            const code = error.cause?.code ?? error.code
            const message = new Map([
              ['42P01', 'Table does not exist'], ['42703', 'Column does not exist'],
              ['42601', 'Invalid SQL syntax'], ['23505', 'Duplicate key'], ['23502', 'Missing required value'],
              ['42501', 'Permission denied'], ['57014', 'Query timed out'],
            ]).get(code) ?? 'PostgreSQL query failed'
            throw new Error(/^[A-Z0-9]{5}$/.test(code) ? `${message} (${code}).` : message + '.')
          })
          if (rows.length > 100) throw new Error('Limit the query to 100 returned rows.')
          return record(id, rows, true)
        } catch (error) {
          if (!studio) throw error
          traces.push({ id, error: error instanceof Error ? error.message : 'Query failed.' })
          throw rollback
        }
      }
      await execute(operations)
      if (mode === 'test') throw rollback
    })
  } catch (error) {
    if (error !== rollback) throw new Error('PostgreSQL workflow failed. Check DATABASE_URL and database access.')
  } finally {
    await client.end()
  }
  return traces
}
