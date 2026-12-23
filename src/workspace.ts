import { createHash, randomUUID } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'

export function discover(start: string) {
  for (let candidate = resolve(start); ; candidate = dirname(candidate)) {
    const manifest = join(candidate, 'package.json')
    if (existsSync(manifest)) {
      const pkg = JSON.parse(readFileSync(manifest, 'utf8'))
      if (pkg.dependencies?.next || pkg.devDependencies?.next) {
        const apps = ['app', 'src/app'].filter(app => readdirSync(candidate).includes(app.split('/')[0]) &&
          ['tsx', 'ts', 'jsx', 'js'].some(ext => existsSync(join(candidate, app, `layout.${ext}`))))
        if (apps.length !== 1) throw new Error(`Expected one App Router layout in ${candidate}`)
        return { root: realpathSync(candidate), app: apps[0] }
      }
    }
    if (dirname(candidate) === candidate) throw new Error('No Next.js App Router project found. Pass --project <path>.')
  }
}

export function safe(root: string, path: string) {
  let current = root
  for (const segment of path.split('/')) {
    if (!segment || segment === '..' || segment === '.' || segment.includes('\\')) throw new Error('Invalid project path')
    current = join(current, segment)
    try {
      if (lstatSync(current).isSymbolicLink()) throw new Error(`Symlink in project path: ${path}`)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    }
  }
  return current
}

export function read(root: string, path: string) {
  try {
    return readFileSync(safe(root, path), 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw error
  }
}

const digest = (value: string) => createHash('sha256').update(value).digest('hex')
const manifest = '.bragwave/generated.json'
type Change = { path: string; before: string | null; after: string }

export function plan(root: string, files: Map<string, string>): Change[] {
  const hashes = JSON.parse(read(root, manifest) ?? '{}')
  const changes: Change[] = []
  const next = Object.fromEntries([...files].map(([path, body]) => [path, digest(body)]))
  for (const [path, after] of [...files, [manifest, JSON.stringify(next, null, 2) + '\n']]) {
    const before = read(root, path)
    if (path !== manifest && before !== null && hashes[path] !== digest(before)) {
      throw new Error(`Conflict: ${path} exists or has local edits. Preserve your file and move custom logic before regenerating.`)
    }
    if (before !== after) changes.push({ path, before, after })
  }
  return changes
}

function replace(root: string, path: string, body: string) {
  const target = safe(root, path)
  mkdirSync(dirname(target), { recursive: true })
  const staged = target + '.' + randomUUID() + '.tmp'
  try {
    writeFileSync(staged, body, { flag: 'wx' })
    renameSync(staged, target)
  } finally {
    rmSync(staged, { force: true })
  }
}

export function apply(root: string, changes: Change[]) {
  if (!changes.length) return
  const journal = '.bragwave/apply-journal.json'
  writeFileSync(safe(root, journal), JSON.stringify(changes), { flag: 'wx', mode: 0o600 })
  const applied: Change[] = []
  try {
    for (const change of changes) {
      if (read(root, change.path) !== change.before) throw new Error(`Stale plan: ${change.path}`)
      replace(root, change.path, change.after)
      applied.push(change)
    }
  } catch (error) {
    for (const change of applied.reverse()) {
      if (read(root, change.path) !== change.after) throw new Error(`Rollback conflict: ${change.path}. See ${journal}`)
      if (change.before === null) rmSync(safe(root, change.path))
      else replace(root, change.path, change.before)
    }
    throw error
  } finally {
    if (applied.every(change => read(root, change.path) === change.before) ||
        changes.every(change => read(root, change.path) === change.after)) {
      rmSync(safe(root, journal), { force: true })
    }
  }
}
