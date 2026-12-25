import { useEffect, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import type { DatabaseTable } from '../src/database-tables'
import type { FunctionNode } from '../src/function-project'
import type { MappedInsert } from '../src/nodes'
import type { RequestField } from '../src/request-schema'
import { loadTables } from './state'
import { CodePreview } from './ui/code-preview'
import { Dropdown } from './ui/dropdown'
import { Button } from './ui/button'

type Props = {
  node: Extract<FunctionNode, { kind: 'insert' }>
  fields?: RequestField[]
  update: (settings: MappedInsert) => void
}

export function InsertBuilder({ node, fields, update }: Props) {
  const [tables, setTables] = useState<DatabaseTable[]>([])
  const [message, setMessage] = useState('')
  const [loading, setLoading] = useState(true)
  const [revision, setRevision] = useState(0)
  useEffect(() => {
    let active = true
    setLoading(true)
    setMessage('')
    loadTables().then(({ tables }) => {
      if (active) setTables(tables)
    }).catch(error => {
      if (active) {
        setTables([])
        setMessage(error.message)
      }
    }).finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [revision])

  const schema = 'schema' in node ? node.schema : ''
  const table = tables.find(item => item.name === node.table && (!schema || item.schema === schema))
  const selected = table ? table.schema + '.' + table.name : node.table
  const mappings = 'mappings' in node ? node.mappings : node.columns.split(',').map(name => ({
    column: name.trim(), field: name.trim(),
  }))
  const returning = 'returning' in node ? node.returning : []
  const writable = table?.columns.filter(column => column.insertable) ?? []
  const readable = table?.columns.filter(column => column.returnable) ?? []
  const stale = mappings.some(mapping => !writable.some(column => column.name === mapping.column)) ||
    returning.some(name => !readable.some(column => column.name === name))

  function change(settings: Partial<MappedInsert>) {
    if (table) update({ schema: table.schema, table: table.name, mappings, returning, ...settings })
  }

  return <div className="insert-builder">
    <div className="insert-table">
      <div className="field">Table
        <Dropdown label="Table" disabled={loading} value={selected}
          options={[
            { value: '', label: 'Choose a table' },
            ...(!table && node.table ? [{ value: node.table, label: node.table + ' (unavailable)', disabled: true }] : []),
            ...tables.map(item => ({ value: item.schema + '.' + item.name, label: item.schema + '.' + item.name })),
          ]}
          onChange={value => {
            const next = tables.find(item => item.schema + '.' + item.name === value)
            update({ schema: next?.schema ?? '', table: next?.name ?? '', mappings: [], returning: [] })
          }} />
      </div>
      <Button variant="outline" disabled={loading} onClick={() => setRevision(value => value + 1)}>
        <RefreshCw /> Refresh
      </Button>
    </div>
    {loading ? <p role="status">Loading tables…</p> : message ? <p role="alert">{message}</p>
      : !tables.length && <p>No writable tables found. Create a table in DB Table, then refresh.</p>}
    {table && <>
      <h3>Insert fields</h3>
      {!fields && <p>Connect HttpRequest to Values to choose request fields.</p>}
      {fields && !fields.length && <p>Add fields to HttpRequest first.</p>}
      {stale && <p role="alert">The table changed. Choose the table again to reset its mappings.</p>}
      {writable.map(column => {
        const value = mappings.find(mapping => mapping.column === column.name)?.field ?? ''
        const missing = value && fields && !fields.some(field => field.name === value)
        return <div className="insert-mapping" key={column.name}>
          <span><strong>{column.name}</strong><small>{column.type}{column.required && ' · Required'}</small></span>
          <span aria-hidden="true">→</span>
          <Dropdown label={'Request field for ' + column.name} disabled={!fields?.length} value={value}
            invalid={Boolean(missing || (column.required && !value))}
            options={[
              { value: '', label: 'Choose request field' },
              ...(value && (!fields || missing) ? [{ value, label: value + ' (unavailable)', disabled: true }] : []),
              ...(fields ?? []).map(field => ({ value: field.name, label: field.name })),
            ]}
            onChange={field => {
              const next = mappings.filter(mapping => mapping.column !== column.name)
              if (field) next.push({ column: column.name, field })
              change({ mappings: next })
            }} />
        </div>
      })}
      <h3>Return</h3>
      <div className="insert-return">
        {readable.map(column => <label key={column.name}>
          <input type="checkbox" checked={returning.includes(column.name)} onChange={event => change({
            returning: event.target.checked ? [...returning, column.name] : returning.filter(name => name !== column.name),
          })} />
          {column.name}
        </label>)}
      </div>
      <CodePreview title="Response JSON" language="json"
        code={JSON.stringify(Object.fromEntries(returning.map(name => [name, '…'])), null, 2)} />
    </>}
  </div>
}
