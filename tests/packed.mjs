import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync, cpSync } from 'node:fs'
import { tmpdir } from 'node:os'
import postgres from 'postgres'
import { randomUUID } from 'node:crypto'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const url = process.env.BRAGWAVE_TEST_DATABASE_URL
if (!url) throw new Error('Set BRAGWAVE_TEST_DATABASE_URL to a disposable PostgreSQL database.')
const schema = 'studio_' + randomUUID().replaceAll('-', '')
const databaseUrl = new URL(url)
databaseUrl.searchParams.set('search_path', schema)
const database = postgres(databaseUrl.href, { max: 1 })
const consumer = mkdtempSync(join(tmpdir(), 'bragwave-consumer-'))
const buildArgs = process.platform === 'android' ? ['run', 'build', '--', '--webpack'] : ['run', 'build']
const run = (command, args, cwd = consumer) => execFileSync(command, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] })
try {
  await database.unsafe('CREATE SCHEMA ' + schema)
  assert.equal((await database`SELECT current_schema() AS schema`)[0].schema, schema)
  const packed = JSON.parse(run('npm', ['pack', '--json', '--pack-destination', consumer], root))
  const [artifact] = Array.isArray(packed) ? packed : Object.values(packed)
  const fixture = join(root, 'examples/photovault')
  for (const path of ['package.json', 'package-lock.json', 'tsconfig.json', 'app/layout.tsx', 'app/page.tsx']) {
    cpSync(join(fixture, path), join(consumer, path))
  }
  const consumerManifest = join(consumer, 'package.json')
  const cleanPackage = JSON.parse(readFileSync(consumerManifest, 'utf8'))
  delete cleanPackage.devDependencies['@bragwave/studio']
  delete cleanPackage.dependencies['drizzle-orm']
  delete cleanPackage.dependencies.postgres
  writeFileSync(consumerManifest, JSON.stringify(cleanPackage, null, 2))
  run('npm', ['install', '--no-audit', '--no-fund', '--save-dev', join(consumer, artifact.filename)])
  const cli = (...args) => run(join(consumer, 'node_modules/.bin/bragwave'), args)
  assert.match(cli('init'), /Initialized/)
  const file = join(consumer, '.bragwave/blueprint.json')
  const first = readFileSync(file, 'utf8')
  const initTime = statSync(file).mtimeMs
  assert.match(cli('init'), /No changes/)
  assert.equal(readFileSync(file, 'utf8'), first)
  assert.equal(statSync(file).mtimeMs, initTime)
  cli('validate')
  writeFileSync(file, first.replace('"version": 2', '"version": 3'))
  assert.throws(() => cli('validate'))
  writeFileSync(file, JSON.stringify({ ...JSON.parse(first), plugins: ['text-transform'] }))
  assert.throws(() => cli('validate'))
  writeFileSync(file, first)

  const workspace = join(consumer, '_src-check')
  const srcProject = join(workspace, 'apps', 'web')
  mkdirSync(join(srcProject, 'src/app'), { recursive: true })
  writeFileSync(join(srcProject, 'package.json'), JSON.stringify(cleanPackage, null, 2))
  cpSync(join(fixture, 'app/layout.tsx'), join(srcProject, 'src/app/layout.tsx'))
  cli('init', '--project', workspace)
  cli('generate', '--project', workspace, '--apply')
  assert.match(readFileSync(join(srcProject, 'src/app/api/bragwave/health/route.ts'), 'utf8'), /healthSchema/)
  assert.match(cli('init', '--project', srcProject), /No changes/)
  rmSync(join(srcProject, '.bragwave/blueprint.json'))
  writeFileSync(join(srcProject, '.bragwave/upload.json'), JSON.stringify({
    version: 1, id: 'legacy', plugins: ['private-photo', 'health-check'],
  }))
  assert.deepEqual(JSON.parse(cli('validate', '--project', srcProject)).plugins, ['health-check'])
  rmSync(workspace, { recursive: true })

  cli('generate', '--apply')
  assert.equal(readFileSync(join(consumer, 'app/page.tsx'), 'utf8'), readFileSync(join(fixture, 'app/page.tsx'), 'utf8'))
  const route = join(consumer, 'app/api/bragwave/health/route.ts')
  const generated = readFileSync(route, 'utf8')
  assert.match(cli('generate', '--apply'), /No changes/)
  writeFileSync(route, generated + '\n// developer edit\n')
  assert.throws(() => cli('generate', '--apply'))
  assert.match(readFileSync(route, 'utf8'), /developer edit/)
  writeFileSync(route, generated)
  const writeToken = 'fixture-database-write'
  const studio = spawn(process.execPath, ['node_modules/@bragwave/studio/dist/cli.js', 'dev', '--port', '4511'], { cwd: consumer, stdio: 'inherit' })
  await withServer(studio, 'http://127.0.0.1:4511', async base => {
    const page = await fetch(base)
    const html = await page.text()
    const styleNonce = html.match(/name="studio-style-nonce" content="([a-f0-9-]+)"/)?.[1]
    assert.ok(styleNonce)
    const policy = page.headers.get('content-security-policy')
    assert.ok(policy?.includes(`style-src 'self' 'nonce-${styleNonce}'`))
    assert.doesNotMatch(policy, /unsafe-inline/)
    const reloaded = await (await fetch(base)).text()
    assert.ok(!reloaded.includes(styleNonce))
    assert.match(html, /editor.js/)
    assert.equal((await fetch(base + '/editor.js')).status, 200)
    assert.equal((await fetch(base + '/editor.css')).status, 200)
    const token = html.match(/name="studio-token" content="([^"]+)"/)?.[1]
    assert.ok(token)
    const draft = { version: 1, id: 'starter', plugins: ['health-check'] }
    draft.plugins.push('text-stats', 'text-transform', 'database', 'database-check', 'database-notes')
    draft.database = { provider: 'postgres' }
    draft.connections = [
      { source: 'request', target: 'uppercase' },
      { source: 'uppercase', target: 'response' },
    ]
    const body = JSON.stringify(draft, null, 2) + '\n'
    const headers = { origin: base, 'x-studio-token': token, 'content-type': 'application/json' }
    const post = (action, data, requestHeaders = headers) =>
      fetch(base + '/api/' + action, { method: 'POST', headers: requestHeaders, body: JSON.stringify(data) })
    assert.equal((await post('plan', { body }, { ...headers, origin: 'https://example.com' })).status, 403)
    assert.equal((await post('database/test', { provider: 'postgres' })).status, 400)
    const envFile = join(consumer, '.env.local')
    const settings = 'OTHER="keep me"\r\n# project settings\r\n'
    writeFileSync(envFile, settings + 'DATABASE_URL=old\r\n', { mode: 0o644 })
    const saveUrl = { url: databaseUrl.href }
    assert.equal((await post('database/save', saveUrl, { ...headers, 'x-studio-token': 'wrong' })).status, 403)
    const saved = await post('database/save', saveUrl)
    assert.equal(saved.status, 200)
    assert.deepEqual(await saved.json(), { saved: true })
    const expected = settings + 'DATABASE_URL="' + databaseUrl.href + '"\r\n'
    assert.equal(readFileSync(envFile, 'utf8'), expected)
    assert.equal(statSync(envFile).mode & 0o777, 0o600)
    const badUrl = new URL(databaseUrl)
    badUrl.password = 'wrong-secret'
    for (const url of [badUrl.href, 'https://example.org', databaseUrl.href + '\nEXTRA=value']) {
      const failed = await post('database/save', { url })
      assert.equal(failed.status, 400)
      assert.doesNotMatch(await failed.text(), /wrong-secret|DATABASE_URL=/)
      assert.equal(readFileSync(envFile, 'utf8'), expected)
    }
    assert.equal((await post('database/test', { provider: 'postgres', url: badUrl.href })).status, 400)
    assert.equal(readFileSync(envFile, 'utf8'), expected)
    const connected = await post('database/test', { provider: 'postgres' })
    assert.equal(connected.status, 200)
    assert.deepEqual(await connected.json(), { connected: true })
    const invalid = { ...draft, connections: [{ source: 'uppercase', target: 'request' }] }
    const rejected = await post('plan', { body: JSON.stringify(invalid) })
    assert.equal(rejected.status, 400)
    assert.match((await rejected.json()).error, /connect Text input/)
    const noConnector = { ...draft, plugins: draft.plugins.filter(plugin => plugin !== 'database') }
    const missing = await post('plan', { body: JSON.stringify(noConnector) })
    assert.equal(missing.status, 400)
    assert.match((await missing.json()).error, /requires Database Connector/)
    const badProvider = { ...draft, database: { provider: 'unknown' } }
    assert.equal((await post('plan', { body: JSON.stringify(badProvider) })).status, 400)
    const unexpectedSetting = { ...draft, database: { provider: 'neon', url: 'placeholder' } }
    assert.equal((await post('plan', { body: JSON.stringify(unexpectedSetting) })).status, 400)
    const preview = await post('plan', { body })
    assert.equal(preview.status, 200)
    const { approval, install } = await preview.json()
    assert.deepEqual(install, ['server-only@0.0.1', 'postgres@4.3.0'])
    const manifest = () => JSON.parse(readFileSync(join(consumer, 'package.json'), 'utf8'))
    assert.match(manifest().dependencies.zod, /4\.6\.7/)
    assert.equal(readFileSync(file, 'utf8'), first)
    assert.equal((await post('apply', { body, approval: 'stale' })).status, 409)
    assert.equal((await post('apply', { body, approval })).status, 200)
    assert.equal(readFileSync(file, 'utf8'), body)
    assert.match(manifest().dependencies.zod, /4\.6\.7/)
    assert.match(cli('generate', '--apply'), /No changes/)
    const transformRoute = join(consumer, 'app/api/bragwave/text-transform/route.ts')
    assert.match(readFileSync(transformRoute, 'utf8'), /\.toUpperCase\(\)/)
    const lower = JSON.stringify({ ...draft, connections: [
      { source: 'request', target: 'lowercase' }, { source: 'lowercase', target: 'response' },
    ] })
    const rewire = await post('plan', { body: lower })
    assert.equal(rewire.status, 200)
    const { approval: lowerApproval } = await rewire.json()
    assert.equal((await post('apply', { body: lower, approval: lowerApproval })).status, 200)
    assert.match(readFileSync(transformRoute, 'utf8'), /\.toLowerCase\(\)/)
    const migrated = await (await fetch(base + '/api/blueprint')).json()
    assert.equal(migrated.body, lower)
    assert.equal(migrated.graph.version, 2)
    assert.equal(migrated.graph.workflow.nodes[2].kind, 'lowercase')
    assert.equal(migrated.extensionCatalog[0].id, 'text-schema')
    const workflow = migrated.graph
    workflow.extensions[0].settings = { inputName: 'message', maxLength: 11, allowEmpty: false }
    const invalidPort = structuredClone(workflow)
    invalidPort.workflow.edges[0].targetPort = 'text'
    const badEdge = await post('plan', { body: JSON.stringify(invalidPort) })
    assert.equal(badEdge.status, 400)
    assert.match((await badEdge.json()).error, /matching output and input/)
    const missingSchema = structuredClone(workflow)
    missingSchema.extensions = []
    const noSchema = await post('plan', { body: JSON.stringify(missingSchema) })
    assert.equal(noSchema.status, 400)
    assert.match((await noSchema.json()).error, /choose a Text Schema/)
    const cycle = structuredClone(workflow)
    const [request, validate, lowerNode, response] = cycle.workflow.nodes
    const upperNode = { id: 'upper', kind: 'uppercase', position: { x: 0, y: 400 } }
    cycle.workflow.nodes = [request, validate, lowerNode, upperNode, response]
    cycle.workflow.edges.push(
      { source: 'upper', sourcePort: 'text', target: 'upper', targetPort: 'text' },
    )
    assert.equal((await post('plan', { body: JSON.stringify(cycle) })).status, 400)
    const v2 = JSON.stringify(workflow, null, 2) + '\n'
    assert.equal((await post('plan', { body: v2, base: first })).status, 409)
    const planV2 = await post('plan', { body: v2, base: lower })
    assert.equal(planV2.status, 200)
    const { approval: approvalV2 } = await planV2.json()
    assert.equal((await post('apply', { body: v2, base: lower, approval: approvalV2 })).status, 200)
    assert.equal(readFileSync(file, 'utf8'), v2)
    assert.match(readFileSync(transformRoute, 'utf8'), /parsed.data\["message"\]\.toLowerCase/)
    workflow.workflow.nodes[0].position.x += 50
    const layoutOnly = await post('plan', { body: JSON.stringify(workflow, null, 2) + '\n', base: v2 })
    assert.deepEqual((await layoutOnly.json()).changes.map(change => change.path), ['.bragwave/blueprint.json'])
    const responseEdge = workflow.workflow.edges.find(edge => edge.target === 'response')
    assert.ok(responseEdge)
    workflow.workflow.nodes.push({ id: 'save-text', kind: 'save-text', position: { x: 0, y: 250 } })
    responseEdge.target = 'save-text'
    workflow.workflow.edges.push({ source: 'save-text', sourcePort: 'text', target: 'response', targetPort: 'text' })
    const withoutDatabase = { ...workflow, plugins: workflow.plugins.filter(plugin => plugin !== 'database') }
    const requiresDb = await post('plan', { body: JSON.stringify(withoutDatabase) })
    assert.match((await requiresDb.json()).error, /configure Database Connector/)
    workflow.extensions.push({ ...workflow.extensions[0], id: 'unused-text' })
    const withStorage = JSON.stringify(workflow)
    const storagePreview = await (await post('plan', { body: withStorage, base: v2 })).json()
    assert.equal((await post('apply', { body: withStorage, base: v2, approval: storagePreview.approval })).status, 200)
    workflow.extensions.pop()
    const withoutUnused = JSON.stringify(workflow)
    const schemaPath = 'lib/bragwave/schemas/unused-text.ts'
    const original = readFileSync(join(consumer, schemaPath), 'utf8')
    writeFileSync(join(consumer, schemaPath), original + '// local edit\n')
    const conflict = await post('plan', { body: withoutUnused, base: withStorage })
    assert.match((await conflict.json()).error, /has local edits/)
    writeFileSync(join(consumer, schemaPath), original)
    const removePreview = await (await post('plan', { body: withoutUnused, base: withStorage })).json()
    assert.equal(removePreview.changes.find(change => change.path === schemaPath)?.after, null)
    assert.equal((await post('apply', { body: withoutUnused, base: withStorage, approval: removePreview.approval })).status, 200)
    assert.throws(() => readFileSync(join(consumer, schemaPath)), { code: 'ENOENT' })

    const apiProject = await (await fetch(base + '/api/api-project')).json()
    assert.deepEqual(apiProject.graph.apis, [])
    const httpRequest = { id: 'request', kind: 'httpRequest', position: { x: 0, y: 0 }, fields: [
      { name: 'name', type: 'string', required: true, min: 2, max: 40, trim: true },
      { name: 'score', type: 'integer', required: true, min: 0 },
      { name: 'active', type: 'boolean', required: true },
      { name: 'profile', type: 'object', required: false, fields: [
        { name: 'email', type: 'string', required: true, format: 'email' },
      ] },
      { name: 'tags', type: 'string', array: true, required: false },
    ] }
    const httpResponse = { id: 'response', kind: 'httpResponse', position: { x: 0, y: 300 }, status: 201 }
    const echo = { id: 'echo', nodes: [httpRequest, httpResponse], links: [
      { source: 'request', target: 'response', input: 'data' },
    ] }
    const create = { id: 'create-item', nodes: [httpRequest, httpResponse, {
      id: 'insert', kind: 'insert', position: { x: 0, y: 150 }, schema, table: 'users',
      mappings: [{ column: 'db_name', field: 'name' }], returning: ['id', 'db_name'],
    }], links: [
      { source: 'request', target: 'insert', input: 'data' },
      { source: 'postgres', target: 'insert', input: 'database' },
      { source: 'insert', target: 'response', input: 'data' },
    ] }
    apiProject.graph.apis.push(echo, create)
    const apiBody = JSON.stringify(apiProject.graph)
    const input = { name: '  Ada  ', score: 9, active: true, profile: { email: 'ada@example.com' }, tags: ['one'] }
    const testApi = (id, value) => post('api-project/test', { body: apiBody, id, input: value })
    const accepted = await (await testApi('echo', input)).json()
    assert.deepEqual(accepted.response, { status: 201, body: { ...input, name: 'Ada' } })
    for (const invalid of [{}, { ...input, extra: true }, { ...input, score: 1.2 }, { ...input, profile: { email: 'bad' } }]) {
      assert.equal((await testApi('echo', invalid)).status, 400)
    }
    const invalidGraph = structuredClone(apiProject.graph)
    invalidGraph.apis[0].nodes[0].fields.push(httpRequest.fields[0])
    assert.equal((await post('api-project/plan', { body: JSON.stringify(invalidGraph), id: 'echo', base: null })).status, 400)
    const applyApi = async (id, base) => {
      const draft = { id, base, body: apiBody }
      const preview = await (await post('api-project/plan', draft)).json()
      assert.ok(preview.changes.some(change => change.path === 'app/api/' + id + '/route.ts'))
      assert.equal((await post('api-project/apply', { ...draft, approval: preview.approval })).status, 200)
    }
    await applyApi('echo', null)
    const moved = structuredClone(apiProject.graph)
    moved.apis[0].nodes[0].position.x += 20
    const layout = await (await post('api-project/plan', { body: JSON.stringify(moved), id: 'echo', base: apiBody })).json()
    assert.deepEqual(layout.changes.map(change => change.path), ['.bragwave/apis.json'])
    const collision = structuredClone(apiProject.graph)
    collision.apis[0].id = 'collision'
    mkdirSync(join(consumer, 'app/api/collision'))
    writeFileSync(join(consumer, 'app/api/collision/route.ts'), 'export const GET = () => new Response()')
    assert.equal((await post('api-project/plan', { body: JSON.stringify(collision), id: 'collision', base: apiBody })).status, 400)
    const workspace = await (await fetch(base + '/api/function-project')).json()
    assert.equal(workspace.body, null)
    const functionProject = workspace.graph
    assert.equal(functionProject.version, 2)
    assert.equal(functionProject.path, undefined)
    functionProject.table = { name: 'items', columns: [
      { name: 'name', type: 'TEXT', required: true }, { name: 'score', type: 'REAL', required: true },
      { name: 'active', type: 'BOOLEAN', required: true },
    ] }
    const insertion = {
      id: 'save-item',
      nodes: [
        { id: 'result', kind: 'json', position: { x: 0, y: 330 }, json: '{}', fields: [{ name: 'source', value: 'insert' }] },
        { id: 'data', kind: 'json', position: { x: 0, y: 0 },
          json: JSON.stringify({ score: 4.5 }), fields: [{ name: 'active', value: true }] },
        { id: 'insert', kind: 'query', position: { x: 0, y: 110 },
          sql: 'INSERT INTO items (name, score, active) VALUES ($name, $score, $active) RETURNING name, score, active' },
        { id: 'seed', kind: 'data', position: { x: 0, y: 500 }, fields: [{ name: 'name', value: "O'Reilly" }] },
        { id: 'check', kind: 'query', position: { x: 0, y: 440 },
          sql: "SELECT $rows::jsonb->0->>'name' AS name, $source::text AS source" },
      ],
      links: [
        { source: 'seed', target: 'data', input: 'data' },
        { source: 'postgres', target: 'insert', input: 'database' }, { source: 'data', target: 'insert', input: 'data' },
        { source: 'insert', target: 'result', input: 'data' },
        { source: 'postgres', target: 'check', input: 'database' }, { source: 'result', target: 'check', input: 'data' },
      ],
    }
    functionProject.functions = [insertion, { id: 'read-items',
      nodes: [{ id: 'select', kind: 'query', position: { x: 0, y: 110 }, sql: 'SELECT name, score, active FROM items' }],
      links: [{ source: 'postgres', target: 'select', input: 'database' }],
    }]
    const functionsBody = JSON.stringify(functionProject)
    const legacyProject = structuredClone(functionProject)
    legacyProject.version = 1
    legacyProject.path = '.bragwave/studio.sqlite'
    for (const graph of legacyProject.functions) {
      for (const link of graph.links) if (link.source === 'postgres') link.source = 'sqlite'
    }
    const legacyPreview = await post('function-project/plan', { body: JSON.stringify(legacyProject), base: null, id: 'save-item' })
    assert.equal(legacyPreview.status, 200)
    const missingDb = structuredClone(functionProject)
    missingDb.functions[0].links = missingDb.functions[0].links.filter(link => link.source !== 'postgres')
    const blocked = await post('function-project/test', { body: JSON.stringify(missingDb), id: 'save-item' })
    assert.match((await blocked.json()).error, /connect the PostgreSQL/)
    writeFileSync(join(consumer, '.env.local'), '')
    const onlyJson = { ...functionProject, functions: [{
      id: 'json-only', nodes: [{ id: 'json', kind: 'json', position: { x: 0, y: 0 }, json: '{"ready":true}' }], links: [],
    }] }
    const local = await post('function-project/test', { body: JSON.stringify(onlyJson), id: 'json-only' })
    assert.deepEqual((await local.json()).traces, [{ id: 'json', rows: [{ ready: true }] }])
    const missingConnection = await post('function-project/test', { body: functionsBody, id: 'save-item' })
    assert.match((await missingConnection.json()).error, /DATABASE_URL/)
    writeFileSync(join(consumer, '.env.local'), 'DATABASE_URL=' + databaseUrl.href + '\n', { mode: 0o600 })
    assert.equal((await post('function-project/table', { body: functionsBody })).status, 200)
    await database.unsafe("CREATE TABLE users (id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY, db_name TEXT NOT NULL, private_value TEXT DEFAULT 'hidden')")
    assert.equal((await post('database/tables', {}, { ...headers, 'x-studio-token': 'wrong' })).status, 403)
    const { tables } = await (await post('database/tables', {})).json()
    const users = tables.find(table => table.schema === schema && table.name === 'users')
    assert.deepEqual(users.columns.map(column => [column.name, column.insertable, column.required, column.returnable]), [
      ['id', false, false, true], ['db_name', true, true, true], ['private_value', true, false, true],
    ])
    for (const invalid of [
      { mappings: [{ column: 'db_name', field: 'missing' }] },
      { mappings: [{ column: 'db_name', field: 'name' }, { column: 'db_name', field: 'active' }] },
      { returning: ['id', 'id'] }, { table: 'users; DROP TABLE users' },
    ]) {
      const graph = structuredClone(apiProject.graph)
      Object.assign(graph.apis[1].nodes[2], invalid)
      assert.equal((await post('api-project/plan', { id: 'create-item', body: JSON.stringify(graph), base: apiBody })).status, 400)
    }
    const disconnected = structuredClone(apiProject.graph)
    disconnected.apis[1].links = create.links.filter(link => link.source !== 'request')
    assert.equal((await post('api-project/plan', { id: 'create-item', body: JSON.stringify(disconnected), base: apiBody })).status, 400)
    const rehearsalApi = await (await testApi('create-item', input)).json()
    assert.deepEqual(rehearsalApi.response.body, { id: 1, db_name: 'Ada' })
    assert.equal((await database`SELECT count(*)::int AS count FROM users`)[0].count, 0)
    assert.equal((await database`SELECT count(*)::int AS count FROM items`)[0].count, 0)
    const builtIn = structuredClone(functionProject)
    const builder = builtIn.functions[0]
    builder.nodes = [
      { id: 'data', kind: 'data', position: { x: 0, y: 0 }, fields: [
        { name: 'name', value: "O'Reilly" }, { name: 'score', value: 4.5 }, { name: 'active', value: true },
      ] },
      { id: 'add', kind: 'insert', position: { x: 0, y: 100 }, table: 'items', columns: 'name, score, active' },
      { id: 'find', kind: 'select', position: { x: 0, y: 200 }, table: 'items', columns: 'name, score', column: 'active', parameter: 'active', limit: 5 },
      { id: 'delete', kind: 'delete', position: { x: 0, y: 300 }, table: 'items', column: 'name', parameter: 'name' },
    ]
    builder.links = ['add', 'find', 'delete'].flatMap(target => [
      { source: 'postgres', target, input: 'database' }, { source: 'data', target, input: 'data' },
    ])
    const builtInTest = await post('function-project/test', { body: JSON.stringify(builtIn), id: 'save-item' })
    assert.equal(builtInTest.status, 200)
    const { traces: structured } = await builtInTest.json()
    assert.deepEqual(structured.slice(2).map(step => step.id), ['add', 'find', 'delete'])
    assert.deepEqual(structured[3].rows, [{ name: "O'Reilly", score: 4.5 }])
    assert.deepEqual(structured[4].rows, [{ name: "O'Reilly", score: 4.5, active: true }])
    const unsafeDelete = structuredClone(builtIn)
    unsafeDelete.functions[0].nodes[3].column = ''
    const rejectedDelete = await post('function-project/test', { body: JSON.stringify(unsafeDelete), id: 'save-item' })
    assert.equal(rejectedDelete.status, 400)
    assert.match((await rejectedDelete.json()).error, /Invalid SQL identifier/)
    const filterMissing = structuredClone(builtIn)
    filterMissing.functions[0].nodes[2].parameter = 'unbound'
    const missingValue = await post('function-project/test', { body: JSON.stringify(filterMissing), id: 'save-item' })
    assert.equal(missingValue.status, 400)
    assert.match((await missingValue.json()).error, /field unbound/)
    const builtInPlan = await (await post('function-project/plan', { body: JSON.stringify(builtIn), base: null, id: 'save-item' })).json()
    assert.match(builtInPlan.changes.find(change => change.path.endsWith('/save-item.ts')).after, /DELETE FROM/)

    for (const json of ['{', '[]', 'null', '{"bad-key":1}', '{"score":1e999}']) {
      const invalidJson = structuredClone(functionProject)
      invalidJson.functions[0].nodes.find(node => node.id === 'data').json = json
      const rejected = await post('function-project/plan', { body: JSON.stringify(invalidJson), base: null, id: 'save-item' })
      assert.equal(rejected.status, 400)
      assert.match((await rejected.json()).error, /valid JSON object/)
    }
    const rehearsal = await (await post('function-project/test', { body: functionsBody, id: 'save-item' })).json()
    assert.deepEqual(rehearsal.traces.map(step => step.id), ['postgres', 'seed', 'data', 'insert', 'result', 'check'])
    assert.deepEqual(rehearsal.traces[2].rows, [{ name: "O'Reilly", score: 4.5, active: true }])
    assert.deepEqual(rehearsal.traces[4].rows, [{ rows: [{ name: "O'Reilly", score: 4.5, active: true }], source: 'insert' }])
    assert.deepEqual(rehearsal.traces.at(-1).rows, [{ name: "O'Reilly", source: 'insert' }])
    const cyclic = structuredClone(functionProject)
    cyclic.functions[0].links[0].source = 'result'
    const cycleResponse = await post('function-project/plan', { body: JSON.stringify(cyclic), base: null, id: 'save-item' })
    assert.equal(cycleResponse.status, 400)
    assert.match((await cycleResponse.json()).error, /cycle/)
    assert.equal((await database`SELECT count(*)::int AS count FROM items`)[0].count, 0)
    const malformed = structuredClone(functionProject)
    malformed.functions[0].nodes.find(node => node.id === 'insert').sql += '; DELETE FROM items'
    const multiple = await (await post('function-project/test', { body: JSON.stringify(malformed), id: 'save-item' })).json()
    assert.match(multiple.traces.at(-1).error, /one SQL statement/)
    const quoted = structuredClone(functionProject)
    quoted.functions[0].nodes.find(node => node.id === 'check').sql = "SELECT $source::text AS source, '$name' AS literal, $$;$$ AS quoted; -- $ignored"
    const literals = await (await post('function-project/test', { body: JSON.stringify(quoted), id: 'save-item' })).json()
    assert.deepEqual(literals.traces.at(-1).rows, [{ source: 'insert', literal: '$name', quoted: ';' }])
    const broken = structuredClone(functionProject)
    broken.functions[0].nodes.find(node => node.id === 'check').sql = 'SELECT * FROM missing_table'
    const failure = await (await post('function-project/test', { body: JSON.stringify(broken), id: 'save-item' })).json()
    assert.equal(failure.traces.at(-1).id, 'check')
    assert.match(failure.traces.at(-1).error, /42P01/)
    assert.equal((await database`SELECT count(*)::int AS count FROM items`)[0].count, 0)
    const live = structuredClone(functionProject)
    live.table.name = 'studio_items'
    live.functions[0].nodes.find(node => node.id === 'insert').sql =
      'INSERT INTO studio_items (name, score, active) VALUES ($name, $score, $active) RETURNING *'
    const liveBody = JSON.stringify(live)
    assert.equal((await post('function-project/table', { body: liveBody })).status, 200)
    const liveRun = { body: liveBody, id: 'save-item' }
    assert.equal((await post('function-project/run', liveRun, { ...headers, 'x-studio-token': 'invalid' })).status, 403)
    const committed = await (await post('function-project/run', liveRun)).json()
    assert.deepEqual(committed.traces, rehearsal.traces)
    const readBack = structuredClone(live)
    readBack.functions[1].nodes[0].sql = 'SELECT name, score, active FROM studio_items'
    const readResult = await (await post('function-project/test', { body: JSON.stringify(readBack), id: 'read-items' })).json()
    assert.deepEqual(readResult.traces.at(-1).rows, [{ name: "O'Reilly", score: 4.5, active: true }])
    live.functions[0].nodes.find(node => node.id === 'check').sql = 'SELECT * FROM missing_table'
    const failedRun = await (await post('function-project/run', { body: JSON.stringify(live), id: 'save-item' })).json()
    assert.match(failedRun.traces.at(-1).error, /42P01/)
    assert.equal((await database`SELECT count(*)::int AS count FROM studio_items`)[0].count, 1)
    assert.equal((await (await fetch(base + '/api/function-project')).json()).body, null)
    const writePlan = await (await post('function-project/plan', { body: functionsBody, base: null, id: 'save-item' })).json()
    assert.ok(!JSON.stringify(writePlan).includes(databaseUrl.href))
    assert.ok(writePlan.changes.some(change => change.path === 'lib/bragwave/functions/save-item.ts'))
    assert.deepEqual(writePlan.install, ['drizzle-orm@1.0.0-rc.6'])
    assert.match(writePlan.changes.find(change => change.path.endsWith('/_postgres.ts')).after, /drizzle-orm\/postgres-js/)
    assert.equal((await post('function-project/apply', { body: functionsBody, base: null, id: 'save-item', approval: writePlan.approval })).status, 200)
    await applyApi('create-item', apiBody)
    const readPlan = await (await post('function-project/plan', { body: functionsBody, base: functionsBody, id: 'read-items' })).json()
    assert.equal((await post('function-project/apply', { body: functionsBody, base: functionsBody, id: 'read-items', approval: readPlan.approval })).status, 200)
    assert.equal(readFileSync(file, 'utf8'), withoutUnused)
    for (const id of ['save-item', 'read-items']) {
      const module = readFileSync(join(consumer, `lib/bragwave/functions/${id}.ts`), 'utf8')
      assert.match(module, /export function run/)
      assert.doesNotMatch(module, /postgresql:/)
    }
    assert.match(readFileSync(join(consumer, 'lib/bragwave/functions/_postgres.ts'), 'utf8'), /DATABASE_URL/)
  })

  const testRoute = join(consumer, 'app/api/database-test')
  mkdirSync(testRoute)
  writeFileSync(join(testRoute, 'route.ts'), `
import { checkDatabase } from '../../../lib/bragwave/server/database-check'
import { createNote, findNote } from '../../../lib/bragwave/server/database-notes'
export const runtime = 'nodejs'
export async function POST(request: Request) {
  const ready = await checkDatabase()
  const note = await createNote(await request.json())
  return Response.json({ ready, note, found: await findNote(note.id) })
}
`)
  const generatedRoute = join(consumer, 'app/api/function-fixture')
  mkdirSync(generatedRoute)
  writeFileSync(join(generatedRoute, 'route.ts'), `
import { run as save } from '../../../lib/bragwave/functions/save-item'
import { run as read } from '../../../lib/bragwave/functions/read-items'
export async function POST() {
  await save()
  return Response.json(await read())
}
`)
  const postgresBlueprint = readFileSync(file, 'utf8')
  const neon = JSON.parse(postgresBlueprint)
  neon.database.provider = 'neon'
  writeFileSync(file, JSON.stringify(neon))
  assert.deepEqual(JSON.parse(cli('plan')).install, ['@neondatabase/serverless@1.2.2'])
  cli('generate', '--apply')
  run('npm', buildArgs)
  writeFileSync(file, postgresBlueprint)
  cli('generate', '--apply')

  await database.unsafe(readFileSync(join(consumer, '.bragwave/sql/notes.sql'), 'utf8'))
  await database.unsafe(readFileSync(join(consumer, '.bragwave/sql/workflow-text.sql'), 'utf8'))
  assert.equal((await database`SELECT count(*)::int AS count FROM bragwave_notes`)[0].count, 0)

  run('npm', ['uninstall', '--no-audit', '--no-fund', '@bragwave/studio'])
  run('npm', buildArgs)
  const port = process.env.PHOTOVAULT_TEST_PORT ?? '4619'
  const base = 'http://127.0.0.1:' + port
  const next = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '-H', '127.0.0.1', '-p', port], {
    cwd: consumer, stdio: 'inherit', env: { ...process.env, DATABASE_URL: databaseUrl.href, BRAGWAVE_DATABASE_WRITE_TOKEN: writeToken },
  })
  await withServer(next, base, async () => {
    const apiRequest = (id, body, token) => fetch(base + '/api/' + id, {
      method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) },
      body: JSON.stringify(body),
    })
    const valid = { name: '  Ada  ', score: 9, active: true }
    const echoed = await apiRequest('echo', valid)
    assert.equal(echoed.status, 201)
    assert.deepEqual(await echoed.json(), { ...valid, name: 'Ada' })
    assert.equal((await apiRequest('echo', { ...valid, score: '9' })).status, 400)
    assert.equal((await fetch(base + '/api/echo', { method: 'POST', body: '{}' })).status, 415)
    assert.equal((await fetch(base + '/api/echo', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{' })).status, 400)
    assert.equal((await apiRequest('create-item', valid)).status, 401)
    assert.equal((await apiRequest('create-item', {}, writeToken)).status, 400)
    const created = await apiRequest('create-item', valid, writeToken)
    assert.equal(created.status, 201)
    assert.deepEqual(await created.json(), { id: 2, db_name: 'Ada' })
    assert.deepEqual(await database`SELECT db_name, private_value FROM users`.then(rows => [...rows]), [{ db_name: 'Ada', private_value: 'hidden' }])
    const functionResponse = await fetch(base + '/api/function-fixture', { method: 'POST' })
    assert.equal(functionResponse.status, 200)
    assert.deepEqual((await functionResponse.json())[0].rows, [{ name: "O'Reilly", score: 4.5, active: true }])
    const title = "O'Reilly ? $1"
    const saved = await fetch(base + '/api/database-test', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ title }),
    })
    assert.equal(saved.status, 200)
    const { ready, note, found } = await saved.json()
    assert.equal(ready, true)
    assert.equal(note.title, title)
    assert.deepEqual(found, note)
    assert.equal((await database`SELECT title FROM bragwave_notes WHERE id = ${note.id}`)[0].title, title)
    const health = await fetch(base + '/api/bragwave/health')
    assert.equal(health.status, 200)
    assert.deepEqual(await health.json(), { status: 'ok' })
    const stats = input => fetch(base + '/api/bragwave/text-stats', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input),
    })
    const result = await stats({ text: 'Hello world' })
    assert.equal(result.status, 200)
    assert.deepEqual(await result.json(), { words: 2, characters: 11 })
    const empty = await stats({ text: '' })
    assert.deepEqual(await empty.json(), { words: 0, characters: 0 })
    await checkGeneratedClients(base, writeToken)
    assert.equal((await stats({ text: 42 })).status, 400)
    assert.equal((await stats({ text: 'x'.repeat(1001) })).status, 400)
    assert.equal((await stats({ text: 'x'.repeat(8192) })).status, 413)
    const transform = (input, token = writeToken) => fetch(base + '/api/bragwave/text-transform', {
      method: 'POST', headers: { 'content-type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify(input),
    })
    assert.equal((await transform({ message: 'No access' }, 'invalid')).status, 401)
    const transformed = await transform({ message: 'Hello WORLD' })
    assert.equal(transformed.status, 200)
    assert.deepEqual(await transformed.json(), { text: 'hello world' })
    assert.equal((await transform({ message: 42 })).status, 400)
    assert.equal((await transform({ message: '' })).status, 400)
    assert.equal((await transform({ message: 'longer than eleven' })).status, 400)
    const rows = await database`SELECT body FROM bragwave_workflow_text ORDER BY body`
    assert.deepEqual(rows.map(row => row.body), ['hello', 'hello world'])
  })
  console.log('Packed CLI, consumer build and endpoint checks passed')
} finally {
  try {
    await database.unsafe('DROP SCHEMA IF EXISTS ' + schema + ' CASCADE')
  } finally {
    await database.end()
    rmSync(consumer, { recursive: true, force: true })
  }
}

async function withServer(server, base, test) {
  const exited = new Promise(resolve => server.once('exit', resolve))
  try {
    for (let attempt = 0; attempt < 100; attempt++) {
      if (server.exitCode !== null) throw new Error(`Server at ${base} exited: ${server.exitCode}`)
      let ready = false
      try { ready = (await fetch(base)).ok } catch {}
      if (ready) {
        await test(base)
        return
      }
      await new Promise(resolve => setTimeout(resolve, 200))
    }
    throw new Error(`Server at ${base} did not become ready`)
  } finally {
    server.kill()
    await exited
  }
}

async function checkGeneratedClients(base, token) {
  const require = createRequire(join(consumer, 'package.json'))
  const { transpileModule, ModuleKind } = require('typescript')
  const target = join(consumer, '.client-test')
  mkdirSync(join(target, 'schemas'), { recursive: true })
  mkdirSync(join(target, 'apis'))
  for (const name of ['apis/echo', 'text-stats-client', 'text-stats-schema', 'text-transform-client', 'text-transform-schema', 'schemas/text-schema']) {
    const source = readFileSync(join(consumer, 'lib/bragwave', name + '.ts'), 'utf8')
    const { outputText } = transpileModule(source, { compilerOptions: { module: ModuleKind.CommonJS } })
    writeFileSync(join(target, name + '.js'), outputText)
  }
  const { textStats } = require(join(target, 'text-stats-client.js'))
  const { textTransform } = require(join(target, 'text-transform-client.js'))
  const fetchHttp = globalThis.fetch
  try {
    globalThis.fetch = (path, options) => fetchHttp(new URL(path, base), options)
    const echo = require(join(target, 'apis/echo.js'))
    assert.deepEqual(await echo.post({ name: '  Ada  ', score: 9, active: true }), { name: 'Ada', score: 9, active: true })
    await assert.rejects(echo.post({ name: 'Ada', score: 'bad', active: true }))
    assert.deepEqual(await textStats.analyze({ text: 'hello 🌊' }), { words: 2, characters: 7 })
    await assert.rejects(textStats.analyze({ text: 42 }))
    assert.deepEqual(await textTransform.run({ message: 'HELLO' }, { token, origin: base }), { text: 'hello' })
    await assert.rejects(textTransform.run({ text: 'wrong field' }, { token, origin: base }))
  } finally {
    globalThis.fetch = fetchHttp
    rmSync(target, { recursive: true, force: true })
  }
}
