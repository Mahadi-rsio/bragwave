import { connect } from './postgres-functions.js'
import { databaseIdentifier } from './nodes.js'

export type DatabaseColumn = {
  name: string
  type: string
  insertable: boolean
  required: boolean
  returnable: boolean
}
export type DatabaseTable = { schema: string; name: string; columns: DatabaseColumn[] }

export async function databaseTables(url: string): Promise<DatabaseTable[]> {
  const client = connect(url)
  try {
    const columns = await client<(DatabaseColumn & { schema: string; table: string })[]>`
      SELECT c.table_schema AS schema, c.table_name AS table, c.column_name AS name, c.data_type AS type,
        c.is_generated = 'NEVER' AND c.identity_generation IS DISTINCT FROM 'ALWAYS'
          AND has_column_privilege(t.oid, c.column_name, 'INSERT') AS insertable,
        c.is_nullable = 'NO' AND c.column_default IS NULL AND c.is_identity = 'NO'
          AND c.is_generated = 'NEVER' AS required,
        has_column_privilege(t.oid, c.column_name, 'SELECT') AS returnable
      FROM information_schema.columns c
      JOIN pg_catalog.pg_namespace n ON n.nspname = c.table_schema
      JOIN pg_catalog.pg_class t ON t.relnamespace = n.oid AND t.relname = c.table_name
      WHERE t.relkind IN ('r', 'p') AND c.table_schema <> 'information_schema'
        AND c.table_schema !~ '^pg_' AND has_schema_privilege(n.oid, 'USAGE')
      ORDER BY c.table_schema, c.table_name, c.ordinal_position
    `
    const tables = new Map<string, DatabaseTable>()
    for (const { schema, table, ...column } of columns) {
      if (![schema, table, column.name].every(name => databaseIdentifier.test(name))) continue
      const key = schema + '.' + table
      if (!tables.has(key)) tables.set(key, { schema, name: table, columns: [] })
      tables.get(key)!.columns.push(column)
    }
    return [...tables.values()].filter(table => table.columns.some(column => column.insertable))
  } catch {
    throw new Error('Could not load PostgreSQL tables. Check the connection and table permissions.')
  } finally {
    await client.end()
  }
}
