import { DatabaseSync } from 'node:sqlite'

export type Query = { id: string; sql: string; values: Record<string, string | number> }
export type Trace = { id: string; rows?: Record<string, unknown>[]; error?: string }

export function runQueries(path: string, queries: Query[], test: boolean): Trace[] {
  const db = new DatabaseSync(path, { enableForeignKeyConstraints: true })
  const traces: Trace[] = []
  try {
    db.exec('BEGIN')
    for (const query of queries) {
      try {
        const statement = db.prepare(query.sql)
        if (statement.sourceSQL.trim().replace(/;$/, '') !== query.sql.trim().replace(/;$/, '')) {
          throw new Error('Use exactly one SQL statement per Query.')
        }
        const rows: Record<string, unknown>[] = []
        for (const row of statement.iterate(query.values)) {
          if (rows.length >= 100) throw new Error('Limit the query to 100 returned rows.')
          rows.push(row)
        }
        traces.push({ id: query.id, rows })
      } catch (error) {
        if (!test) throw error
        traces.push({ id: query.id, error: error instanceof Error ? error.message : 'Query failed.' })
        break
      }
    }
    db.exec(test ? 'ROLLBACK' : 'COMMIT')
    return traces
  } finally {
    db.close()
  }
}
