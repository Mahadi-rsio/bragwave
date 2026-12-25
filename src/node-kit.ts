export const identifier = /^[A-Za-z][A-Za-z0-9_]{0,62}$/

export type NodeValue = string | number | boolean
export type NodeField = { name: string; value: NodeValue }
export type JsonValue = NodeValue | null | JsonValue[] | { [name: string]: JsonValue }
export type NodeValues = Record<string, JsonValue>

export type Control = {
  id: string
  label: string
  help?: string
} & (
  | { type: 'text' | 'textarea'; placeholder?: string }
  | { type: 'number' | 'slider'; min: number; max: number }
  | { type: 'switch' | 'checkbox' | 'fields' }
)

export type PortType = 'postgres' | 'object' | 'rows' | 'response'
export type Port = { id: string; label: string; type: PortType; accepts?: readonly PortType[]; required?: boolean }

type Configuration<T extends object> = {
  title: string
  category: 'data' | 'database'
  inputs: readonly Port[]
  output: Port
  controls: readonly Control[]
  defaults: T
  validate: (settings: unknown) => settings is T
  build: (settings: T, values: NodeValues | undefined) => { sql: string; values: NodeValues } | { object: NodeValues }
}

export function defineNode<T extends object>(definition: Configuration<T>) {
  return {
    ...definition,
    prepare(settings: unknown, values: NodeValues = {}) {
      if (!definition.validate(settings)) throw new Error(`Invalid ${definition.title} settings.`)
      return definition.build(settings, values)
    },
    template(settings: unknown) {
      if (!definition.validate(settings)) throw new Error(`Invalid ${definition.title} settings.`)
      return definition.build(settings, undefined)
    },
  }
}
