import { readFileSync } from 'node:fs'
import { posix } from 'node:path'

export const transformNodes = [
  { id: 'request', label: 'Text input', output: 'text' },
  { id: 'uppercase', label: 'Uppercase', input: 'text', output: 'text' },
  { id: 'lowercase', label: 'Lowercase', input: 'text', output: 'text' },
  { id: 'response', label: 'JSON response', input: 'text' },
] as const

export const plugins = {
  'health-check': { title: 'Health check', version: 1, method: 'GET', usage: 'await api.health.check()', route: 'api/bragwave/health', dependencies: { zod: '4.6.7' } },
  'text-stats': { title: 'Text Stats', version: 1, method: 'POST', usage: "await api.textStats.analyze({ text: 'Hello world' })", route: 'api/bragwave/text-stats', dependencies: { zod: '4.6.7' } },
  'text-transform': { title: 'Text Transform', version: 1, method: 'POST', usage: "await api.textTransform.run({ text: 'Hello world' })", route: 'api/bragwave/text-transform', dependencies: { zod: '4.6.7' }, nodes: transformNodes },
} as const

type Plugin = keyof typeof plugins
type Edge = { source: string; target: string }
export type Blueprint = { version: 1; id: string; plugins: Plugin[]; connections?: Edge[] }

export const preset = readFileSync(new URL('../fixtures/blueprint.json', import.meta.url), 'utf8')

export function parseBlueprint(source: string): Blueprint {
  if (Buffer.byteLength(source) > 64 * 1024) throw new Error('BLUEPRINT_SIZE: keep the blueprint below 64 KiB')
  const graph = JSON.parse(source)
  if (graph?.version !== 1) throw new Error('BLUEPRINT_VERSION: use version 1')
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
  const result: Blueprint = { version: 1, id, plugins: selected }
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
  if (graph.plugins.includes('text-transform')) transformOperation(graph.connections ?? [])
  return graph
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
  if (graph.plugins.includes('text-transform')) {
    const operation = transformOperation(graph.connections ?? [])
    transform.set(`${transformDirectory}/route.ts`, template('text-transform-route')
      .replace('__CONTRACT__', posix.relative(transformDirectory, `${lib}/text-transform-schema`))
      .replace('__BODY__', posix.relative(transformDirectory, `${lib}/server/generated/read-json`))
      .replace('__OPERATION__', operation === 'uppercase' ? 'toUpperCase' : 'toLowerCase'))
    transform.set(`${lib}/text-transform-schema.ts`, template('text-transform-schema'))
    transform.set(`${lib}/text-transform-client.ts`, template('text-transform-client'))
  }
  const emitters = { 'health-check': health, 'text-stats': textStats, 'text-transform': transform }
  const imports = {
    'health-check': "import { health } from './health-client'\nexport { healthSchema } from './health-schema'\nexport type { Health } from './health-schema'",
    'text-stats': "import { textStats } from './text-stats-client'\nexport { textStatsInputSchema, textStatsSchema } from './text-stats-schema'\nexport type { TextStats, TextStatsInput } from './text-stats-schema'",
    'text-transform': "import { textTransform } from './text-transform-client'\nexport { textTransformInputSchema, textTransformSchema } from './text-transform-schema'\nexport type { TextTransform, TextTransformInput } from './text-transform-schema'",
  }
  const namespaces = { 'health-check': 'health', 'text-stats': 'textStats', 'text-transform': 'textTransform' }
  const files = new Map(graph.plugins.flatMap(plugin => [...emitters[plugin]]))
  if (graph.plugins.includes('text-stats') || graph.plugins.includes('text-transform')) {
    files.set(`${lib}/server/generated/read-json.ts`, template('read-json'))
  }
  files.set(`${lib}/client.ts`, [
    '// Generated by Bragwave Studio.',
    ...graph.plugins.map(plugin => imports[plugin]),
    `export const api = { ${graph.plugins.map(plugin => namespaces[plugin]).join(', ')} }`,
    '',
  ].join('\n'))
  files.set('.bragwave/plugins.lock.json', JSON.stringify(Object.fromEntries(
    graph.plugins.map(plugin => [plugin, plugins[plugin].version]),
  ), null, 2) + '\n')
  return files
}
