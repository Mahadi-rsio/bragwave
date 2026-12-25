import { Plus, Trash2 } from 'lucide-react'
import { fieldTypes, requestSchema, type RequestField } from '../src/request-schema'
import { Button } from './ui/button'
import { Dropdown } from './ui/dropdown'
import { CodePreview } from './ui/code-preview'
import { Input } from './ui/input'

function FieldList({ fields, update, depth = 0 }: {
  fields: RequestField[]
  update: (fields: RequestField[]) => void
  depth?: number
}) {
  function add() {
    let name = 'field'
    for (let i = 2; fields.some(field => field.name === name); i++) name = 'field' + i
    update([...fields, { name, type: 'string', required: true }])
  }
  return <div className="schema-fields">
    {fields.map((field, index) => {
      const change = (patch: Partial<RequestField>) =>
        update(fields.map((item, i) => i === index ? { ...item, ...patch } : item))
      const string = field.type === 'string'
      const numeric = field.type === 'integer' || field.type === 'number'
      return <div className="schema-field" key={index}>
        <div className="schema-row">
          <label>Field name<Input value={field.name} onChange={event => change({ name: event.target.value })} /></label>
          <div className="field-choice">Type<Dropdown label={'Type for ' + field.name} value={field.type}
            options={fieldTypes.map(value => ({ value, label: value }))} onChange={value => {
            const type = value as RequestField['type']
            change({ type, fields: type === 'object' ? [] : undefined, min: undefined, max: undefined, format: undefined, trim: undefined })
          }} /></div>
          <div className="schema-flags">
            {(['required', 'nullable', 'array'] as const).map(flag => <label key={flag}>
              <input type="checkbox" checked={Boolean(field[flag])} onChange={event => change({ [flag]: event.target.checked })} />
              {flag}
            </label>)}
          </div>
          <Button size="icon" variant="ghost" aria-label={'Remove ' + field.name}
            onClick={() => update(fields.filter((_, i) => i !== index))}><Trash2 /></Button>
        </div>
        {(string || numeric) && <div className="schema-rules">
          {(['min', 'max'] as const).map(rule => <label key={rule}>
            {rule === 'min' ? 'Minimum' : 'Maximum'}{string ? ' length' : ''}
            <Input type="number" step={field.type === 'number' ? 'any' : 1} min={string ? 0 : undefined}
              value={field[rule] ?? ''} onChange={event => change({ [rule]: event.target.value === '' ? undefined : event.target.valueAsNumber })} />
          </label>)}
          {string && <>
            <div className="field-choice">Format<Dropdown label={'Format for ' + field.name} value={field.format ?? ''}
              options={[{ value: '', label: 'Text' }, { value: 'email', label: 'Email' }, { value: 'uuid', label: 'UUID' }, { value: 'url', label: 'URL' }]}
              onChange={value => change({ format: (value || undefined) as RequestField['format'] })} /></div>
            <label className="trim-check"><input type="checkbox" checked={Boolean(field.trim)}
              onChange={event => change({ trim: event.target.checked })} /> Trim whitespace</label>
          </>}
        </div>}
        {field.type === 'object' && <FieldList depth={depth + 1} fields={field.fields ?? []} update={fields => change({ fields })} />}
      </div>
    })}
    <Button size="sm" variant="outline" onClick={add} disabled={depth > 5 || fields.length >= 64}>
      <Plus /> {depth ? 'Add nested field' : 'Add field'}
    </Button>
  </div>
}

export function RequestBuilder({ fields, update }: { fields: RequestField[]; update: (fields: RequestField[]) => void }) {
  let preview = ''
  let error = ''
  try { preview = requestSchema(fields).code }
  catch (reason) { error = reason instanceof Error ? reason.message : 'Invalid request schema.' }
  return <>
    <FieldList fields={fields} update={update} />
    {error ? <p role="alert">{error}</p> : <details><summary>Zod schema</summary><CodePreview title="Request schema" language="ts" code={preview} /></details>}
  </>
}
