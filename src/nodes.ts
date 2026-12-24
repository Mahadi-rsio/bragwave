import { defineNode, type NodeField, type NodeValues, type Port } from './node-kit.js'

export const identifier = /^[A-Za-z][A-Za-z0-9_]{0,62}$/
const sqlKinds = /^(SELECT|INSERT|UPDATE|DELETE)\b/i
const databaseInputs = [
  { id: 'database', label: 'Database', type: 'postgres', required: true },
  { id: 'data', label: 'Values', type: 'object' },
] as const satisfies readonly Port[]
const rows = { id: 'rows', label: 'Rows', type: 'rows' } as const
const dataRequired = [databaseInputs[0], { ...databaseInputs[1], required: true }] as const
const record = (value: unknown): Record<string, unknown> => value && typeof value === 'object' ? value as Record<string, unknown> : {}
const shortText = (value: unknown): value is string => typeof value === 'string' && value.length <= 256
const quote = (name: string) => {
  if (!identifier.test(name)) throw new Error(`Invalid SQL identifier: ${name || '(empty)'}.`)
  return `"${name}"`
}

function columnList(columns: string) {
  const names = columns.split(',').map(column => column.trim())
  if (names.length > 32 || new Set(names.map(name => name.toLowerCase())).size !== names.length) {
    throw new Error('Use up to 32 unique column names.')
  }
  return names
}

function condition(column: string, parameter: string, values?: NodeValues) {
  if (!identifier.test(parameter) || (values && !Object.hasOwn(values, parameter))) {
    throw new Error(`Connect a Data or JSON node with the field ${parameter || '(empty)'}.`)
  }
  return { sql: `${quote(column)} = $${parameter}`, values: values ? { [parameter]: values[parameter] } : {} }
}

type DataSettings = { fields: NodeField[] }
type JsonSettings = { json: string; fields?: NodeField[] }
type QuerySettings = { sql: string }
type Filter = { table: string; column: string; parameter: string }
type SelectSettings = Filter & { columns: string; limit: number }
type InsertSettings = { table: string; columns: string }

const validFilter = (settings: unknown): settings is Filter => {
  const value = record(settings)
  return shortText(value.table) && shortText(value.column) && shortText(value.parameter)
}

const table = { id: 'table', label: 'Table', type: 'text', placeholder: 'items' } as const
const columns = { id: 'columns', label: 'Columns', type: 'text', placeholder: 'name, active' } as const
const filter = [
  { id: 'column', label: 'Condition column', type: 'text', placeholder: 'active' },
  { id: 'parameter', label: 'Data field to match', type: 'text', placeholder: 'active' },
] as const

function validFields(fields: unknown): fields is NodeField[] {
  return Array.isArray(fields) && fields.length <= 32 && fields.every(field =>
    field && typeof field.name === 'string' && identifier.test(field.name) &&
    (typeof field.value === 'string' && field.value.length <= 4096 || Number.isFinite(field.value) || typeof field.value === 'boolean')) &&
    new Set(fields.map(field => field.name)).size === fields.length
}

function validJson(value: unknown, depth = 0): boolean {
  if (depth > 16) return false
  if (value === null || typeof value === 'boolean' || Number.isFinite(value)) return true
  if (typeof value === 'string') return value.length <= 4096
  if (Array.isArray(value)) return value.every(item => validJson(item, depth + 1))
  if (value && typeof value === 'object') return Object.entries(value).every(([key, item]) => key !== '__proto__' && validJson(item, depth + 1))
  return false
}

export const nodeCatalog = {
  data: defineNode<DataSettings>({
    title: 'Data', category: 'data', inputs: [], output: { id: 'data', label: 'Values', type: 'object' },
    controls: [{ id: 'fields', type: 'fields', label: 'Data values' }],
    defaults: { fields: [{ name: 'name', value: 'Example' }] },
    validate(settings): settings is DataSettings {
      return validFields(record(settings).fields)
    },
    build: ({ fields }) => ({ object: Object.fromEntries(fields.map(field => [field.name, field.value])) }),
  }),
  json: defineNode<JsonSettings>({
    title: 'JSON', category: 'data', inputs: [{ id: 'data', label: 'Input', type: 'object', accepts: ['rows'] }], output: { id: 'data', label: 'Values', type: 'object' },
    controls: [{ id: 'json', type: 'textarea', label: 'JSON object',
      help: 'Connected object fields are merged in. Query results appear under rows.' },
      { id: 'fields', type: 'fields', label: 'Extra fields' }],
    defaults: { json: '{}', fields: [] },
    validate(settings): settings is JsonSettings {
      const json = record(settings).json
      const fields = record(settings).fields
      if (typeof json !== 'string' || json.length > 8192 || (fields !== undefined && !validFields(fields))) return false
      try {
        const value = JSON.parse(json)
        if (!value || typeof value !== 'object' || Array.isArray(value)) return false
        const entries = Object.entries(value)
        return entries.length <= 32 && entries.every(([name, field]) =>
          identifier.test(name) && validJson(field))
      } catch {
        return false
      }
    },
    build: ({ json, fields }, values) => ({ object: { ...values, ...JSON.parse(json) as NodeValues,
      ...Object.fromEntries((fields ?? []).map(field => [field.name, field.value])) } }),
  }),
  query: defineNode<QuerySettings>({
    title: 'SQL Query', category: 'database', inputs: databaseInputs, output: rows,
    controls: [{ id: 'sql', type: 'textarea', label: 'SQL statement', help: 'Use PostgreSQL and named values such as $name from a connected Data or JSON node. Cast values with ::text or ::jsonb when needed.' }],
    defaults: { sql: 'SELECT 1 AS ready' },
    validate(settings): settings is QuerySettings {
      const sql = record(settings).sql
      return typeof sql === 'string' && sql.length <= 8192
    },
    build: ({ sql }, values) => {
      if (!sqlKinds.test(sql.trim())) throw new Error('Enter a SELECT, INSERT, UPDATE or DELETE statement.')
      return { sql: sql.trim(), values: values ?? {} }
    },
  }),
  select: defineNode<SelectSettings>({
    title: 'Select', category: 'database', inputs: databaseInputs, output: rows,
    controls: [table, columns, ...filter, { id: 'limit', type: 'slider', label: 'Row limit', min: 1, max: 100 }],
    defaults: { table: 'items', columns: '*', column: '', parameter: '', limit: 20 },
    validate(settings): settings is SelectSettings {
      const value = record(settings)
      return validFilter(settings) && shortText(value.columns) && typeof value.limit === 'number' &&
        Number.isInteger(value.limit) && value.limit >= 1 && value.limit <= 100
    },
    build: (settings, values) => {
      const names = settings.columns.trim() === '*' ? '*' : columnList(settings.columns).map(quote).join(', ')
      const where = settings.column || settings.parameter ? condition(settings.column, settings.parameter, values) : null
      return { sql: `SELECT ${names} FROM ${quote(settings.table)}${where ? ' WHERE ' + where.sql : ''} LIMIT ${settings.limit}`,
        values: where?.values ?? {} }
    },
  }),
  insert: defineNode<InsertSettings>({
    title: 'Insert', category: 'database', inputs: dataRequired, output: rows,
    controls: [table, columns], defaults: { table: 'items', columns: 'name' },
    validate(settings): settings is InsertSettings {
      const value = record(settings)
      return shortText(value.table) && shortText(value.columns)
    },
    build: (settings, values) => {
      const names = columnList(settings.columns)
      const identifiers = names.map(quote)
      for (const name of names) if (values && !Object.hasOwn(values, name)) throw new Error(`Connect a Data or JSON node with the field ${name}.`)
      return { sql: `INSERT INTO ${quote(settings.table)} (${identifiers.join(', ')}) VALUES (${names.map(name => '$' + name).join(', ')}) RETURNING *`,
        values: values ? Object.fromEntries(names.map(name => [name, values[name]])) : {} }
    },
  }),
  delete: defineNode<Filter>({
    title: 'Delete', category: 'database', inputs: dataRequired, output: rows,
    controls: [table, ...filter], defaults: { table: 'items', column: 'name', parameter: 'name' },
    validate: validFilter,
    build: (settings, values) => {
      const where = condition(settings.column, settings.parameter, values)
      return { sql: `DELETE FROM ${quote(settings.table)} WHERE ${where.sql} RETURNING *`, values: where.values }
    },
  }),
}

export type NodeKind = keyof typeof nodeCatalog
export const nodeKinds = Object.keys(nodeCatalog) as NodeKind[]
export const isNodeKind = (kind: unknown): kind is NodeKind => typeof kind === 'string' && Object.hasOwn(nodeCatalog, kind)
