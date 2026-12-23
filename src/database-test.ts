import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { parseEnv } from 'node:util'
import { databaseProviders, type DatabaseProvider } from './database.js'
import { read } from './workspace.js'

export async function testDatabase(root: string, provider: DatabaseProvider) {
  const variable = databaseProviders[provider].environment
  let config = process.env[variable]
  for (const path of ['.env.development.local', '.env.local', '.env.development', '.env']) {
    if (config) break
    config = parseEnv(read(root, path) ?? '')[variable]
  }
  if (!config) throw new Error(`Set ${variable} in your project’s server environment before testing.`)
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
