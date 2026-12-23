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
type Step = { id: string; kind: keyof typeof ports }
export type Blueprint = { version: 1; id: string; maxBytes: number; steps: Step[] }

export const preset = readFileSync(new URL('../fixtures/upload.json', import.meta.url), 'utf8')

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
}

export function validate(source: string): Blueprint {
  if (Buffer.byteLength(source) > 64 * 1024) throw new Error('BLUEPRINT_SIZE: keep the blueprint below 64 KiB')
  const graph = record(JSON.parse(source))
  if (graph.version !== 1) throw new Error('BLUEPRINT_VERSION: use version 1')
  const id = graph.id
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
  return { version: 1, id, maxBytes, steps }
}

export function compile(graph: Blueprint, app: string) {
  const lib = posix.join(posix.dirname(app), 'lib/bragwave')
  const route = posix.join(app, 'api/photos/upload')
  const server = posix.join(lib, 'server/generated')
  const template = (name: string) => readFileSync(new URL(`../templates/${name}.txt`, import.meta.url), 'utf8')
  return new Map([
    [`${route}/route.ts`, template('route').replace('__WORKFLOW__', posix.relative(route, `${server}/upload`))],
    [`${server}/upload.ts`, template('upload').replace('__MAX_BYTES__', String(graph.maxBytes))],
    [`${lib}/client.ts`, template('client')],
    ['.bragwave/source-map.json', JSON.stringify(graph.steps.map(step => ({
      ...step, file: `${server}/upload.ts`, symbol: 'uploadPhoto',
    })), null, 2) + '\n'],
  ])
}
