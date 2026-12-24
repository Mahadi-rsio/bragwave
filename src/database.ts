export const databaseProviders = {
  postgres: { title: 'PostgreSQL', environment: 'DATABASE_URL', dependencies: { postgres: '4.3.0' } },
  sqlite: { title: 'SQLite', environment: 'BRAGWAVE_SQLITE_PATH', dependencies: {} },
  neon: { title: 'Neon PostgreSQL', environment: 'DATABASE_URL', dependencies: { '@neondatabase/serverless': '1.2.2' } },
} as const

export type DatabaseProvider = keyof typeof databaseProviders

export const databasePlugins = {
  database: {
    title: 'Database Connector', version: 1, dependencies: { 'server-only': '0.0.1' },
    usage: 'Server module: lib/bragwave/server/database.ts',
  },
  'database-check': {
    title: 'Database Check', version: 1, dependencies: {}, requires: 'database',
    usage: 'Server only: await checkDatabase()',
  },
  'database-notes': {
    title: 'Database Notes', version: 1, dependencies: { zod: '4.6.7' }, requires: 'database',
    usage: "Server only: await createNote({ title: 'Hello' })",
  },
} as const
