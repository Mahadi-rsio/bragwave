#!/usr/bin/env node
import { createHash, randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { parseArgs } from 'node:util'
import { compile, preset, validate } from './compiler.js'
import { apply, discover, plan, read, safe } from './workspace.js'

const blueprint = '.bragwave/upload.json'
const commands = ['init', 'validate', 'plan', 'generate', 'dev']

async function main() {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: { project: { type: 'string' }, apply: { type: 'boolean' }, plan: { type: 'boolean' }, help: { type: 'boolean' } },
  })
  const [command] = positionals
  if (values.help || !command) {
    console.log('bragwave <init|validate|plan|generate|dev> [--project <path>] [--apply|--plan]')
    return
  }
  if (!commands.includes(command) || positionals.length !== 1) throw new Error('Unknown command. Run bragwave --help.')
  const { root, app } = discover(values.project ?? process.cwd())

  function source() {
    const body = read(root, blueprint)
    if (body === null) throw new Error('Run bragwave init first.')
    return body
  }

  function preview(body: string) {
    const files = compile(validate(body), app)
    for (const extension of ['js', 'jsx', 'tsx', 'mjs', 'cjs']) {
      const route = `${app}/api/photos/upload/route.${extension}`
      if (read(root, route) !== null) throw new Error(`Route collision: ${route}`)
    }
    const changes = plan(root, files)
    const before = read(root, blueprint)
    if (before !== body) changes.unshift({ path: blueprint, before, after: body })
    return changes
  }

  if (command === 'init') {
    const current = read(root, blueprint)
    if (current !== null) return console.log('No changes. Studio is already initialized.')
    console.log(`Create ${blueprint} in ${root}`)
    if (values.plan) return
    mkdirSync(safe(root, '.bragwave'), { recursive: true })
    writeFileSync(safe(root, blueprint), preset, { flag: 'wx' })
    return console.log('Initialized the private photo upload blueprint.')
  }
  if (command === 'validate') {
    console.log(JSON.stringify(validate(source()), null, 2))
    return
  }
  if (command !== 'dev') {
    const changes = preview(source())
    if (!changes.length) return console.log('No changes.')
    console.log(JSON.stringify(changes, null, 2))
    if (command === 'generate' && values.apply && !values.plan) {
      apply(root, changes)
      console.log('Applied generated files.')
    }
    return
  }

  source()
  const host = '127.0.0.1:4500'
  const token = randomUUID()
  const fingerprint = (changes: unknown) => createHash('sha256').update(JSON.stringify(changes)).digest('hex')
  const asset = (name: string) => readFileSync(new URL(`../studio/${name}`, import.meta.url), 'utf8')
  const server = createServer(async (req, res) => {
    function send(status: number, body: unknown) {
      res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
      res.end(JSON.stringify(body))
    }
    try {
      if (req.headers.host !== host) return send(403, { error: 'Open the exact loopback URL printed by Studio.' })
      if (req.method === 'GET' && req.url === '/') {
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store',
          'Content-Security-Policy': "default-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'",
        })
        return res.end(asset('index.html').replace('__TOKEN__', token))
      }
      if (req.method === 'GET' && (req.url === '/studio.js' || req.url === '/studio.css')) {
        res.writeHead(200, { 'Content-Type': req.url.endsWith('.js') ? 'text/javascript' : 'text/css' })
        return res.end(asset(req.url.slice(1)))
      }
      if (req.method === 'GET' && req.url === '/api/blueprint') {
        return send(200, { body: source(), client: `${app === 'app' ? 'lib' : 'src/lib'}/bragwave/client.ts` })
      }
      if (req.method !== 'POST' || !['/api/plan', '/api/apply'].includes(req.url ?? '')) return send(404, {})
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
      const { body, approval } = JSON.parse(Buffer.concat(chunks).toString('utf8'))
      if (typeof body !== 'string') return send(400, { error: 'A blueprint is required.' })
      const changes = preview(body)
      const hash = fingerprint(changes)
      if (req.url === '/api/plan') return send(200, { changes, approval: hash })
      if (approval !== hash) return send(409, { error: 'Project changed. Preview the plan again.' })
      apply(root, changes)
      return send(200, { applied: changes.length })
    } catch (error) {
      send(400, { error: error instanceof Error ? error.message : 'Studio request failed.' })
    }
  })
  server.listen(4500, '127.0.0.1', () => console.log(`Bragwave Studio at http://${host} for ${root}`))
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
})
