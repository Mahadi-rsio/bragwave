import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync, cpSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const consumer = mkdtempSync(join(tmpdir(), 'bragwave-photovault-'))
const run = (command, args, cwd = consumer) => execFileSync(command, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] })
try {
  const [artifact] = JSON.parse(run('npm', ['pack', '--json', '--pack-destination', consumer], root))
  const fixture = join(root, 'examples/photovault')
  for (const path of ['package.json', 'package-lock.json', 'tsconfig.json', 'app/layout.tsx', 'app/page.tsx',
    'app/api/fixture-session/route.ts', 'lib/bragwave/server/resources.ts']) {
    cpSync(join(fixture, path), join(consumer, path))
  }
  run('npm', ['install', '--no-audit', '--no-fund', '--save-dev', join(consumer, artifact.filename)])
  const cli = (...args) => run(join(consumer, 'node_modules/.bin/bragwave'), args)
  assert.match(cli('init'), /Initialized/)
  const file = join(consumer, '.bragwave/upload.json')
  const first = readFileSync(file, 'utf8')
  const initTime = statSync(file).mtimeMs
  assert.match(cli('init'), /No changes/)
  assert.equal(readFileSync(file, 'utf8'), first)
  assert.equal(statSync(file).mtimeMs, initTime)
  cli('validate')
  writeFileSync(file, first.replace('"version": 1', '"version": 2'))
  assert.throws(() => cli('validate'))
  writeFileSync(file, first.replace('session.userId', 'store.objectKey'))
  assert.throws(() => cli('validate'))
  writeFileSync(file, first)

  const workspace = join(consumer, '_src-check')
  const srcProject = join(workspace, 'apps', 'web')
  mkdirSync(join(srcProject, 'src/app'), { recursive: true })
  cpSync(join(fixture, 'package.json'), join(srcProject, 'package.json'))
  cpSync(join(fixture, 'app/layout.tsx'), join(srcProject, 'src/app/layout.tsx'))
  cli('init', '--project', workspace)
  cli('generate', '--project', workspace, '--apply')
  assert.match(readFileSync(join(srcProject, 'src/app/api/photos/upload/route.ts'), 'utf8'), /uploadPhoto/)
  assert.match(cli('init', '--project', srcProject), /No changes/)
  rmSync(workspace, { recursive: true })

  cli('generate', '--apply')
  assert.equal(readFileSync(join(consumer, 'app/page.tsx'), 'utf8'), readFileSync(join(fixture, 'app/page.tsx'), 'utf8'))
  const route = join(consumer, 'app/api/photos/upload/route.ts')
  const generated = readFileSync(route, 'utf8')
  assert.match(cli('generate', '--apply'), /No changes/)
  writeFileSync(route, generated + '\n// developer edit\n')
  assert.throws(() => cli('generate', '--apply'))
  assert.match(readFileSync(route, 'utf8'), /developer edit/)
  writeFileSync(route, generated)
  const studio = spawn(process.execPath, ['node_modules/@bragwave/studio/dist/cli.js', 'dev'], { cwd: consumer, stdio: 'inherit' })
  await withServer(studio, 'http://127.0.0.1:4500', async base => {
    const html = await (await fetch(base)).text()
    assert.match(html, /editor.js/)
    assert.equal((await fetch(base + '/editor.js')).status, 200)
    assert.equal((await fetch(base + '/editor.css')).status, 200)
    const token = html.match(/name="studio-token" content="([^"]+)"/)?.[1]
    assert.ok(token)
    const draft = JSON.parse(first)
    draft.maxBytes = 100
    draft.plugins.push('health-check', 'text-stats')
    const body = JSON.stringify(draft, null, 2) + '\n'
    const headers = { origin: base, 'x-studio-token': token, 'content-type': 'application/json' }
    const post = (action, data, requestHeaders = headers) =>
      fetch(base + '/api/' + action, { method: 'POST', headers: requestHeaders, body: JSON.stringify(data) })
    assert.equal((await post('plan', { body }, { ...headers, origin: 'https://example.com' })).status, 403)
    const preview = await post('plan', { body })
    assert.equal(preview.status, 200)
    const { approval, install } = await preview.json()
    assert.deepEqual(install, ['zod@4.6.7'])
    const manifest = () => JSON.parse(readFileSync(join(consumer, 'package.json'), 'utf8'))
    assert.equal(manifest().dependencies.zod, undefined)
    assert.equal(readFileSync(file, 'utf8'), first)
    assert.equal((await post('apply', { body, approval: 'stale' })).status, 409)
    assert.equal((await post('apply', { body, approval })).status, 200)
    assert.equal(readFileSync(file, 'utf8'), body)
    assert.match(manifest().dependencies.zod, /4\.6\.7/)
    assert.match(cli('generate', '--apply'), /No changes/)
  })

  run('npm', ['uninstall', '--no-audit', '--no-fund', '@bragwave/studio'])
  run('npm', ['run', 'build'])
  const port = process.env.PHOTOVAULT_TEST_PORT ?? '4619'
  const base = 'http://127.0.0.1:' + port
  const next = (command) => spawn(process.execPath, ['node_modules/next/dist/bin/next', command, '-H', '127.0.0.1', '-p', port], {
    cwd: consumer, stdio: 'inherit', env: { ...process.env, PHOTOVAULT_TEST_TOKEN: 'fixture-session' },
  })
  const sharp = createRequire(join(consumer, 'package.json'))('sharp')
  const png = await sharp({ create: { width: 1, height: 1, channels: 3, background: '#224466' } }).png().toBuffer()
  const large = await sharp({ create: { width: 20, height: 20, channels: 3, background: '#224466' } }).png().toBuffer()
  const upload = (bytes, cookie) => {
    const form = new FormData()
    form.set('file', new File([bytes], 'photo.png'))
    return fetch(base + '/api/photos/upload', {
      method: 'POST', headers: { origin: base, ...(cookie ? { cookie } : {}) }, body: form,
    })
  }
  const cookie = 'photovault-test=fixture-session'
  await withServer(next('start'), base, async () => {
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
    await checkTextStatsClient(base)
    assert.equal((await stats({ text: 42 })).status, 400)
    assert.equal((await stats({ text: 'x'.repeat(1001) })).status, 400)
    assert.equal((await stats({ text: 'x'.repeat(8192) })).status, 413)
    assert.equal((await upload(png, cookie)).status, 401)
  })
  await withServer(next('dev'), base, async () => {
    assert.equal((await upload(png)).status, 401)
    const login = await fetch(base + '/api/fixture-session', {
      method: 'POST', headers: { origin: base }, body: 'fixture-session',
    })
    assert.equal(login.status, 204)
    const session = login.headers.get('set-cookie')?.split(';')[0]
    assert.equal(session, cookie)
    assert.equal((await upload(large, session)).status, 413)
    assert.equal((await upload('not an image', session)).status, 415)
    const response = await upload(png, session)
    assert.equal(response.status, 201)
    const photo = await response.json()
    assert.deepEqual(Object.keys(photo).sort(), ['contentType', 'createdAt', 'id', 'size'])
    assert.equal(photo.contentType, 'image/png')
    assert.deepEqual(readFileSync(join(consumer, '.photovault-data/objects', photo.id)), png)
    const stored = JSON.parse(readFileSync(join(consumer, '.photovault-data/metadata', photo.id + '.json'), 'utf8'))
    assert.equal(stored.ownerId, 'photovault-test-user')
  })
  console.log('Packed CLI, consumer build and endpoint checks passed')
} finally {
  rmSync(consumer, { recursive: true, force: true })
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

async function checkTextStatsClient(base) {
  const require = createRequire(join(consumer, 'package.json'))
  const { transpileModule, ModuleKind } = require('typescript')
  const target = join(consumer, '.client-test')
  mkdirSync(target)
  for (const name of ['text-stats-client', 'text-stats-schema']) {
    const source = readFileSync(join(consumer, 'lib/bragwave', name + '.ts'), 'utf8')
    const { outputText } = transpileModule(source, { compilerOptions: { module: ModuleKind.CommonJS } })
    writeFileSync(join(target, name + '.js'), outputText)
  }
  const { textStats } = require(join(target, 'text-stats-client.js'))
  const fetchHttp = globalThis.fetch
  try {
    globalThis.fetch = (path, options) => fetchHttp(new URL(path, base), options)
    assert.deepEqual(await textStats.analyze({ text: 'hello 🌊' }), { words: 2, characters: 7 })
    await assert.rejects(textStats.analyze({ text: 42 }))
  } finally {
    globalThis.fetch = fetchHttp
    rmSync(target, { recursive: true, force: true })
  }
}
