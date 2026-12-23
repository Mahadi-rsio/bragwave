import { useState, type FormEvent } from 'react'
import { ArrowUpRight, Braces, Database } from 'lucide-react'
import { renderTextSchema, textSchema, textSettings, type ExtensionManifest } from '../src/extensions'
import { defaultTextSettings, useStudio, type Provider, type Tab } from './state'
import { Button } from './ui/button'
import { Card } from './ui/card'
import { Input } from './ui/input'
import { Label } from './ui/label'
import { Switch } from './ui/switch'

export function ExtensionsView() {
  const { draft, open } = useStudio()
  if (!draft) return null
  const entries = [
    {
      id: 'schema:new' as const, title: 'Text Schema', Icon: Braces,
      description: 'Define a Zod input schema for Validate Text.',
      status: draft.extensions.length ? `${draft.extensions.length} configured` : 'Available',
    },
    {
      id: 'database' as const, title: 'Database Connector', Icon: Database,
      description: 'Share a server-side SQLite or Neon PostgreSQL connection.',
      status: draft.database ? 'Configured' : 'Available',
    },
  ]
  return <>
    <header className="page-heading"><div><h1>Extensions</h1><p>{entries.length} available extensions</p></div></header>
    <div className="extension-grid">
      {entries.map(({ id, title, Icon, description, status }) => (
        <Card key={id} className="extension-card">
          <Button variant="ghost" className="extension-open" onClick={() => open(id === 'schema:new' && draft.extensions.length
            ? `schema:${draft.extensions[0].id}` : id)}>
            <span className="tile-icon"><Icon size={21} /></span>
            <span className="extension-copy"><strong>{title}</strong><span>{description}</span></span>
            <ArrowUpRight className="extension-arrow" />
          </Button>
          <div className="extension-card-footer"><span className="badge">{status}</span></div>
        </Card>
      ))}
    </div>
    {draft.extensions.length > 0 && <Card className="settings-card configured">
      <div className="section-heading"><h2>Text schemas</h2><Button variant="outline" size="sm" onClick={() => open('schema:new')}>New schema</Button></div>
      {draft.extensions.map(instance => <Button key={instance.id} variant="ghost" className="instance-link"
        onClick={() => open(`schema:${instance.id}`)}>{instance.id}<ArrowUpRight /></Button>)}
    </Card>}
  </>
}

type Field = ExtensionManifest['fields'][number]
function ExtensionField({ field, value, disabled, onChange, controlId }: {
  field: Field
  controlId?: string
  value: string | number | boolean
  disabled: boolean
  onChange: (value: string | number | boolean) => void
}) {
  const id = controlId ?? `extension-${field.id}`
  const type = field.type
  return <div className={`field ${type === 'switch' || type === 'checkbox' ? 'field-row' : ''}`}>
    <Label htmlFor={id}>{field.label}</Label>
    {type === 'switch' || type === 'checkbox' ? <Switch id={id} role={type === 'checkbox' ? 'checkbox' : 'switch'}
      checked={Boolean(value)} disabled={disabled} onCheckedChange={onChange} />
      : type === 'select' ? <select id={id} value={String(value)} disabled={disabled} onChange={event => onChange(event.target.value)}>
        {field.options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>
      : type === 'textarea' ? <textarea id={id} value={String(value)} disabled={disabled} required={field.required}
        maxLength={field.maxLength} onChange={event => onChange(event.target.value)} />
      : type === 'number' || type === 'slider' ? <Input id={id} type={type === 'slider' ? 'range' : 'number'}
        min={field.min} max={field.max} step={field.step} value={typeof value === 'number' && Number.isNaN(value) ? '' : String(value)}
        disabled={disabled} required onChange={event => onChange(event.target.valueAsNumber)} />
      : <Input id={id} value={String(value)} required={'required' in field && field.required} maxLength={'maxLength' in field ? field.maxLength : undefined}
        pattern={'pattern' in field ? field.pattern : undefined} disabled={disabled} onChange={event => onChange(event.target.value)} />}
  </div>
}

export function SchemaView({ tab }: { tab: Extract<Tab, `schema:${string}`> }) {
  const { draft, busy, saveSchema, removeSchema, open, selectNode, showPalette } = useStudio()
  const id = tab.slice('schema:'.length)
  const instance = draft?.extensions.find(item => item.id === id)
  const [settings, setSettings] = useState<Record<string, string | boolean | number>>(
    { ...(instance?.settings ?? defaultTextSettings) },
  )
  const [result, setResult] = useState('')
  const [code, setCode] = useState('')
  const usedBy = draft?.workflow.nodes.find(node => node.schema?.instanceId === id)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const canSave = Boolean(instance || (draft && draft.extensions.length < 32)) && busy !== 'apply'
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!canSave) return
    try {
      saveSchema(id, textSettings(settings))
      setResult('Saved to the workflow draft.')
    } catch (error) {
      setResult(error instanceof Error ? error.message : 'Could not save the schema.')
    }
  }
  return <>
    <header className="page-heading"><div><h1>{instance ? instance.id : 'Text Schema'}</h1><p>Set the input rules used by Validate Text.</p></div></header>
    <Card className="settings-card">
      <form onSubmit={submit}>
        <h2>Configuration</h2>
        {textSchema.fields.map(field => <ExtensionField key={field.id} field={field} value={settings[field.id]} disabled={!canSave}
          onChange={value => { setSettings(previous => ({ ...previous, [field.id]: value })); setCode(''); setResult('') }} />)}
        <div className="button-row">
          <Button type="submit" disabled={!canSave}>Save settings</Button>
          <Button type="button" variant="outline" disabled={!canSave} onClick={() => {
            try { setCode(renderTextSchema(textSettings(settings))); setResult('') }
            catch (error) { setResult(error instanceof Error ? error.message : 'Could not preview the schema.') }
          }}>Preview schema</Button>
        </div>
        {result && <p role="status">{result}</p>}
        {code && <pre>{code}</pre>}
        {instance && <div className="schema-actions">
          {usedBy ? <><p>Validate Text uses this schema. Choose a different schema to delete it.</p>
            <Button type="button" variant="outline" onClick={() => {
              selectNode(usedBy.id); showPalette(false); open('workflow')
            }}>Open Validate Text</Button></> : confirmDelete ? <div className="button-row">
              <Button type="button" variant="destructive" disabled={busy === 'apply'} onClick={() => removeSchema(id)}>Confirm delete</Button>
              <Button type="button" variant="outline" onClick={() => setConfirmDelete(false)}>Cancel</Button>
            </div> : <Button type="button" variant="outline" disabled={busy === 'apply'} onClick={() => setConfirmDelete(true)}>Delete schema</Button>}
        </div>}
      </form>
    </Card>
  </>
}

export function DatabaseView() {
  const { draft, metadata, busy, saveDatabase, testDatabase, addDatabaseStep, open } = useStudio()
  const [provider, setProvider] = useState<Provider>(draft?.database?.provider ?? 'sqlite')
  const [saved, setSaved] = useState(false)
  const [testing, setTesting] = useState(false)
  const [connection, setConnection] = useState('')
  const configured = draft?.database?.provider === provider
  if (!metadata) return null
  return <>
    <header className="page-heading"><div><h1>Database Connector</h1><p>Configure the database your server-side functions use.</p></div></header>
    <Card className="settings-card">
      <form onSubmit={event => { event.preventDefault(); saveDatabase(provider); setSaved(true) }}>
        <h2>Configuration</h2>
        <ExtensionField controlId="database-provider" field={{
          id: 'provider', label: 'Provider', type: 'select', default: 'sqlite',
          options: Object.entries(metadata.databaseProviders).map(([value, item]) => ({ value, label: item.title })),
        }} value={provider} disabled={busy === 'apply' || testing} onChange={value => {
          setProvider(value === 'neon' ? 'neon' : 'sqlite')
          setSaved(false)
          setConnection('')
        }} />
        <div className="environment-hint">
          <strong>Server environment</strong>
          <p>Set <code>{metadata.databaseProviders[provider].environment}</code> in your Next.js server environment.</p>
        </div>
        <div className="button-row">
          <Button type="submit" disabled={busy === 'apply'}>Save configuration</Button>
          <Button type="button" variant="outline" disabled={testing || busy === 'apply'} onClick={async () => {
            setTesting(true)
            setConnection('')
            try { await testDatabase(provider); setConnection('Connection verified.') }
            catch (error) { setConnection(error instanceof Error ? error.message : 'Connection test failed.') }
            finally { setTesting(false) }
          }}>{testing ? 'Testing…' : 'Test connection'}</Button>
        </div>
        {connection && <p role="status">{connection}</p>}
        {saved && <p role="status">Saved to the workflow draft. Review changes to generate the connector.</p>}
      </form>
    </Card>
    {configured && <Card className="settings-card configured">
      <h2>Use in Workflow</h2>
      <p>Save Text uses the schema on your Validate Text node. New workflows start with a Text Schema already connected.</p>
      <div className="button-row">
        <Button disabled={busy === 'apply' || (draft.workflow.nodes.length >= 32 && !draft.workflow.nodes.some(node => node.kind === 'save-text'))}
          onClick={addDatabaseStep}>{draft.workflow.nodes.some(node => node.kind === 'save-text') ? 'Open database step' : 'Add database step'}</Button>
        <Button variant="outline" onClick={() => open('changes')}>See changes</Button>
      </div>
    </Card>}
  </>
}
