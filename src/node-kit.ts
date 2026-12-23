export type NodeValue = string | number | boolean
export type NodeField = { name: string; value: NodeValue }
export type NodeValues = Record<string, NodeValue>

export type Control = {
  id: string
  label: string
  help?: string
} & (
  | { type: 'text' | 'textarea'; placeholder?: string }
  | { type: 'number' | 'slider'; min: number; max: number }
  | { type: 'switch' | 'checkbox' | 'fields' }
)

export type Port = { id: string; label: string; type: 'sqlite' | 'object' | 'rows'; required?: boolean }

type Configuration<T extends object> = {
  title: string
  category: 'data' | 'database'
  inputs: readonly Port[]
  output: Port
  controls: readonly Control[]
  defaults: T
  validate: (settings: unknown) => settings is T
  build: (settings: T, values: NodeValues) => { sql: string; values: NodeValues } | { object: NodeValues }
}

export function defineNode<T extends object>(definition: Configuration<T>) {
  return {
    ...definition,
    prepare(settings: unknown, values: NodeValues = {}) {
      if (!definition.validate(settings)) throw new Error(`Invalid ${definition.title} settings.`)
      return definition.build(settings, values)
    },
  }
}
