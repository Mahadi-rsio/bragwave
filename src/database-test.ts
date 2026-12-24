import { randomUUID } from 'node:crypto'
import { renameSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { parseEnv } from 'node:util'
import { executeDatabase } from './postgres-functions.js'
import { databaseProviders, type DatabaseProvider } from './database.js'
import { read, safe } from './workspace.js'

export function serverEnvironment(root: string, variable: string) {
  let config = process.env[variable]
  for (const path of ['.env.development.local', '.env.local', '.env.development', '.env']) {
    if (config) break
    config = parseEnv(read(root, path) ?? '')[variable]
  }
  if (!config) throw new Error(`Set ${variable} in your project’s server environment before testing.`)
  return config
}

function connectionUrl(value: unknown) {
  const invalid = 'Enter a PostgreSQL or Neon connection URL with a host and database name.'
  if (typeof value !== 'string' || /[\x00-\x20\x7f"'`\\#]/.test(value)) throw new Error(invalid)
  const url = URL.parse(value)
  if (!url || !['postgres:', 'postgresql:'].includes(url.protocol) || !url.hostname || url.pathname.length < 2) {
    throw new Error(invalid)
  }
  // Next.js expands dollar signs in dotenv values. Keep literal credentials intact.
  return value.replaceAll('$', '%24')
}

export async function saveDatabase(root: string, value: unknown) {
  const url = connectionUrl(value)
  const file = '.env.local'
  if (process.env.DATABASE_URL || parseEnv(read(root, '.env.development.local') ?? '').DATABASE_URL) {
    throw new Error('DATABASE_URL is overridden by the server environment or .env.development.local. Remove the override and restart Studio.')
  }
  const before = read(root, file)
  const body = before ?? ''
  const assignment = /^([ \t]*(?:export[ \t]+)?DATABASE_URL[ \t]*=[ \t]*)(?:"[^"\r\n]*"|'[^'\r\n]*'|[^#\r\n]*?)([ \t]*(?:#.*)?)$/gm
  const matches = [...body.matchAll(assignment)]
  const existing = parseEnv(body)
  if (matches.length > 1 || matches.length !== Number('DATABASE_URL' in existing)) {
    throw new Error('Use a single, one-line DATABASE_URL in .env.local.')
  }
  const newline = body.includes('\r\n') ? '\r\n' : '\n'
  const next = matches.length
    ? body.replace(assignment, (_, prefix, suffix) => prefix + '"' + url + '"' + suffix)
    : body + (body && !body.endsWith('\n') ? newline : '') + 'DATABASE_URL="' + url + '"' + newline
  const updated = parseEnv(next)
  if (updated.DATABASE_URL !== url || Object.keys(existing).some(key => key !== 'DATABASE_URL' && updated[key] !== existing[key])) {
    throw new Error('Check the formatting of .env.local before saving.')
  }
  await executeDatabase(url, 'SELECT 1')
  if (read(root, file) !== before) throw new Error('.env.local changed during the connection test. Try again.')
  const temporary = safe(root, file + '.' + randomUUID())
  try {
    writeFileSync(temporary, next, { flag: 'wx', mode: 0o600 })
    renameSync(temporary, safe(root, file))
  } finally {
    rmSync(temporary, { force: true })
  }
}

export async function testDatabase(root: string, provider: DatabaseProvider, value?: unknown) {
  if (value !== undefined) return executeDatabase(connectionUrl(value), 'SELECT 1')
  const config = serverEnvironment(root, databaseProviders[provider].environment)
  if (provider === 'postgres') return executeDatabase(config, 'SELECT 1')
  if (provider === 'sqlite') {
    try {
      const { DatabaseSync } = await import('node:sqlite')
      const db = new DatabaseSync(resolve(root, config), { readOnly: true })
      try { db.prepare('SELECT 1').get() } finally { db.close() }
    } catch {
      throw new Error('SQLite could not open the configured file. Create the database file first and check that it is readable.')
    }
    return
  }

  const require = createRequire(join(root, 'package.json'))
  let neon: (url: string) => { query: (sql: string, values: [], options: { fetchOptions: { signal: AbortSignal } }) => Promise<unknown> }
  try { ({ neon } = require('@neondatabase/serverless')) } catch {
    throw new Error('Apply the Neon connector first to install its driver, then test the connection.')
  }
  try {
    await neon(config).query('SELECT 1', [], { fetchOptions: { signal: AbortSignal.timeout(8000) } })
  } catch {
    throw new Error('Neon connection failed. Check DATABASE_URL and network access.')
  }
}
