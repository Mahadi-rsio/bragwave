#!/usr/bin/env node
import { createHash, randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { posix } from 'node:path'
import { parseArgs } from 'node:util'
import { compile, dependenciesFor, parseBlueprint, plugins, preset, studioBlueprint, validate } from './compiler.js'
import { extensionCatalog } from './extensions.js'
import { functions } from './workflow.js'
import { databaseProviders } from './database.js'
import { databaseTables } from './database-tables.js'
import { saveDatabase, serverEnvironment, testDatabase } from './database-test.js'
import { nodeCatalog } from './nodes.js'
import { apiFiles } from './api-files.js'
import { testApi } from './api-project.js'
import { functionFiles } from './function-files.js'
import { apiDefaults, apiProjectFile, parseApiProject, executable, functionDefaults, functionProjectFile, parseFunctionProject, tableSql } from './function-project.js'
import { executeDatabase, runWorkflow } from './postgres-functions.js'
import { apply, discover, installPlan, plan, read, safe } from './workspace.js'

const defaultBlueprint = '.bragwave/blueprint.json'
const legacyBlueprint = '.bragwave/upload.json'
const commands = ['init', 'validate', 'plan', 'generate', 'dev']

async function main() {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: { project: { type: 'string' }, port: { type: 'string' }, apply: { type: 'boolean' }, plan: { type: 'boolean' }, help: { type: 'boolean' } },
  })
  const [command] = positionals
  if (values.help || !command) {
    console.log('bragwave <init|validate|plan|generate|dev> [--project <path>] [--port <port>] [--apply|--plan]')
    return
  }
  if (!commands.includes(command) || positionals.length !== 1) throw new Error('Unknown command. Run bragwave --help.')
  const { root, app } = discover(values.project ?? process.cwd())

  const blueprint = read(root, defaultBlueprint) === null && read(root, legacyBlueprint) !== null
    ? legacyBlueprint : defaultBlueprint

  function source() {
    const body = read(root, blueprint)
    if (body === null) throw new Error('Run bragwave init first.')
    return body
  }

  function preview(body: string) {
    const graph = validate(body)
    const files = compile(graph, app)
    for (const plugin of graph.plugins) {
      const metadata = plugins[plugin]
      if (!('route' in metadata)) continue
      for (const extension of ['js', 'jsx', 'tsx', 'mjs', 'cjs']) {
        const route = `${app}/${metadata.route}/route.${extension}`
        if (read(root, route) !== null) throw new Error(`Route collision: ${route}`)
      }
    }
    const lib = app === 'app' ? 'lib/bragwave' : 'src/lib/bragwave'
    const retired = new Set([ `${app}/api/photos/upload/route.ts`, `${lib}/photo-client.ts`,
      `${lib}/photo-schema.ts`, `${lib}/server/generated/upload.ts`, `${lib}/server/generated/image.ts`,
      '.bragwave/source-map.json', `${lib}/server/database-text.ts`, '.bragwave/sql/workflow-text.sql' ])
    const changes = plan(root, files, retired, `${lib}/schemas/`)
    const before = read(root, blueprint)
    if (before !== body) changes.unshift({ path: blueprint, before, after: body })
    const dependencies = dependenciesFor(graph)
    const dependencyPlan = installPlan(root, dependencies)
    return { changes, dependencyPlan }
  }

  if (command === 'init') {
    const current = read(root, blueprint)
    if (current !== null) return console.log('No changes. Studio is already initialized.')
    console.log(`Create ${blueprint} in ${root}`)
    if (values.plan) return
    mkdirSync(safe(root, '.bragwave'), { recursive: true })
    writeFileSync(safe(root, blueprint), preset, { flag: 'wx' })
    return console.log('Initialized the Starter blueprint.')
  }
  if (command === 'validate') {
    console.log(JSON.stringify(validate(source()), null, 2))
    return
  }
  if (command !== 'dev') {
    const { changes, dependencyPlan } = preview(source())
    if (!changes.length && !dependencyPlan) return console.log('No changes.')
    console.log(JSON.stringify({ changes, install: dependencyPlan?.packages ?? [] }, null, 2))
    if (command === 'generate' && values.apply && !values.plan) {
      apply(root, changes, dependencyPlan)
      console.log('Applied generated files.')
    }
    return
  }

  source()
  const functionManifest = '.bragwave/function-files.json'
  const functionSource = () => read(root, functionProjectFile)
  const port = Number(values.port ?? 4500)
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Use a port between 1 and 65535.')
  const host = `127.0.0.1:${port}`
  const token = randomUUID()
  const fingerprint = (changes: unknown) => createHash('sha256').update(JSON.stringify(changes)).digest('hex')
  const asset = (name: string) => readFileSync(new URL(name, import.meta.url), 'utf8')
  const server = createServer(async (req, res) => {
    function send(status: number, body: unknown) {
      res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
      res.end(JSON.stringify(body))
    }
    try {
      if (req.headers.host !== host) return send(403, { error: 'Open the exact loopback URL printed by Studio.' })
      if (req.method === 'GET' && req.url === '/') {
        const styleNonce = randomUUID()
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store',
          'Content-Security-Policy': `default-src 'self'; style-src 'self' 'nonce-${styleNonce}'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'`,
        })
        return res.end(asset('../studio/index.html').replace('__TOKEN__', token).replace('__STYLE_NONCE__', styleNonce))
      }
      if (req.method === 'GET' && (['/editor.js', '/editor.css'].includes(req.url ?? ''))) {
        res.writeHead(200, { 'Content-Type': req.url?.endsWith('.js') ? 'text/javascript' : 'text/css' })
        return res.end(asset('./' + req.url!.slice(1)))
      }
      if (req.method === 'GET' && req.url === '/api/blueprint') {
        return send(200, { body: source(), graph: studioBlueprint(parseBlueprint(source())), plugins, databaseProviders, extensionCatalog, functions, project: root, client: `${app === 'app' ? 'lib' : 'src/lib'}/bragwave/client.ts` })
      }
      if (req.method === 'GET' && req.url === '/api/api-project') {
        const body = read(root, apiProjectFile)
        const legacy = body === null ? functionSource() : null
        return send(200, { body, project: root, graph: body ? parseApiProject(body) : apiDefaults(legacy ? parseFunctionProject(legacy) : undefined) })
      }
      if (req.method === 'GET' && req.url === '/api/function-project') {
        const body = functionSource()
        return send(200, { body, project: root, graph: body ? parseFunctionProject(body) : functionDefaults })
      }
      const apiAction = req.url?.match(/^\/api\/api-project\/(save|plan|apply|test|run|table)$/)?.[1]
      const functionAction = req.url?.match(/^\/api\/function-project\/(save|plan|apply|test|run|table)$/)?.[1]
      if (req.method !== 'POST' || !apiAction && !functionAction && !['/api/plan', '/api/apply', '/api/database/test', '/api/database/save', '/api/database/tables'].includes(req.url ?? '')) return send(404, {})
      if (req.headers.origin !== `http://${host}` || req.headers['x-studio-token'] !== token) return send(403, {})
      let total = 0
      const chunks: Buffer[] = []
      for await (const chunk of req) {
        total += chunk.length
        if (total > 80 * 1024) {
          send(413, { error: 'Blueprint is too large.' })
          return
        }
        chunks.push(chunk)
      }
      const { body, approval, base, provider, id, url, input } = JSON.parse(Buffer.concat(chunks).toString('utf8'))
      if (req.url === '/api/database/save') {
        await saveDatabase(root, url)
        return send(200, { saved: true })
      }
      if (req.url === '/api/database/tables') {
        return send(200, { tables: await databaseTables(serverEnvironment(root, 'DATABASE_URL')) })
      }
      if (req.url === '/api/database/test') {
        if (provider !== 'postgres' && provider !== 'sqlite' && provider !== 'neon') return send(400, { error: 'Choose a database provider first.' })
        if (provider === 'sqlite' && url !== undefined) return send(400, { error: 'Choose PostgreSQL or Neon for a connection URL.' })
        await testDatabase(root, provider, url)
        return send(200, { connected: true })
      }
      if (typeof body !== 'string') return send(400, { error: 'A blueprint is required.' })
      const action = apiAction ?? functionAction
      function applyPlan(fullPlan: ReturnType<typeof plan>, dependencyPlan: ReturnType<typeof installPlan>) {
        const hash = fingerprint({ fullPlan, dependencyPlan })
        if (action === 'plan') return send(200, { changes: fullPlan, install: dependencyPlan?.packages ?? [], approval: hash })
        if (approval !== hash) return send(409, { error: 'Files changed. Preview generation again.' })
        apply(root, fullPlan, dependencyPlan)
        return send(200, { applied: fullPlan.length })
      }
      if (action === 'table') {
        const project = apiAction ? parseApiProject(body) : parseFunctionProject(body)
        await executeDatabase(serverEnvironment(root, 'DATABASE_URL'), tableSql(project.table))
        return send(200, { created: true })
      }
      if (apiAction) {
        const project = parseApiProject(body)
        const graph = project.apis.find(item => item.id === id)
        if (apiAction === 'test' || apiAction === 'run') {
          if (!graph) throw new Error('Choose an API first.')
          const database = graph.nodes.some(node => nodeCatalog[node.kind].category === 'database')
          const url = database ? serverEnvironment(root, 'DATABASE_URL') : undefined
          return send(200, await testApi(graph, input, apiAction, url))
        }
        const before = read(root, apiProjectFile)
        if (base !== before) return send(409, { error: 'APIs changed on disk. Reload Studio.' })
        const changes = before === body ? [] : [{ path: apiProjectFile, before, after: body }]
        if (apiAction === 'save') {
          apply(root, changes, null)
          return send(200, { applied: changes.length })
        }
        if (!graph) throw new Error('Choose an API first.')
        const { files, database } = apiFiles(graph, app)
        const directory = app + '/api/' + graph.id
        for (const extension of ['js', 'jsx', 'tsx', 'ts', 'mjs', 'cjs']) {
          if (read(root, directory + '/page.' + extension) !== null ||
              (extension !== 'ts' && read(root, directory + '/route.' + extension) !== null)) {
            throw new Error('Route collision in ' + directory)
          }
        }
        const manifest = '.bragwave/api-files.json'
        const retained = new Set(Object.keys(JSON.parse(read(root, manifest) ?? '{}')).filter(path => !files.has(path)))
        const fullPlan = [...changes, ...plan(root, files, retained, '', manifest)]
        const dependencies = database
          ? { zod: '4.6.7', 'drizzle-orm': '1.0.0-rc.6', ...databaseProviders.postgres.dependencies }
          : { zod: '4.6.7' }
        const dependencyPlan = installPlan(root, dependencies)
        return applyPlan(fullPlan, dependencyPlan)
      }
      if (functionAction) {
        const project = parseFunctionProject(body)
        if (functionAction === 'test' || functionAction === 'run') {
          const graph = project.functions.find(graph => graph.id === id)
          if (!graph) throw new Error('Choose a function first.')
          const steps = executable(graph)
          const database = steps.some(step => step.kind === 'query')
          const url = database ? serverEnvironment(root, 'DATABASE_URL') : undefined
          const traces = await runWorkflow(url, functionAction, database, async ({ data, json, query }) => {
            const outputs = new Map<string, Record<string, unknown> | Record<string, unknown>[]>()
            for (const step of steps) {
              const input = step.source ? outputs.get(step.source) : undefined
              const output = step.kind === 'query' ? await query(step.id, step.sql, input)
                : step.kind === 'json' ? json(step.id, input, step.values) : data(step.id, step.values)
              outputs.set(step.id, output)
            }
          })
          return send(200, { traces })
        }
        const before = functionSource()
        if (base !== before) return send(409, { error: 'Functions changed on disk. Reload Studio.' })
        const changes = before === body ? [] : [{ path: functionProjectFile, before, after: body }]
        if (functionAction === 'save') {
          apply(root, changes, null)
          return send(200, { applied: changes.length })
        }
        const graph = project.functions.find(graph => graph.id === id)
        if (!graph) throw new Error('Choose a function first.')
        const files = functionFiles({ ...project, functions: [graph] }, app)
        const prefix = posix.join(posix.dirname(app), 'lib/bragwave/functions') + '/'
        const existing: Record<string, string> = JSON.parse(read(root, functionManifest) ?? '{}')
        const retained = new Set(Object.keys(existing).filter(path => path.startsWith(prefix) && !files.has(path)))
        const oldHelper = prefix + '_sqlite.ts'
        if (![...retained].some(path => path !== oldHelper)) retained.delete(oldHelper)
        const fullPlan = [...changes, ...plan(root, files, retained, prefix, functionManifest, oldHelper)]
        const dependencyPlan = installPlan(root, { 'drizzle-orm': '1.0.0-rc.6', ...databaseProviders.postgres.dependencies })
        return applyPlan(fullPlan, dependencyPlan)
      }
      if (base !== undefined && base !== source()) return send(409, { error: 'Blueprint changed on disk. Reload Studio and review the latest version.' })
      const { changes, dependencyPlan } = preview(body)
      const hash = fingerprint({ changes, dependencyPlan })
      if (req.url === '/api/plan') return send(200, { changes, install: dependencyPlan?.packages ?? [], approval: hash })
      if (approval !== hash) return send(409, { error: 'Project changed. Preview the plan again.' })
      apply(root, changes, dependencyPlan)
      return send(200, { applied: changes.length })
    } catch (error) {
      send(400, { error: error instanceof Error ? error.message : 'Studio request failed.' })
    }
  })
  server.listen(port, '127.0.0.1', () => console.log(`Bragwave Studio at http://${host} for ${root}`))
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
})
