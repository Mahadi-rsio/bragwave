import { execFileSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { existsSync, globSync, lstatSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'

function project(path: string) {
  const body = read(path, 'package.json')
  if (!body) return null
  const pkg = JSON.parse(body)
  if (!pkg.dependencies?.next && !pkg.devDependencies?.next) return null
  const apps = ['app', 'src/app'].filter(app => ['tsx', 'ts', 'jsx', 'js'].some(
    ext => existsSync(safe(path, `${app}/layout.${ext}`)),
  ))
  if (!apps.length) return null
  if (apps.length > 1) throw new Error(`Multiple App Router layouts in ${path}`)
  return { root: path, app: apps[0] }
}

export function discover(start: string) {
  for (let candidate = realpathSync(resolve(start)); ; candidate = dirname(candidate)) {
    const match = project(candidate)
    if (match) return match
    const manifest = JSON.parse(read(candidate, 'package.json') ?? '{}')
    const entries = manifest.workspaces?.packages ?? manifest.workspaces
    const patterns = Array.isArray(entries)
      ? entries.filter((entry): entry is string => typeof entry === 'string' && !entry.startsWith('!') && !entry.split('/').includes('..') && !entry.startsWith('/'))
      : ['apps/*', 'packages/*']
    const children = globSync(patterns.map(pattern => `${pattern}/package.json`), {
      cwd: candidate, exclude: ['**/node_modules/**', '**/.git/**'],
    }).map(path => project(dirname(safe(candidate, path)))).filter(match => match !== null)
    if (children.length === 1) return children[0]
    if (children.length > 1) throw new Error(`Multiple Next.js apps. Choose --project:\n${children.map(child => child.root).join('\n')}`)
    if (dirname(candidate) === candidate || existsSync(join(candidate, '.git'))) {
      throw new Error('No Next.js App Router project found. Pass --project <path>.')
    }
  }
}

export function installPlan(root: string, dependencies: Record<string, string>) {
  const manifest = read(root, 'package.json')
  const pkg = JSON.parse(manifest ?? '{}')
  const packages = Object.entries(dependencies).flatMap(([name, version]) => {
    const current = pkg.dependencies?.[name]
    if (current === version) return []
    const installed = typeof current === 'string' ? current.match(/^[~^]?(\d+)\.(\d+)\.\d+$/) : null
    const [major, minor] = version.split('.')
    if (installed?.[1] === major && (major !== '0' || installed[2] === minor)) return []
    if (current !== undefined) throw new Error(`Resolve the existing ${name} version before installing ${name}@${version}.`)
    return [`${name}@${version}`]
  })
  if (!packages.length) return null
  let manager: string | undefined
  for (let candidate = root; ; candidate = dirname(candidate)) {
    const config = JSON.parse(read(candidate, 'package.json') ?? '{}')
    manager = typeof config.packageManager === 'string' ? config.packageManager.split('@')[0] :
      ['pnpm-lock.yaml', 'yarn.lock', 'bun.lock', 'package-lock.json'].find(file => existsSync(join(candidate, file)))?.split(/[.-]/)[0]
    if (manager || dirname(candidate) === candidate || existsSync(join(candidate, '.git'))) break
  }
  if (!manager || manager === 'package') manager = 'npm'
  if (manager !== 'npm' && manager !== 'pnpm') throw new Error(`Dependency installation currently supports npm and pnpm. Detected ${manager}.`)
  const exact = packages.some(specifier => /@\d+\.\d+\.\d+-/.test(specifier)) ? ['--save-exact'] : []
  const args = manager === 'npm'
    ? ['install', '--save-prod', ...exact, '--ignore-scripts', '--no-audit', '--no-fund', ...packages]
    : ['add', '--save-prod', ...exact, '--ignore-scripts', ...packages]
  return { manager, args, packages, manifest }
}

export function install(root: string, dependencyPlan: ReturnType<typeof installPlan>) {
  if (!dependencyPlan) return
  if (read(root, 'package.json') !== dependencyPlan.manifest) throw new Error('Stale dependency plan. Preview it again.')
  execFileSync(dependencyPlan.manager, dependencyPlan.args, { cwd: root, stdio: 'pipe', timeout: 120_000 })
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
type Change = { path: string; before: string | null; after: string | null }

export function plan(root: string, files: Map<string, string>, retired: ReadonlySet<string>, schemaDirectory: string, manifestPath = manifest, obsoleteHelper?: string): Change[] {
  const hashes = JSON.parse(read(root, manifestPath) ?? '{}')
  const removed: Change[] = []
  for (const path of Object.keys(hashes)) {
    if (files.has(path) || retired.has(path)) continue
    if (path !== obsoleteHelper && (!path.startsWith(schemaDirectory) || !/^[a-z][a-z0-9-]{0,63}\.ts$/.test(path.slice(schemaDirectory.length)))) {
      throw new Error('Removing an applied plugin is not supported. Keep its selection in the blueprint.')
    }
    const before = read(root, path)
    if (before === null) continue
    if (hashes[path] !== digest(before)) throw new Error(`Conflict: ${path} has local edits. Preserve your changes before removing the schema.`)
    removed.push({ path, before, after: null })
  }
  const next = {
    ...Object.fromEntries(Object.entries(hashes).filter(([path]) => retired.has(path))),
    ...Object.fromEntries([...files].map(([path, body]) => [path, digest(body)])),
  }
  const changes: Change[] = []
  for (const [path, after] of files) {
    const before = read(root, path)
    if (before !== null && hashes[path] !== digest(before)) {
      throw new Error(`Conflict: ${path} exists or has local edits. Preserve your file and move custom logic before regenerating.`)
    }
    if (before !== after) changes.push({ path, before, after })
  }
  changes.push(...removed)
  const before = read(root, manifestPath)
  const after = JSON.stringify(next, null, 2) + '\n'
  if (before !== after) changes.push({ path: manifestPath, before, after })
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

export function apply(root: string, changes: Change[], dependencyPlan: ReturnType<typeof installPlan>) {
  if (!changes.length && !dependencyPlan) return
  const journal = '.bragwave/apply-journal.json'
  writeFileSync(safe(root, journal), JSON.stringify(changes), { flag: 'wx', mode: 0o600 })
  const applied: Change[] = []
  try {
    for (const change of changes) {
      if (read(root, change.path) !== change.before) throw new Error(`Stale plan: ${change.path}`)
    }
    install(root, dependencyPlan)
    for (const change of changes) {
      if (read(root, change.path) !== change.before) throw new Error(`Stale plan: ${change.path}`)
      if (change.after === null) rmSync(safe(root, change.path))
      else replace(root, change.path, change.after)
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
