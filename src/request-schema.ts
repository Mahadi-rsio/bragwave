import { z } from 'zod'
import { identifier } from './node-kit.js'

export const fieldTypes = ['string', 'integer', 'number', 'boolean', 'object'] as const
export type RequestField = {
  name: string
  type: typeof fieldTypes[number]
  required: boolean
  nullable?: boolean
  array?: boolean
  trim?: boolean
  format?: 'email' | 'uuid' | 'url'
  min?: number
  max?: number
  fields?: RequestField[]
}

export function requestSchema(fields: RequestField[]) {
  let count = 0
  function object(list: RequestField[], depth: number) {
    if (!Array.isArray(list) || depth > 5 || (count += list.length) > 64) {
      throw new Error('Use up to 64 fields and five levels of nested objects.')
    }
    const shape: Record<string, z.ZodType> = {}
    const lines: string[] = []
    const indent = '  '.repeat(depth)
    for (const field of list) {
      if (!field || typeof field.name !== 'string' || !identifier.test(field.name) ||
          ['constructor', 'prototype'].includes(field.name) || Object.hasOwn(shape, field.name)) {
        throw new Error('Use unique field names starting with a letter, followed by letters, digits or underscores.')
      }
      const { name, type, min, max, trim, format, required, nullable, array } = field
      const invalid = () => new Error(name + ' has invalid validation rules.')
      if (Object.keys(field).some(key => !['name', 'type', 'required', 'nullable', 'array', 'trim', 'format', 'min', 'max', 'fields'].includes(key)) ||
          !fieldTypes.includes(type) || typeof required !== 'boolean' ||
          [trim, nullable, array].some(flag => flag !== undefined && typeof flag !== 'boolean') ||
          (type !== 'string' && (format !== undefined || trim)) ||
          (type !== 'object' && field.fields !== undefined) ||
          (format !== undefined && !['email', 'uuid', 'url'].includes(format))) throw invalid()
      const bounds = [min, max].filter(value => value !== undefined)
      if (bounds.some(value => !Number.isFinite(value) || type === 'boolean' || type === 'object' ||
          (type !== 'number' && !Number.isSafeInteger(value)) || (type === 'string' && value < 0)) ||
          (min !== undefined && max !== undefined && min > max)) throw invalid()

      let schema: z.ZodType
      let code: string
      if (type === 'object') {
        const nested = object(field.fields ?? [], depth + 1)
        schema = nested.schema
        code = nested.code
      } else if (type === 'boolean') {
        schema = z.boolean()
        code = 'z.boolean()'
      } else {
        let value = type === 'string' ? z.string() : type === 'integer' ? z.number().int() : z.number()
        code = type === 'integer' ? 'z.number().int()' : 'z.' + type + '()'
        if (value instanceof z.ZodString) {
          if (trim) { value = value.trim(); code += '.trim()' }
          if (format) { value = value[format](); code += '.' + format + '()' }
        }
        if (min !== undefined) { value = value.min(min); code += '.min(' + min + ')' }
        if (max !== undefined) { value = value.max(max); code += '.max(' + max + ')' }
        schema = value
      }
      if (array) { schema = z.array(schema); code = 'z.array(' + code + ')' }
      if (nullable) { schema = schema.nullable(); code += '.nullable()' }
      if (!required) { schema = schema.optional(); code += '.optional()' }
      shape[name] = schema
      lines.push(indent + '  ' + JSON.stringify(name) + ': ' + code + ',')
    }
    return {
      schema: z.strictObject(shape),
      code: lines.length ? 'z.strictObject({\n' + lines.join('\n') + '\n' + indent + '})' : 'z.strictObject({})',
    }
  }
  return object(fields, 0)
}

export function validateRequest(schema: ReturnType<typeof requestSchema>['schema'], input: unknown) {
  const result = schema.safeParse(input)
  if (!result.success) {
    throw new Error(result.error.issues.map(issue => (issue.path.join('.') || 'Body') + ' — ' + issue.message).join('\n'))
  }
  return result.data
}

export function requestExample(fields: RequestField[]): Record<string, unknown> {
  const example: Record<string, unknown> = {}
  for (const field of fields) {
    if (!field.required) continue
    const { name, type, min, max, format } = field
    let value: unknown
    if (type === 'object') value = requestExample(field.fields ?? [])
    else if (type === 'boolean') value = true
    else if (type === 'string') {
      const samples = { email: 'user@example.com', uuid: '123e4567-e89b-42d3-a456-426614174000', url: 'https://example.com' }
      const length = Math.max(0, Math.min(max ?? 128, Math.max(min ?? 0, 7), 128))
      value = format ? samples[format] : 'Example'.padEnd(length, 'x').slice(0, length)
    } else value = Math.max(min ?? -Infinity, Math.min(max ?? Infinity, 1))
    example[name] = field.array ? [value] : value
  }
  return example
}
