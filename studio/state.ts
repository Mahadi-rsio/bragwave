import { create } from 'zustand'
import type { Blueprint, plugins } from '../src/compiler'
import type { databaseProviders } from '../src/database'
import { textSchema, type ExtensionInstance, type TextSettings } from '../src/extensions'
import type { Node, Workflow } from '../src/workflow'

type Draft = Blueprint & { version: 2; extensions: ExtensionInstance[]; workflow: Workflow }
type Plugin = Blueprint['plugins'][number]
export type Provider = NonNullable<Blueprint['database']>['provider']
export type Tab = 'workflow' | 'extensions' | 'changes' | 'database' | `schema:${string}`
export type Change = { path: string; before: string | null; after: string }
type Plan = { changes: Change[]; install: string[]; approval: string }

type Metadata = {
  body: string
  graph: Draft
  project: string
  client: string
  plugins: typeof plugins
  databaseProviders: typeof databaseProviders
}

type Studio = {
  metadata: Metadata | null
  draft: Draft | null
  source: string
  active: Tab
  tabs: Tab[]
  nodeId: string | null
  paletteOpen: boolean
  plan: Plan | null
  message: string
  loading: boolean
  busy: 'preview' | 'apply' | null
  init: () => Promise<void>
  open: (tab: Tab) => void
  close: (tab: Tab) => void
  selectNode: (id: string | null) => void
  showPalette: (open: boolean) => void
  edit: (apply: (draft: Draft) => void) => void
  saveSchema: (id: string, settings: TextSettings) => string
  saveDatabase: (provider: Provider) => void
  addPlugin: (plugin: Plugin) => void
  startText: () => void
  preview: () => Promise<void>
  apply: () => Promise<void>
}

const storageKey = (project: string) => `bragwave:workflow:v2:${project}`
const errorMessage = (error: unknown) => error instanceof Error ? error.message : 'Studio request failed.'

function remember(state: Pick<Studio, 'metadata' | 'draft' | 'source'>) {
  if (!state.metadata) return
  try {
    localStorage.setItem(storageKey(state.metadata.project), JSON.stringify({ source: state.source, draft: state.draft }))
  } catch {}
}

async function request<T>(path: string, payload?: object): Promise<T> {
  const token = document.querySelector<HTMLMetaElement>('meta[name=studio-token]')?.content ?? ''
  const response = await fetch(path, payload ? {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Studio-Token': token },
    body: JSON.stringify(payload),
  } : undefined)
  const data = await response.json()
  if (!response.ok) throw new Error(data.error ?? 'Studio request failed.')
  return data as T
}

function installTextSchema(draft: Draft, settings: TextSettings): string {
  let id: string = textSchema.id
  for (let index = 2; draft.extensions.some(schema => schema.id === id); index++) id = `${textSchema.id}-${index}`
  draft.extensions.push({ id, extension: textSchema.id, version: textSchema.version, settings })
  return id
}

export const defaultTextSettings: TextSettings = {
  inputName: textSchema.fields[0].default,
  maxLength: textSchema.fields[1].default,
  allowEmpty: textSchema.fields[2].default,
}

const serialize = (draft: Draft) => JSON.stringify(draft, null, 2) + '\n'

export const useStudio = create<Studio>((set, get) => ({
  metadata: null, draft: null, source: '', active: 'workflow', tabs: ['workflow'], nodeId: null,
  paletteOpen: false, plan: null, message: '', loading: true, busy: null,
  async init() {
    try {
      const metadata = await request<Metadata>('/api/blueprint')
      let draft = metadata.graph
      try {
        const cache = JSON.parse(localStorage.getItem(storageKey(metadata.project)) ?? 'null')
        if (cache?.source === metadata.body && cache.draft?.version === 2) draft = cache.draft
      } catch {}
      set({ metadata, draft, source: metadata.body, loading: false })
    } catch (error) {
      set({ loading: false, message: errorMessage(error) })
    }
  },
  open: active => set(state => ({ active, tabs: state.tabs.includes(active) ? state.tabs : [...state.tabs, active] })),
  close: tab => set(state => {
    if (tab === 'workflow') return state
    const index = state.tabs.indexOf(tab)
    const tabs = state.tabs.filter(item => item !== tab)
    return { tabs, active: state.active === tab ? tabs[Math.max(0, index - 1)] : state.active }
  }),
  selectNode: nodeId => set({ nodeId }),
  showPalette: paletteOpen => set({ paletteOpen }),
  edit(apply) {
    const state = get()
    if (!state.draft || state.busy === 'apply') return
    const draft = structuredClone(state.draft)
    apply(draft)
    set({ draft, plan: null, message: '' })
    remember({ ...state, draft })
  },
  saveSchema(id, settings) {
    let saved = id
    get().edit(draft => {
      const existing = draft.extensions.find(schema => schema.id === id)
      if (existing) existing.settings = settings
      else if (draft.extensions.length < 32) saved = installTextSchema(draft, settings)
    })
    if (saved !== id) set(state => {
      const tab: Tab = `schema:${saved}`
      const tabs = state.tabs.includes(tab)
        ? state.tabs.filter(item => item !== `schema:${id}`)
        : state.tabs.map(item => item === `schema:${id}` ? tab : item)
      return { tabs, active: tab }
    })
    return saved
  },
  saveDatabase(provider) {
    get().edit(draft => {
      if (!draft.plugins.includes('database')) draft.plugins.push('database')
      draft.database = { provider }
    })
  },
  addPlugin(plugin) {
    get().edit(draft => { if (!draft.plugins.includes(plugin)) draft.plugins.push(plugin) })
  },
  startText() {
    get().edit(draft => {
      if (draft.workflow.nodes.length) return
      const instanceId = draft.extensions[0]?.id ?? installTextSchema(draft, { ...defaultTextSettings })
      const nodes: Node[] = [
        { id: 'request', kind: 'request', position: { x: 0, y: 0 } },
        { id: 'validate', kind: 'validate', position: { x: 0, y: 110 }, schema: { instanceId, outputId: 'input' } },
        { id: 'uppercase', kind: 'uppercase', position: { x: 0, y: 220 } },
        { id: 'response', kind: 'response', position: { x: 0, y: 330 } },
      ]
      draft.workflow = { nodes, edges: [
        { source: 'request', sourcePort: 'body', target: 'validate', targetPort: 'body' },
        { source: 'validate', sourcePort: 'text', target: 'uppercase', targetPort: 'text' },
        { source: 'uppercase', sourcePort: 'text', target: 'response', targetPort: 'text' },
      ] }
      if (!draft.plugins.includes('text-transform')) draft.plugins.push('text-transform')
    })
  },
  async preview() {
    const { draft, source, busy } = get()
    if (!draft || busy) return
    set({ plan: null, message: '', busy: 'preview' })
    const body = serialize(draft)
    try {
      const plan = await request<Plan>('/api/plan', { body, base: source })
      if (get().draft === draft) set({ plan, message: plan.changes.length || plan.install.length ? '' : 'No changes.' })
    } catch (error) {
      if (get().draft === draft) set({ message: errorMessage(error) })
    } finally {
      set({ busy: null })
    }
  },
  async apply() {
    const { draft, source, plan, busy } = get()
    if (!draft || !plan || busy) return
    set({ busy: 'apply', message: '' })
    const body = serialize(draft)
    try {
      const result = await request<{ applied: number }>('/api/apply', { body, base: source, approval: plan.approval })
      set({ source: body, plan: null, message: `Applied ${result.applied} files.` })
      remember(get())
    } catch (error) {
      set({ plan: null, message: errorMessage(error) })
    } finally {
      set({ busy: null })
    }
  },
}))
