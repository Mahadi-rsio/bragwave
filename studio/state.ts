import { create } from 'zustand'
import { createFunction, functionName, type FunctionGraph, type FunctionProject } from '../src/function-project'
import type { Trace } from '../src/postgres-functions'

type Tab = 'functions' | 'globals' | 'db-table' | `function:${string}`
type Change = { path: string; before: string | null; after: string | null }
type Plan = { changes: Change[]; approval: string; install?: string[] }
type Studio = {
  project: FunctionProject | null
  root: string
  base: string | null
  tabs: Tab[]
  current: Tab
  selected: string
  trace: Trace[] | null
  plan: Plan | null
  busy: boolean
  status: string
  init: () => Promise<void>
  open: (tab: Tab) => void
  close: (tab: Tab) => void
  select: (id: string) => void
  edit: (update: (project: FunctionProject) => void) => void
  create: (id: string) => boolean
  connect: (url: string, save: boolean) => Promise<boolean>
  run: (action: 'save' | 'test' | 'run' | 'table' | 'plan' | 'apply', id?: string) => Promise<void>
}

async function request<T>(action?: string, payload?: object): Promise<T> {
  const token = document.querySelector<HTMLMetaElement>('meta[name=studio-token]')?.content ?? ''
  const response = await fetch('/api/' + (action ?? 'function-project'), payload ? {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Studio-Token': token },
    body: JSON.stringify(payload),
  } : undefined)
  const result = await response.json()
  if (!response.ok) throw new Error(result.error ?? 'Studio request failed.')
  return result
}

export const useStudio = create<Studio>((set, get) => ({
  project: null, root: '', base: null, tabs: ['functions'], current: 'functions', selected: '',
  trace: null, plan: null, busy: false, status: '',
  async init() {
    try {
      const data = await request<{ body: string | null; project: string; graph: FunctionProject }>()
      set({ project: data.graph, root: data.project, base: data.body })
    } catch (error) { set({ status: String(error) }) }
  },
  open(current) {
    set(state => ({
      current, tabs: state.tabs.includes(current) ? state.tabs : [...state.tabs, current],
      selected: '', trace: null, plan: null, status: '',
    }))
  },
  close(tab) {
    if (tab === 'functions') return
    set(state => ({ tabs: state.tabs.filter(item => item !== tab),
      current: state.current === tab ? 'functions' : state.current, selected: '', trace: null, plan: null }))
  },
  select(selected) { set({ selected }) },
  edit(update) {
    const state = get()
    if (!state.project || state.busy) return
    const project = structuredClone(state.project)
    update(project)
    set({ project, trace: null, plan: null, status: '' })
  },
  create(id) {
    const state = get()
    if (!state.project || state.busy) return false
    if (!functionName.test(id) || state.project.functions.some(graph => graph.id === id) || state.project.functions.length >= 32) {
      set({ status: 'Use an available lowercase name such as save-note. You can create up to 32 functions.' })
      return false
    }
    state.edit(project => project.functions.push(createFunction(id)))
    state.open(`function:${id}`)
    return true
  },
  async connect(url, save) {
    if (get().busy) return false
    set({ busy: true, status: '', trace: null })
    try {
      await request(save ? 'database/save' : 'database/test', { provider: 'postgres', url: url || undefined })
      set({ status: save
        ? 'Connected and saved DATABASE_URL in .env.local. Restart Next.js to use the new connection.'
        : 'Connected to PostgreSQL.' })
      return true
    } catch (error) {
      set({ status: error instanceof Error ? error.message : 'Studio request failed.' })
      return false
    } finally { set({ busy: false }) }
  },
  async run(action, id) {
    const { project, base, plan, busy, current } = get()
    if (!project || busy) return
    const body = JSON.stringify(project, null, 2) + '\n'
    set({ busy: true, status: '', trace: null, plan: action === 'apply' ? plan : null })
    try {
      const result = await request<{ applied?: number; traces?: Trace[]; changes?: Change[]; approval?: string; install?: string[] }>(
        'function-project/' + action, { body, base, id, approval: plan?.approval },
      )
      if (action === 'apply' || action === 'save') set({ base: body })
      if (get().current !== current) return
      if (action === 'plan' && result.changes && result.approval) {
        set({ plan: { changes: result.changes, approval: result.approval, install: result.install },
          status: result.changes.length || result.install?.length ? '' : 'No generated changes.' })
      } else if (action === 'test' || action === 'run') {
        const trace = result.traces ?? []
        const label = action === 'test' ? 'Test' : 'Run'
        const failed = trace.some(step => step.error)
        const transaction = failed || action === 'test' ? 'rolled back' : 'committed'
        const status = `${label} ${failed ? 'failed' : 'complete'}.` +
          (trace.some(step => step.id === 'postgres') ? ` PostgreSQL transaction ${transaction}.` : '')
        set({ trace, status })
      } else {
        set({ plan: null, status: action === 'table' ? 'Table is ready.' : action === 'apply' ? 'TypeScript files generated.' : 'Workspace saved.' })
      }
    } catch (error) {
      if (get().current === current) set({ status: error instanceof Error ? error.message : 'Studio request failed.', plan: null })
    } finally { set({ busy: false }) }
  },
}))

export function graphById(project: FunctionProject | null, id: string): FunctionGraph | undefined {
  return project?.functions.find(graph => graph.id === id)
}
