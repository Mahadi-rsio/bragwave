import { readFileSync } from 'node:fs'
import { posix } from 'node:path'

const ports = {
  'auth.session': { inputs: {}, outputs: { userId: 'owner' } },
  'image.validate': { inputs: { file: 'file' }, outputs: { checked: 'image' } },
  'storage.put': { inputs: { ownerId: 'owner', image: 'image' }, outputs: { objectKey: 'key' } },
  'db.photo': { inputs: { ownerId: 'owner', objectKey: 'key', image: 'image' }, outputs: { photo: 'photo' } },
  'http.respond': { inputs: { photo: 'photo' }, outputs: {} },
} as const

const sequence = Object.keys(ports) as (keyof typeof ports)[]
export const plugins = {
  'private-photo': { title: 'Private photo upload', version: 1, method: 'POST', usage: 'await api.photos.upload({ file })', route: 'api/photos/upload', dependencies: { sharp: '0.35.6' } },
  'health-check': { title: 'Health check', version: 1, method: 'GET', usage: 'await api.health.check()', route: 'api/bragwave/health', dependencies: { zod: '4.6.7' } },
  'text-stats': { title: 'Text Stats', version: 1, method: 'POST', usage: "await api.textStats.analyze({ text: 'Hello world' })", route: 'api/bragwave/text-stats', dependencies: { zod: '4.6.7' } },
} as const

type Plugin = keyof typeof plugins
type Step = { id: string; kind: keyof typeof ports }
export type Blueprint = { version: 1; id: string; maxBytes: number; steps: Step[]; plugins: Plugin[] }

export const preset = readFileSync(new URL('../fixtures/upload.json', import.meta.url), 'utf8')

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
}

export function validate(source: string): Blueprint {
  if (Buffer.byteLength(source) > 64 * 1024) throw new Error('BLUEPRINT_SIZE: keep the blueprint below 64 KiB')
  const graph = record(JSON.parse(source))
  if (graph.version !== 1) throw new Error('BLUEPRINT_VERSION: use version 1')
  const selection: unknown = graph.plugins === undefined ? ['private-photo'] : graph.plugins
  if (!Array.isArray(selection) || !selection.length ||
      selection.some(key => typeof key !== 'string' || !Object.hasOwn(plugins, key)) ||
      new Set(selection).size !== selection.length) {
    throw new Error('BLUEPRINT_PLUGINS: select unique built-in plugins')
  }
  const selected = (Object.keys(plugins) as Plugin[]).filter(key => selection.includes(key))
  const id = graph.id
  if (!selected.includes('private-photo')) {
    if (typeof id !== 'string' || !/^[a-z][a-z0-9-]{0,63}$/.test(id)) throw new Error('BLUEPRINT_ID: use a lowercase identifier')
    return { version: 1, id, maxBytes: 10485760, steps: [], plugins: selected }
  }
  const maxBytes = graph.maxBytes
  if (typeof id !== 'string' || !/^[a-z][a-z0-9-]{0,63}$/.test(id)) throw new Error('BLUEPRINT_ID: use a lowercase identifier')
  if (typeof maxBytes !== 'number' || !Number.isSafeInteger(maxBytes) || maxBytes < 1 || maxBytes > 20 * 1024 * 1024) {
    throw new Error(`${id}.maxBytes: choose an integer from 1 to 20971520`)
  }
  if (!Array.isArray(graph.steps) || graph.steps.length !== sequence.length) {
    throw new Error(`${id}.steps: restore the five private upload steps`)
  }
  const available = new Map([['request.file', 'file']])
  const ids = new Set(['request'])
  const steps = graph.steps.map((value: unknown, index) => {
    const node = record(value)
    const kind = sequence[index]
    if (node.kind !== kind) throw new Error(`${id}.steps[${index}]: use ${kind} at this position`)
    const nodeId = node.id
    if (typeof nodeId !== 'string' || !/^[a-z][a-z0-9-]{0,63}$/.test(nodeId) || ids.has(nodeId)) {
      throw new Error(`${id}.steps[${index}].id: choose a unique lowercase ID`)
    }
    const inputs = record(node.inputs)
    const expected = Object.entries(ports[kind].inputs)
    for (const [port, type] of expected) {
      const reference = inputs[port]
      if (typeof reference !== 'string' || available.get(reference) !== type) {
        throw new Error(`${id}.${nodeId}.${port}: connect an earlier ${type} output`)
      }
    }
    if (Object.keys(inputs).length !== expected.length) throw new Error(`${id}.${nodeId}.inputs: remove undeclared ports`)
    ids.add(nodeId)
    for (const [port, type] of Object.entries(ports[kind].outputs)) available.set(`${nodeId}.${port}`, type)
    return { id: nodeId, kind }
  })
  return { version: 1, id, maxBytes, steps, plugins: selected }
}

export function compile(graph: Blueprint, app: string) {
  const lib = posix.join(posix.dirname(app), 'lib/bragwave')
  const route = posix.join(app, 'api/photos/upload')
  const server = posix.join(lib, 'server/generated')
  const template = (name: string) => readFileSync(new URL(`../templates/${name}.txt`, import.meta.url), 'utf8')
  const photo = new Map([
    [`${route}/route.ts`, template('route').replace('__WORKFLOW__', posix.relative(route, `${server}/upload`))],
    [`${server}/upload.ts`, template('upload').replace('__MAX_BYTES__', String(graph.maxBytes))],
    [`${server}/image.ts`, template('image')],
    [`${lib}/photo-client.ts`, template('client')],
    [`${lib}/photo-schema.ts`, template('photo-schema')],
    ['.bragwave/source-map.json', JSON.stringify(graph.steps.map(step => ({
      ...step, file: `${server}/upload.ts`, symbol: 'uploadPhoto',
    })), null, 2) + '\n'],
  ])
  const healthDirectory = posix.join(app, plugins['health-check'].route)
  const health = new Map([
    [`${healthDirectory}/route.ts`, template('health-route').replace('__CONTRACT__', posix.relative(healthDirectory, `${lib}/health-schema`))],
    [`${lib}/health-schema.ts`, template('health-schema')],
    [`${lib}/health-client.ts`, template('health-client')],
  ])
  const textStatsDirectory = posix.join(app, plugins['text-stats'].route)
  const textStats = new Map([
    [`${textStatsDirectory}/route.ts`, template('text-stats-route').replace('__CONTRACT__', posix.relative(textStatsDirectory, `${lib}/text-stats-schema`))],
    [`${lib}/text-stats-schema.ts`, template('text-stats-schema')],
    [`${lib}/text-stats-client.ts`, template('text-stats-client')],
  ])
  const emitters = { 'private-photo': photo, 'health-check': health, 'text-stats': textStats }
  const imports = {
    'private-photo': "import { photos } from './photo-client'\nexport { UploadError } from './photo-client'\nexport type { Photo } from './photo-client'",
    'health-check': "import { health } from './health-client'\nexport { healthSchema } from './health-schema'\nexport type { Health } from './health-schema'",
    'text-stats': "import { textStats } from './text-stats-client'\nexport { textStatsInputSchema, textStatsSchema } from './text-stats-schema'\nexport type { TextStats, TextStatsInput } from './text-stats-schema'",
  }
  const namespaces = { 'private-photo': 'photos', 'health-check': 'health', 'text-stats': 'textStats' }
  const files = new Map(graph.plugins.flatMap(plugin => [...emitters[plugin]]))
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
