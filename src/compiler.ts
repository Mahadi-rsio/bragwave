import { readFileSync } from 'node:fs'
import { posix } from 'node:path'
import { databasePlugins, databaseProviders, type DatabaseProvider } from './database.js'

import { renderTextSchema, type ExtensionInstance } from './extensions.js'
import { legacyWorkflow, readExtensions, readWorkflow, validateWorkflow, type Workflow } from './workflow.js'

export const plugins = {
  ...databasePlugins,
  'health-check': { title: 'Health check', version: 1, method: 'GET', usage: 'await api.health.check()', route: 'api/bragwave/health', dependencies: { zod: '4.6.7' } },
  'text-stats': { title: 'Text Stats', version: 1, method: 'POST', usage: "await api.textStats.analyze({ text: 'Hello world' })", route: 'api/bragwave/text-stats', dependencies: { zod: '4.6.7' } },
  'text-transform': { title: 'Text Transform', version: 1, method: 'POST', usage: "await api.textTransform.run({ text: 'Hello world' })", route: 'api/bragwave/text-transform', dependencies: { zod: '4.6.7' } },
} as const

type Plugin = keyof typeof plugins
type Edge = { source: string; target: string }
export type Blueprint = { version: 1 | 2; id: string; plugins: Plugin[]; connections?: Edge[]; database?: { provider: DatabaseProvider }; extensions?: ExtensionInstance[]; workflow?: Workflow }

export const preset = readFileSync(new URL('../fixtures/blueprint.json', import.meta.url), 'utf8')

export function parseBlueprint(source: string): Blueprint {
  if (Buffer.byteLength(source) > 64 * 1024) throw new Error('BLUEPRINT_SIZE: keep the blueprint below 64 KiB')
  const graph = JSON.parse(source)
  if (graph?.version !== 1 && graph?.version !== 2) throw new Error('BLUEPRINT_VERSION: use version 1 or 2')
  const selection = graph.plugins ?? ['private-photo']
  if (!Array.isArray(selection) || !selection.length ||
      selection.some(key => typeof key !== 'string' || (key !== 'private-photo' && !Object.hasOwn(plugins, key))) ||
      new Set(selection).size !== selection.length) {
    throw new Error('BLUEPRINT_PLUGINS: select unique built-in plugins')
  }
  const selected = (Object.keys(plugins) as Plugin[]).filter(key => selection.includes(key))
  if (!selected.length) selected.push('health-check')
  const id = graph.id
  if (typeof id !== 'string' || !/^[a-z][a-z0-9-]{0,63}$/.test(id)) throw new Error('BLUEPRINT_ID: use a lowercase identifier')
  const result: Blueprint = { version: graph.version, id, plugins: selected }
  const database: unknown = graph.database
  if (database !== undefined && (!database || typeof database !== 'object' || Array.isArray(database) ||
      Object.keys(database).some(key => key !== 'provider'))) {
    throw new Error('BLUEPRINT_DATABASE: store only the provider in the blueprint')
  }
  if (selected.includes('database')) {
    const provider = database ? (database as { provider?: unknown }).provider : 'postgres'
    if (typeof provider !== 'string' || !Object.hasOwn(databaseProviders, provider)) {
      throw new Error('BLUEPRINT_DATABASE: choose postgres, sqlite or neon')
    }
    result.database = { provider: provider as DatabaseProvider }
  }
  if (graph.version === 2) {
    result.extensions = readExtensions(graph.extensions)
    result.workflow = readWorkflow(graph.workflow)
    return result
  }
  if (!selected.includes('text-transform')) return result

  const connections: unknown = graph.connections ?? []
  if (!Array.isArray(connections) || connections.some(edge =>
    !edge || typeof edge.source !== 'string' || typeof edge.target !== 'string')) {
    throw new Error('BLUEPRINT_CONNECTIONS: use source and target node IDs')
  }
  return { ...result, connections: connections.map(({ source, target }) => ({ source, target })) }
}

function transformOperation(connections: Edge[]) {
  const operation = connections.find(edge => edge.source === 'request')?.target
  if (connections.length !== 2 || (operation !== 'uppercase' && operation !== 'lowercase') ||
      !connections.some(edge => edge.source === operation && edge.target === 'response')) {
    throw new Error('BLUEPRINT_CONNECTIONS: connect Text input → Uppercase or Lowercase → JSON response')
  }
  return operation
}

export function validate(source: string): Blueprint {
  const graph = parseBlueprint(source)
  if (graph.version === 2) {
    if (graph.plugins.includes('text-transform')) validateWorkflow(graph.workflow!, graph.extensions!, Boolean(graph.database))
    else if (graph.workflow!.nodes.length || graph.workflow!.edges.length) throw new Error('WORKFLOW: enable Text Transform for these function nodes.')
  } else if (graph.plugins.includes('text-transform')) {
    transformOperation(graph.connections ?? [])
  }
  for (const plugin of graph.plugins) {
    const metadata = plugins[plugin]
    if ('requires' in metadata && !graph.plugins.includes(metadata.requires)) {
      throw new Error(`BLUEPRINT_DATABASE: ${metadata.title} requires Database Connector`)
    }
  }
  return graph
}

export function studioBlueprint(graph: Blueprint): Blueprint {
  if (graph.version === 2) return graph
  const { connections, ...rest } = graph
  let operation: 'uppercase' | 'lowercase' | undefined
  try {
    if (graph.plugins.includes('text-transform')) operation = transformOperation(connections ?? [])
  } catch {
    // An incomplete legacy draft remains editable in Studio.
  }
  return {
    ...rest, version: 2, workflow: legacyWorkflow(operation),
    extensions: operation ? [{ id: 'text-schema', extension: 'text-schema', version: 1,
      settings: { inputName: 'text', maxLength: 1000, allowEmpty: true } }] : [],
  }
}

export function compile(graph: Blueprint, app: string) {
  const lib = posix.join(posix.dirname(app), 'lib/bragwave')
  const template = (name: string) => readFileSync(new URL(`../templates/${name}.txt`, import.meta.url), 'utf8')
  const healthDirectory = posix.join(app, plugins['health-check'].route)
  const health = new Map([
    [`${healthDirectory}/route.ts`, template('health-route').replace('__CONTRACT__', posix.relative(healthDirectory, `${lib}/health-schema`))],
    [`${lib}/health-schema.ts`, template('health-schema')],
    [`${lib}/health-client.ts`, template('health-client')],
  ])
  const textStatsDirectory = posix.join(app, plugins['text-stats'].route)
  const textStats = new Map([
    [`${textStatsDirectory}/route.ts`, template('text-stats-route').replace('__CONTRACT__', posix.relative(textStatsDirectory, `${lib}/text-stats-schema`)).replace('__BODY__', posix.relative(textStatsDirectory, `${lib}/server/generated/read-json`))],
    [`${lib}/text-stats-schema.ts`, template('text-stats-schema')],
    [`${lib}/text-stats-client.ts`, template('text-stats-client')],
  ])
  const transformDirectory = posix.join(app, plugins['text-transform'].route)
  const transform = new Map<string, string>()
  const saveTextFiles = new Map<string, string>()
  if (graph.plugins.includes('text-transform')) {
    const compiled = graph.version === 2 ? validateWorkflow(graph.workflow!, graph.extensions!, Boolean(graph.database)) : null
    const operations = compiled?.operations ?? [transformOperation(graph.connections ?? [])]
    const field = compiled?.extension.settings.inputName ?? 'text'
    const caseMethod = (operation: string) => operation === 'uppercase' ? 'toUpperCase' : 'toLowerCase'
    const input = `parsed.data[${JSON.stringify(field)}]`
    let imports = ''
    let auth = ''
    let transformCode = `  const result: TextTransform = { text: ${input}${operations.map(method => `.${caseMethod(method)}()`).join('')} }`
    if (compiled?.writes) {
      const operationsCode = operations.map(operation => operation === 'save-text'
        ? '    await saveWorkflowText(text)' : `    text = text.${caseMethod(operation)}()`).join('\n')
      const resource = posix.relative(transformDirectory, `${lib}/server/database-text`)
      imports = `import { canWriteText, saveWorkflowText } from '${resource}'\n`
      auth = "  if (!canWriteText(request)) return Response.json({ error: 'Unauthorized.' }, { status: 401 })\n"
      transformCode = [
        `  ${operations.some(operation => operation !== 'save-text') ? 'let' : 'const'} text = ${input}`,
        '  try {', operationsCode, '  } catch {',
        "    return Response.json({ error: 'Could not save text to the database.' }, { status: 503 })",
        '  }', '  const result: TextTransform = { text }',
      ].join('\n')
      saveTextFiles.set(`${lib}/server/database-text.ts`, template('database-text'))
      saveTextFiles.set('.bragwave/sql/workflow-text.sql', template('database-text-sql'))
    }
    const route = template('text-transform-route')
      .replace('__CONTRACT__', posix.relative(transformDirectory, `${lib}/text-transform-schema`))
      .replace('__BODY__', posix.relative(transformDirectory, `${lib}/server/generated/read-json`))
      .replace('__IMPORTS__\n', imports)
      .replace('__AUTH__\n', auth)
      .replace('__TRANSFORM__', transformCode)
    transform.set(`${transformDirectory}/route.ts`, route)
    const schema = template('text-transform-schema')
    transform.set(`${lib}/text-transform-schema.ts`, compiled
      ? schema.replace('export const textTransformInputSchema = z.object({ text: z.string().max(1000) }).strict()',
        `export { inputSchema as textTransformInputSchema } from './schemas/${compiled.extension.id}'\nimport { inputSchema as textTransformInputSchema } from './schemas/${compiled.extension.id}'`)
      : schema)
    let client = template('text-transform-client')
    if (compiled?.writes) {
      client = client.replace('input: TextTransformInput)', 'input: TextTransformInput, options: { token: string; origin?: string })')
        .replace("fetch('/api/bragwave/text-transform',", "fetch(options.origin ? new URL('/api/bragwave/text-transform', options.origin) : '/api/bragwave/text-transform',")
        .replace("'Content-Type': 'application/json'", "'Content-Type': 'application/json', Authorization: 'Bearer ' + options.token")
    }
    transform.set(`${lib}/text-transform-client.ts`, client)
  }
  const server = `${lib}/server`
  const database = new Map<string, string>()
  if (graph.database) {
    database.set(`${server}/database.ts`, template('database'))
    database.set(`${server}/generated/database-driver.ts`, template(`database-${graph.database.provider}`))
  }
  const emitters = {
    'health-check': health, 'text-stats': textStats, 'text-transform': transform, database,
    'database-check': new Map([[`${server}/database-check.ts`, template('database-check')]]),
    'database-notes': new Map([
      [`${server}/database-notes.ts`, template('database-notes')],
      ['.bragwave/sql/notes.sql', template('database-notes-sql')],
    ]),
  }
  const imports = {
    'health-check': "import { health } from './health-client'\nexport { healthSchema } from './health-schema'\nexport type { Health } from './health-schema'",
    'text-stats': "import { textStats } from './text-stats-client'\nexport { textStatsInputSchema, textStatsSchema } from './text-stats-schema'\nexport type { TextStats, TextStatsInput } from './text-stats-schema'",
    'text-transform': "import { textTransform } from './text-transform-client'\nexport { textTransformInputSchema, textTransformSchema } from './text-transform-schema'\nexport type { TextTransform, TextTransformInput } from './text-transform-schema'",
  }
  const publicPlugins = graph.plugins.filter((plugin): plugin is keyof typeof imports => Object.hasOwn(imports, plugin))
  const namespaces = { 'health-check': 'health', 'text-stats': 'textStats', 'text-transform': 'textTransform' }
  const files = new Map(graph.plugins.flatMap(plugin => [...emitters[plugin]]))
  for (const [path, body] of saveTextFiles) files.set(path, body)
  for (const extension of graph.extensions ?? []) {
    files.set(`${lib}/schemas/${extension.id}.ts`, renderTextSchema(extension.settings))
  }
  if (graph.plugins.includes('text-stats') || graph.plugins.includes('text-transform')) {
    files.set(`${lib}/server/generated/read-json.ts`, template('read-json'))
  }
  files.set(`${lib}/client.ts`, [
    '// Generated by Bragwave Studio.',
    ...publicPlugins.map(plugin => imports[plugin]),
    `export const api = { ${publicPlugins.map(plugin => namespaces[plugin]).join(', ')} }`,
    '',
  ].join('\n'))
  files.set('.bragwave/plugins.lock.json', JSON.stringify(Object.fromEntries(
    graph.plugins.map(plugin => [plugin, plugins[plugin].version]),
  ), null, 2) + '\n')
  return files
}

export function dependenciesFor(graph: Blueprint): Record<string, string> {
  return Object.assign({}, graph.extensions?.length ? { zod: '4.6.7' } : {}, ...graph.plugins.map(plugin => plugins[plugin].dependencies),
    graph.database ? databaseProviders[graph.database.provider].dependencies : {})
}
